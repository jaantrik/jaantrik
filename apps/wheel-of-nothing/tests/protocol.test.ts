import { describe, expect, it } from "vitest";
import { MAX_CLIENT_FRAME, parseClientMessage } from "../src/protocol/messages.ts";

const ok = (msg: unknown) => parseClientMessage(JSON.stringify(msg));

/** A valid message with one two-byte character, padded with spaces to `bytes` of UTF-8. */
const frameOfBytes = (bytes: number) => {
  const msg = '{"type":"join","teamName":"é"}';
  return msg + " ".repeat(bytes - new TextEncoder().encode(msg).byteLength);
};

describe("client message validation", () => {
  it("accepts well-formed messages", () => {
    expect(ok({ type: "hello", v: 1, role: "player" })).toEqual({
      type: "hello",
      v: 1,
      role: "player",
    });
    expect(ok({ type: "hello", v: 1, role: "host", token: "x".repeat(32) })).not.toBeNull();
    expect(ok({ type: "consonant", letter: "t" })).toEqual({ type: "consonant", letter: "t" });
    expect(
      ok({ type: "updateSettings", settings: { clock: "off", totalRounds: 3 } }),
    ).not.toBeNull();
  });

  it("rejects unknown types, extra fields, bad values and junk", () => {
    expect(ok({ type: "teleport" })).toBeNull();
    expect(ok({ type: "spin", extra: true })).toBeNull();
    expect(ok({ type: "consonant", letter: "TT" })).toBeNull();
    expect(ok({ type: "hello", v: 2, role: "player" })).toBeNull();
    expect(ok({ type: "hello", v: 1, role: "host" })).toBeNull(); // host needs a token
    expect(ok(null)).toBeNull();
    expect(parseClientMessage("{not json")).toBeNull();
    expect(
      parseClientMessage(JSON.stringify({ type: "join", teamName: "x".repeat(MAX_CLIENT_FRAME) })),
    ).toBeNull();
  });

  it("limits frames by UTF-8 bytes, not string length", () => {
    expect(parseClientMessage(frameOfBytes(MAX_CLIENT_FRAME))).not.toBeNull();
    const oversized = frameOfBytes(MAX_CLIENT_FRAME + 1);
    expect(oversized.length).toBe(MAX_CLIENT_FRAME);
    expect(parseClientMessage(oversized)).toBeNull();
  });
});
