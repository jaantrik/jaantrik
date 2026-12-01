// What ships to production: Worker configuration and response headers (plan 9, 10, 11).

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isAllowedOrigin, parseOriginList } from "@jaantrik/room-kit";
import * as v from "valibot";
import { describe, expect, it } from "vitest";

const app = join(import.meta.dirname, "..");
const read = (file: string) => readFileSync(join(app, file), "utf8");

const Vars = v.record(v.string(), v.string());
const Wrangler = v.object({
  vars: Vars,
  routes: v.array(v.object({ pattern: v.string(), zone_name: v.string() })),
  previews: v.object({ vars: Vars }),
});

/** wrangler.jsonc keeps its comments on their own lines. */
function wranglerConfig() {
  const json = read("wrangler.jsonc")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/,(\s*[}\]])/g, "$1");
  return v.parse(Wrangler, JSON.parse(json));
}

describe("the deployed Worker", () => {
  const { vars, previews, routes } = wranglerConfig();

  it("runs locally under its own origin, not the route's", () => {
    const flag = "--infer-origin-from-routes=false";
    expect(read("package.json")).toContain(`"dev:worker": "wrangler dev ${flag}"`);
    expect(read("playwright.config.ts")).toContain(`wrangler dev ${flag}`);
  });

  it("takes only the game's path on the live site", () => {
    expect(routes).toEqual([
      { pattern: "jaantrik.dev/games/wheel-of-nothing*", zone_name: "jaantrik.dev" },
    ]);
  });

  it("accepts only the production origin", () => {
    expect(vars["ALLOWED_ORIGINS"]).toBe("https://jaantrik.dev");
  });

  it("accepts preview pages only in previews, and localhost nowhere", () => {
    const list = parseOriginList(previews.vars["ALLOWED_ORIGINS"]);
    const allowed = (origin: string) => isAllowedOrigin(origin, list);
    expect(allowed("https://pr-12-jaantrik-wheel-of-nothing.jaantrik.workers.dev")).toBe(true);
    for (const origin of [
      "http://localhost:8787",
      "https://jaantrik.dev",
      "https://pr-12-jaantrik-wheel-of-nothing.evil.workers.dev",
      "https://pr-1.evil-jaantrik-wheel-of-nothing.jaantrik.workers.dev",
    ]) {
      expect(allowed(origin), origin).toBe(false);
    }
  });

  it("can't have its timers sped up, and carries no production secret", () => {
    expect(vars).not.toHaveProperty("ALLOW_SPEED");
    expect(previews.vars).not.toHaveProperty("ALLOW_SPEED");
    expect(vars).not.toHaveProperty("TURNSTILE_SECRET_KEY");
    // Previews use Cloudflare's public always-pass test secret.
    expect(previews.vars["TURNSTILE_SECRET_KEY"]).toMatch(/^1x0+AA$/);
  });
});

describe("the production build", () => {
  it("gets a real Turnstile site key, not a test key", () => {
    const workflow = read("../../.github/workflows/deploy.yml");
    expect(workflow).toMatch(/^\s*NEXT_PUBLIC_TURNSTILE_SITE_KEY: 0x[\w-]+$/m);
  });
});

describe("the production deploy", () => {
  it("requires the private puzzle deck", () => {
    const workflow = read("../../.github/workflows/deploy.yml");
    expect(workflow).toMatch(/^\s*REQUIRE_PRIVATE_CONTENT: "true"$/m);
    expect(workflow).toMatch(/^\s*environment: production$/m);
  });
});

describe("response headers", () => {
  const headers = read("assets-root/_headers");
  const csp = /Content-Security-Policy: (.*)/.exec(headers)?.[1] ?? "";
  const directives = new Map(
    csp.split(";").map((part) => {
      const [name = "", ...sources] = part.trim().split(/\s+/);
      return [name, sources.join(" ")];
    }),
  );

  it("lets only this site, Turnstile and Web Analytics load anything", () => {
    const hosts = new Set(csp.match(/https?:\/\/[^\s;]+/g));
    expect([...hosts].toSorted()).toEqual([
      "https://challenges.cloudflare.com",
      "https://cloudflareinsights.com",
      "https://static.cloudflareinsights.com",
    ]);
    expect(directives.get("default-src")).toBe("'self'");
    expect(directives.get("object-src")).toBe("'none'");
    expect(directives.get("frame-ancestors")).toBe("'none'");
    expect(directives.get("base-uri")).toBe("'self'");
    expect(csp).not.toContain("'unsafe-eval'");
  });

  it("stops type sniffing and trims the referrer", () => {
    expect(headers).toContain("X-Content-Type-Options: nosniff");
    expect(headers).toContain("Referrer-Policy: strict-origin-when-cross-origin");
  });

  it("keeps the game screens and preview hosts out of search results", () => {
    for (const path of ["host", "play"]) {
      expect(headers).toContain(`/games/wheel-of-nothing/${path}/*\n  X-Robots-Tag: noindex`);
    }
    expect(headers).toContain("workers.dev/*\n  X-Robots-Tag: noindex");
  });
});
