import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
const script = /<script id="analytics">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? "";

/** The scripts the page would add when viewed at `hostname`. */
function added(hostname: string): { src?: string }[] {
  const scripts: { src?: string }[] = [];
  runInNewContext(script, {
    location: { hostname },
    document: {
      createElement: () => ({ setAttribute: () => {} }),
      body: { appendChild: (node: { src?: string }) => scripts.push(node) },
    },
  });
  return scripts;
}

describe("site analytics", () => {
  it("loads Web Analytics on the live site", () => {
    expect(added("jaantrik.dev").map((node) => node.src)).toEqual([
      "https://static.cloudflareinsights.com/beacon.min.js",
    ]);
  });

  it("tells visitors about it", () => {
    expect(html).toMatch(/<p class="note">[^<]*Cloudflare Web Analytics[^<]*<\/p>/);
  });

  it("loads nothing on previews or locally", () => {
    for (const host of ["pr-1-jaantrik-site.jaantrik.workers.dev", "localhost"]) {
      expect(added(host), host).toEqual([]);
    }
  });
});
