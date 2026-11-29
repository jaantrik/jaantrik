import { describe, expect, it } from "vitest";
import { attachmentAccessor, textFrame, type AttachableSocket } from "../src/sockets.ts";

class FakeSocket implements AttachableSocket {
  value: unknown = null;
  serializeAttachment(value: unknown) {
    this.value = structuredClone(value);
  }
  deserializeAttachment() {
    return structuredClone(this.value);
  }
}

interface Who {
  role: "host" | "player";
}
const isWho = (v: unknown): v is Who =>
  typeof v === "object" && v !== null && "role" in v && (v.role === "host" || v.role === "player");

describe("attachmentAccessor", () => {
  const who = attachmentAccessor(isWho);

  it("round-trips valid attachments and hides invalid ones", () => {
    const ws = new FakeSocket();
    expect(who.get(ws)).toBeNull();
    who.set(ws, { role: "host" });
    expect(who.get(ws)).toEqual({ role: "host" });
    ws.value = { role: "admin" };
    expect(who.get(ws)).toBeNull();
  });

  it("updates in place", () => {
    const ws = new FakeSocket();
    expect(who.update(ws, () => ({ role: "host" }))).toBeNull();
    who.set(ws, { role: "player" });
    expect(who.update(ws, () => ({ role: "host" }))).toEqual({ role: "host" });
    expect(who.get(ws)).toEqual({ role: "host" });
  });
});

describe("textFrame", () => {
  it("accepts text within the byte limit", () => {
    expect(textFrame("hello", 10)).toBe("hello");
    expect(textFrame("x".repeat(10), 10)).toBe("x".repeat(10));
  });

  it("rejects binary frames and text over the limit, counting UTF-8 bytes", () => {
    expect(textFrame(new ArrayBuffer(2), 10)).toBeNull();
    expect(textFrame("x".repeat(11), 10)).toBeNull();
    expect(textFrame("é".repeat(5), 10)).toBe("é".repeat(5));
    expect(textFrame("é".repeat(6), 10)).toBeNull();
  });
});
