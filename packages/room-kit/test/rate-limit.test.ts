import { describe, expect, it } from "vitest";
import {
  allowByBinding,
  SocketRateLimiter,
  TokenBucket,
  WindowLimiter,
} from "../src/rate-limit.ts";

describe("WindowLimiter", () => {
  it("allows `limit` events per key per window", () => {
    const limiter = new WindowLimiter({ limit: 2, windowMs: 1000 });
    expect(limiter.take("a", 0)).toBe(true);
    expect(limiter.take("a", 10)).toBe(true);
    expect(limiter.take("a", 20)).toBe(false);
    expect(limiter.take("b", 20)).toBe(true);
    expect(limiter.take("a", 1000)).toBe(true);
  });

  it("forgets the oldest keys past maxKeys", () => {
    const limiter = new WindowLimiter({ limit: 1, windowMs: 1000, maxKeys: 2 });
    limiter.take("a", 0);
    limiter.take("b", 0);
    limiter.take("c", 0);
    expect(limiter.take("a", 1)).toBe(true); // "a" was dropped, so it starts over
    expect(limiter.take("c", 1)).toBe(false);
  });
});

describe("TokenBucket", () => {
  it("allows a burst, then refills over time", () => {
    const bucket = new TokenBucket({ capacity: 3, perSecond: 2, now: 0 });
    expect([bucket.take(0), bucket.take(0), bucket.take(0), bucket.take(0)]).toEqual([
      true,
      true,
      true,
      false,
    ]);
    expect(bucket.take(499)).toBe(false);
    expect(bucket.take(500)).toBe(true);
    expect(bucket.take(10_000)).toBe(true); // refills up to capacity only
    expect(bucket.take(10_000)).toBe(true);
    expect(bucket.take(10_000)).toBe(true);
    expect(bucket.take(10_000)).toBe(false);
  });
});

describe("SocketRateLimiter", () => {
  it("keeps one bucket per socket", () => {
    const limiter = new SocketRateLimiter<object>({ capacity: 1, perSecond: 1 });
    const a = {};
    const b = {};
    expect(limiter.take(a, 0)).toBe(true);
    expect(limiter.take(a, 0)).toBe(false);
    expect(limiter.take(b, 0)).toBe(true);
  });
});

describe("allowByBinding", () => {
  it("follows the binding, and allows when it is missing or failing", async () => {
    const keys: string[] = [];
    const binding = {
      limit: async ({ key }: { key: string }) => {
        keys.push(key);
        return { success: keys.length < 2 };
      },
    };
    expect(await allowByBinding(binding, "ip")).toBe(true);
    expect(await allowByBinding(binding, "ip")).toBe(false);
    expect(keys).toEqual(["ip", "ip"]);
    expect(await allowByBinding(undefined, "ip")).toBe(true);
    const broken = {
      limit: async (): Promise<{ success: boolean }> => {
        throw new Error("down");
      },
    };
    expect(await allowByBinding(broken, "ip")).toBe(true);
  });
});
