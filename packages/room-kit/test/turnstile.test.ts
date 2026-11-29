import { describe, expect, it } from "vitest";
import { TURNSTILE_VERIFY_URL, verifyTurnstile } from "../src/turnstile.ts";

function fakeSiteverify(body: unknown, status = 200) {
  const seen: Request[] = [];
  const fetcher = async (request: Request) => {
    seen.push(request);
    return Response.json(body, { status });
  };
  return { fetcher, seen };
}

async function offline(): Promise<Response> {
  throw new Error("offline");
}

describe("verifyTurnstile", () => {
  it("posts the secret, token and IP to siteverify", async () => {
    const { fetcher, seen } = fakeSiteverify({ success: true, hostname: "jaantrik.dev" });
    const result = await verifyTurnstile({ secret: "s", token: "t", remoteIp: "1.2.3.4", fetcher });
    expect(result).toEqual({ success: true, errorCodes: [] });
    const [request] = seen;
    expect(request?.url).toBe(TURNSTILE_VERIFY_URL);
    expect(request?.method).toBe("POST");
    const form = await request?.formData();
    expect(form?.get("secret")).toBe("s");
    expect(form?.get("response")).toBe("t");
    expect(form?.get("remoteip")).toBe("1.2.3.4");
  });

  it("passes on Turnstile's error codes", async () => {
    const { fetcher } = fakeSiteverify({
      success: false,
      "error-codes": ["invalid-input-response"],
    });
    expect(await verifyTurnstile({ secret: "s", token: "t", fetcher })).toEqual({
      success: false,
      errorCodes: ["invalid-input-response"],
    });
  });

  it("fails without calling out when input is missing", async () => {
    const { fetcher, seen } = fakeSiteverify({ success: true });
    expect((await verifyTurnstile({ secret: "s", token: "", fetcher })).success).toBe(false);
    expect((await verifyTurnstile({ secret: "", token: "t", fetcher })).success).toBe(false);
    expect(seen).toHaveLength(0);
  });

  it("checks the hostname when asked", async () => {
    const { fetcher } = fakeSiteverify({ success: true, hostname: "evil.example" });
    const result = await verifyTurnstile({
      secret: "s",
      token: "t",
      expectedHostname: "jaantrik.dev",
      fetcher,
    });
    expect(result).toEqual({ success: false, errorCodes: ["bad-hostname"] });
  });

  it("fails closed on HTTP errors, junk and network failures", async () => {
    expect(
      (await verifyTurnstile({ secret: "s", token: "t", ...fakeSiteverify({}, 500) })).success,
    ).toBe(false);
    expect(
      (await verifyTurnstile({ secret: "s", token: "t", ...fakeSiteverify("junk") })).success,
    ).toBe(false);
    expect(await verifyTurnstile({ secret: "s", token: "t", fetcher: offline })).toEqual({
      success: false,
      errorCodes: ["network-error"],
    });
  });
});
