import { describe, expect, it } from "vitest";
import {
  generateId,
  generateToken,
  hashToken,
  secureRandom,
  timingSafeEqual,
  verifyToken,
} from "../src/tokens.ts";

describe("tokens", () => {
  it("are long, URL-safe and unique", () => {
    const tokens = new Set(Array.from({ length: 200 }, () => generateToken()));
    expect(tokens.size).toBe(200);
    for (const t of tokens) expect(t).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("refuse fewer than 128 bits", () => {
    expect(() => generateToken(8)).toThrow(RangeError);
    expect(generateToken(16)).toHaveLength(22);
  });

  it("hash to lowercase hex SHA-256", async () => {
    // Known vector: SHA-256("abc").
    expect(await hashToken("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  it("verify only against their own hash", async () => {
    const token = generateToken();
    const hash = await hashToken(token);
    expect(await verifyToken(token, hash)).toBe(true);
    expect(await verifyToken(generateToken(), hash)).toBe(false);
    expect(await verifyToken(token, "")).toBe(false);
  });
});

describe("timingSafeEqual", () => {
  it("compares content and length", () => {
    expect(timingSafeEqual("abc", "abc")).toBe(true);
    expect(timingSafeEqual("abc", "abd")).toBe(false);
    expect(timingSafeEqual("abc", "abcd")).toBe(false);
    expect(timingSafeEqual("", "")).toBe(true);
  });
});

describe("random helpers", () => {
  it("make hex ids and numbers in [0, 1)", () => {
    expect(generateId()).toMatch(/^[0-9a-f]{16}$/);
    for (let i = 0; i < 1000; i++) {
      const n = secureRandom();
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThan(1);
    }
  });
});
