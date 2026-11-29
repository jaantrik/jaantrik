import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { ROOM_CODE_PATTERN } from "../../src/protocol/messages.ts";
import worker from "../../src/worker/index.ts";
import { GOOD_TURNSTILE_TOKEN, TEST_ORIGIN } from "./constants.ts";
import { BASE, createRoom, freshIp, openSocket, postRoom } from "./helpers.ts";

describe("POST /api/rooms", () => {
  it("creates a room with a code and a host token, not cached", async () => {
    const res = await postRoom();
    expect(res.status).toBe(201);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const body: unknown = await res.json();
    expect(body).toEqual({
      code: expect.stringMatching(ROOM_CODE_PATTERN),
      hostToken: expect.any(String),
    });
  });

  it("gives every room its own code and token", async () => {
    const rooms = await Promise.all(Array.from({ length: 5 }, () => createRoom()));
    expect(new Set(rooms.map((r) => r.code)).size).toBe(5);
    expect(new Set(rooms.map((r) => r.hostToken)).size).toBe(5);
    for (const r of rooms) expect(r.hostToken.length).toBeGreaterThanOrEqual(22); // ≥ 128 bits
  });

  it("refuses a missing or unlisted Origin", async () => {
    expect((await postRoom({ origin: null })).status).toBe(403);
    expect((await postRoom({ origin: "https://evil.example" })).status).toBe(403);
    expect((await postRoom({ origin: `${TEST_ORIGIN}.evil.example` })).status).toBe(403);
  });

  it("refuses a failed Turnstile check", async () => {
    const res = await postRoom({ body: { turnstileToken: "forged" } });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: "forbidden" });
  });

  it("refuses malformed bodies", async () => {
    expect((await postRoom({ body: { turnstileToken: 42 } })).status).toBe(400);
    expect((await postRoom({ body: { turnstileToken: "x", extra: 1 } })).status).toBe(400);
    expect((await postRoom({ body: { turnstileToken: "x", speed: 0 } })).status).toBe(400);
    const junk = await exports.default.fetch(`${BASE}/rooms`, {
      method: "POST",
      headers: { Origin: TEST_ORIGIN, "CF-Connecting-IP": freshIp() },
      body: "{not json",
    });
    expect(junk.status).toBe(400);
    const huge = await postRoom({ body: { turnstileToken: "x".repeat(5000) } });
    expect(huge.status).toBe(400);
  });

  it("stops reading a body without Content-Length once it passes the limit", async () => {
    const chunk = new Uint8Array(1024).fill(32);
    let pulled = 0;
    let cancelled = false;
    // An endless body: the request only finishes if the Worker gives up on it.
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += chunk.byteLength;
        if (pulled > 1024 * 1024) controller.error(new Error("read far past the limit"));
        else controller.enqueue(chunk);
      },
      cancel() {
        cancelled = true;
      },
    });
    const request = new Request(`${BASE}/rooms`, {
      method: "POST",
      headers: { Origin: TEST_ORIGIN, "CF-Connecting-IP": freshIp() },
      body,
    });
    expect(request.headers.get("Content-Length")).toBeNull();
    const res = await worker.fetch(request, env);
    expect(res.status).toBe(400);
    expect(cancelled).toBe(true);
    expect(pulled).toBeLessThanOrEqual(8 * 1024);
  });

  it("rate-limits room creation per IP", async () => {
    const ip = freshIp();
    const statuses: number[] = [];
    for (let i = 0; i < 7; i++) statuses.push((await postRoom({ ip })).status);
    expect(statuses.slice(0, 5)).toEqual([201, 201, 201, 201, 201]);
    expect(statuses.slice(5)).toEqual([429, 429]);
    expect((await postRoom({ ip: freshIp() })).status).toBe(201);
  });

  it("accepts a timer speed only when ALLOW_SPEED=1", async () => {
    expect((await postRoom({ speed: 50 })).status).toBe(201);
    // The deployed Worker has no ALLOW_SPEED.
    const { ALLOW_SPEED: _ignored, ...production } = env;
    const request = new Request(`${BASE}/rooms`, {
      method: "POST",
      headers: { Origin: TEST_ORIGIN, "CF-Connecting-IP": freshIp() },
      body: JSON.stringify({ turnstileToken: GOOD_TURNSTILE_TOKEN, speed: 50 }),
    });
    const res = await worker.fetch(request, production);
    expect(res.status).toBe(403);
  });

  it("only accepts POST", async () => {
    const res = await exports.default.fetch(`${BASE}/rooms`, { headers: { Origin: TEST_ORIGIN } });
    expect(res.status).toBe(405);
  });
});

/** A page's plain GET of a room's socket URL: no Origin, only where it came from. */
function probe(code: string, site: string): Promise<Response> {
  return exports.default.fetch(`${BASE}/rooms/${code}/ws`, {
    headers: { "Sec-Fetch-Site": site, "CF-Connecting-IP": freshIp() },
  });
}

describe("GET /api/rooms/{code}/ws", () => {
  it("needs a WebSocket upgrade", async () => {
    const { code } = await createRoom();
    const res = await exports.default.fetch(`${BASE}/rooms/${code}/ws`, {
      headers: { Origin: TEST_ORIGIN },
    });
    expect(res.status).toBe(426);
  });

  it("refuses a missing or unlisted Origin", async () => {
    const { code } = await createRoom();
    expect((await openSocket(code, { origin: null })).status).toBe(403);
    expect((await openSocket(code, { origin: "https://evil.example" })).status).toBe(403);
  });

  // How the client tells "no such room" from a network error: browsers hide the status of a
  // failed upgrade, and send no Origin on a same-origin GET.
  it("tells our own pages whether a room exists", async () => {
    const { code } = await createRoom();
    expect((await probe(code, "same-origin")).status).toBe(426);
    expect((await probe("AAAAAA", "same-origin")).status).toBe(404);
    expect((await probe(code, "cross-site")).status).toBe(403);
    expect((await probe(code, "same-site")).status).toBe(403);
  });

  it("still needs an Origin to upgrade", async () => {
    const { code } = await createRoom();
    const res = await exports.default.fetch(`${BASE}/rooms/${code}/ws`, {
      headers: { Upgrade: "websocket", "Sec-Fetch-Site": "same-origin" },
    });
    expect(res.status).toBe(403);
  });

  it("is 404 for malformed and unknown codes", async () => {
    expect((await openSocket("nope")).status).toBe(404);
    expect((await openSocket("AAAAAA")).status).toBe(404);
  });

  it("rate-limits connections per IP", async () => {
    const { code } = await createRoom();
    const ip = freshIp();
    const statuses: number[] = [];
    for (let i = 0; i < 62; i++) {
      const res = await openSocket(code, { ip });
      statuses.push(res.status);
      res.webSocket?.accept();
      res.webSocket?.close();
    }
    expect(statuses.filter((s) => s === 101)).toHaveLength(60);
    expect(statuses.slice(60)).toEqual([429, 429]);
  });
});

describe("other paths", () => {
  it("returns 404 JSON for unknown API paths", async () => {
    const res = await exports.default.fetch(`${BASE}/nope`, { headers: { Origin: TEST_ORIGIN } });
    expect(res.status).toBe(404);
  });
});
