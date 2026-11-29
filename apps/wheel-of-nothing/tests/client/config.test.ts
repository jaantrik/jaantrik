import { describe, expect, it } from "vitest";
import { cleanRoomCode, codeFromHash, joinUrl, roomSocketUrl } from "../../src/client/config.ts";
import { parseServerMessage } from "../../src/client/server-message.ts";

describe("room codes", () => {
  it("reads a code from the location hash", () => {
    expect(codeFromHash("#ABC234")).toBe("ABC234");
    expect(codeFromHash("#abc234")).toBe("ABC234");
    expect(codeFromHash("")).toBeNull();
    expect(codeFromHash("#ABC23")).toBeNull();
    expect(codeFromHash("#ABC230")).toBeNull(); // 0 isn't in the alphabet
  });

  it("cleans typed codes", () => {
    expect(cleanRoomCode(" abc-234 xyz")).toBe("ABC234");
    expect(cleanRoomCode("o0i1l")).toBe("");
  });

  it("builds the join link with the code in the fragment", () => {
    expect(joinUrl("https://jaantrik.dev", "ABC234")).toBe(
      "https://jaantrik.dev/games/wheel-of-nothing/play/#ABC234",
    );
  });

  it("builds the socket URL on the page origin", () => {
    expect(roomSocketUrl("https://jaantrik.dev", "ABC234")).toBe(
      "wss://jaantrik.dev/games/wheel-of-nothing/api/rooms/ABC234/ws",
    );
  });
});

describe("parseServerMessage", () => {
  it("accepts known messages", () => {
    expect(parseServerMessage('{"type":"you","teamId":"t1","token":"x"}')).toEqual({
      type: "you",
      teamId: "t1",
      token: "x",
    });
  });

  it("rejects unknown or malformed ones", () => {
    expect(parseServerMessage("pong")).toBeNull();
    expect(parseServerMessage('{"type":"you","teamId":5}')).toBeNull();
    expect(parseServerMessage('{"type":"state","state":null}')).toBeNull();
    expect(parseServerMessage("[1]")).toBeNull();
  });
});
