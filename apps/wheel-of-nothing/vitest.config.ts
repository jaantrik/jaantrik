import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";
import { GOOD_TURNSTILE_TOKEN, TEST_ORIGIN } from "./tests/worker/constants.ts";

/**
 * Stands in for https://challenges.cloudflare.com so tests never leave the machine. Other
 * outbound requests fail.
 */
async function fakeOutbound(request: Request): Promise<Response> {
  const url = new URL(request.url);
  if (url.hostname !== "challenges.cloudflare.com") {
    return new Response("Tests make no outside requests", { status: 502 });
  }
  const form = await request.formData();
  const success = form.get("response") === GOOD_TURNSTILE_TOKEN;
  return Response.json({ success, "error-codes": success ? [] : ["invalid-input-response"] });
}

export default defineConfig({
  test: {
    projects: [
      {
        // The pure engine, protocol and content checks.
        test: {
          name: "node",
          include: ["tests/**/*.test.ts"],
          exclude: ["tests/worker/**"],
        },
      },
      {
        // The Worker and Room Durable Object, in the Workers runtime (workerd).
        plugins: [
          cloudflareTest({
            wrangler: { configPath: "./wrangler.jsonc" },
            miniflare: {
              bindings: {
                ALLOWED_ORIGINS: TEST_ORIGIN,
                ALLOW_SPEED: "1",
                // The fake siteverify ignores it, but the Worker needs one.
                TURNSTILE_SECRET_KEY: "test-secret",
              },
              outboundService: fakeOutbound,
            },
          }),
        ],
        test: {
          name: "worker",
          include: ["tests/worker/**/*.test.ts"],
        },
      },
    ],
  },
});
