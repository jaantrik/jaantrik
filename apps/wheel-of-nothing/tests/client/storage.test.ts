import { afterEach, describe, expect, it, vi } from "vitest";
import {
  loadHostToken,
  loadSoundPref,
  loadTeamClaim,
  saveHostToken,
  saveSoundPref,
  saveTeamClaim,
} from "../../src/client/storage.ts";

const blocked = (): never => {
  throw new Error("blocked");
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("blocked storage", () => {
  it("keeps tokens and preferences for the visit", () => {
    vi.stubGlobal("window", {
      localStorage: { getItem: blocked, setItem: blocked, removeItem: blocked },
    });
    saveHostToken("ABC234", "host-token");
    saveTeamClaim("ABC234", { teamId: "t1", token: "team-token" });
    saveSoundPref(false);
    expect(loadHostToken("ABC234")).toBe("host-token");
    expect(loadTeamClaim("ABC234")).toEqual({ teamId: "t1", token: "team-token" });
    expect(loadSoundPref()).toBe(false);
    saveTeamClaim("ABC234", null);
    expect(loadTeamClaim("ABC234")).toBeNull();
  });

  it("prefers the newer value when only writing fails", () => {
    vi.stubGlobal("window", {
      localStorage: { getItem: () => "on", setItem: blocked, removeItem: blocked },
    });
    saveSoundPref(false);
    expect(loadSoundPref()).toBe(false);
  });
});
