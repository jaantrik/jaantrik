import { describe, expect, it } from "vitest";
import { isAllowedOrigin, parseOriginList } from "../src/origin.ts";

describe("origin allowlist", () => {
  const list = parseOriginList(
    "https://jaantrik.dev, http://localhost:8787\nhttps://pr-*-wheel.example.workers.dev/",
  );

  it("parses comma and whitespace separated lists", () => {
    expect(list).toEqual([
      "https://jaantrik.dev",
      "http://localhost:8787",
      "https://pr-*-wheel.example.workers.dev",
    ]);
    expect(parseOriginList(undefined)).toEqual([]);
  });

  it("drops every trailing slash and keeps the others", () => {
    expect(parseOriginList("https://jaantrik.dev///")).toEqual(["https://jaantrik.dev"]);
    expect(parseOriginList("///")).toEqual([]);
    const slashes = "/".repeat(100_000);
    expect(parseOriginList(`${slashes}a`)).toEqual([`${slashes}a`]);
  });

  it("accepts exact matches, ignoring case", () => {
    expect(isAllowedOrigin("https://jaantrik.dev", list)).toBe(true);
    expect(isAllowedOrigin("https://JAANTRIK.dev", list)).toBe(true);
    expect(isAllowedOrigin("http://localhost:8787", list)).toBe(true);
  });

  it("rejects missing, opaque, unlisted and look-alike origins", () => {
    expect(isAllowedOrigin(null, list)).toBe(false);
    expect(isAllowedOrigin("null", list)).toBe(false);
    expect(isAllowedOrigin("http://jaantrik.dev", list)).toBe(false);
    expect(isAllowedOrigin("https://jaantrik.dev.evil.com", list)).toBe(false);
    expect(isAllowedOrigin("https://evil.jaantrik.dev", list)).toBe(false);
    expect(isAllowedOrigin("http://localhost:3000", list)).toBe(false);
    expect(isAllowedOrigin("https://jaantrik.dev/path", list)).toBe(false);
    expect(isAllowedOrigin("not a url", list)).toBe(false);
  });

  it("rejects the same preview name under another account", () => {
    const preview = parseOriginList("https://pr-*-wheel.example.workers.dev");
    expect(isAllowedOrigin("https://pr-1-wheel.attacker.workers.dev", preview)).toBe(false);
  });

  it("lets a wildcard cover part of one label, never a dot", () => {
    expect(isAllowedOrigin("https://pr-12-wheel.example.workers.dev", list)).toBe(true);
    expect(isAllowedOrigin("https://pr-1.evil-wheel.example.workers.dev", list)).toBe(false);
    expect(isAllowedOrigin("https://pr--wheel.example.workers.dev", list)).toBe(false);
  });
});
