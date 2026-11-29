import { describe, expect, it } from "vitest";
import { claimRoomCode, generateRoomCode, RoomCodeExhaustedError } from "../src/codes.ts";

const format = { alphabet: "23456789ABCDEFGHJKMNPQRSTUVWXYZ", length: 6 };

describe("room codes", () => {
  it("use only the alphabet, at the right length", () => {
    for (let i = 0; i < 500; i++) expect(generateRoomCode(format)).toMatch(/^[2-9A-HJKMNP-Z]{6}$/);
  });

  it("use every character", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 500; i++) for (const ch of generateRoomCode(format)) seen.add(ch);
    expect(seen.size).toBe(format.alphabet.length);
  });

  it("retry when a code is taken", async () => {
    let calls = 0;
    const result = await claimRoomCode(format, async (code) => {
      calls++;
      return calls < 3 ? false : `room ${code}`;
    });
    expect(calls).toBe(3);
    expect(result.value).toBe(`room ${result.code}`);
  });

  it("give up after the allowed attempts", async () => {
    let calls = 0;
    const claim = async () => {
      calls++;
      return false as const;
    };
    await expect(claimRoomCode(format, claim, { attempts: 4 })).rejects.toBeInstanceOf(
      RoomCodeExhaustedError,
    );
    expect(calls).toBe(4);
  });
});
