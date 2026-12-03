import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import * as v from "valibot";
import { afterEach, describe, expect, it, vi } from "vitest";
import { count } from "../../src/worker/stats.ts";
import { Client, createRoom, postRoom, roomStub } from "./helpers.ts";

const Stored = v.object({ puzzle: v.object({ phrase: v.string() }) });

function recorded() {
  const stats = env.STATS;
  if (!stats) throw new Error("no STATS binding");
  return vi.spyOn(stats, "writeDataPoint");
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("anonymous event counts", () => {
  it("counts a created room, and nothing for a refused one", async () => {
    const spy = recorded();
    await postRoom({ body: { turnstileToken: "wrong" } });
    expect(spy).not.toHaveBeenCalled();
    await createRoom();
    expect(spy.mock.calls).toEqual([
      [{ indexes: ["room_created"], blobs: ["room_created"], doubles: [0, 0] }],
    ]);
  });

  it("counts a game starting and finishing once, with only numbers", async () => {
    const spy = recorded();
    const { code, hostToken } = await createRoom({ speed: 50 });
    const host = await Client.host(code, hostToken);
    const phone = await Client.player(code);
    await phone.join("Owls");
    host.send({ type: "updateSettings", settings: { totalRounds: 1, clock: "off" } });
    host.send({ type: "start" });
    await host.waitForState((s) => s.phase === "TURN_IDLE");
    // The only team solves the only round, reading the answer from the room's own state.
    const { puzzle } = await runInDurableObject(roomStub(code), (_room, state) => {
      const row = state.storage.sql.exec<{ game: string }>("SELECT game FROM room").one();
      return v.parse(Stored, JSON.parse(row.game));
    });
    phone.send({ type: "solveStart" });
    phone.send({ type: "solve", guess: puzzle.phrase });
    await host.waitForState((s) => s.phase === "ROUND_OVER");
    host.send({ type: "nextRound" });
    await host.waitForState((s) => s.phase === "GAME_OVER");

    const events = spy.mock.calls.map(([point]) => point);
    expect(events.slice(1)).toEqual([
      { indexes: ["game_started"], blobs: ["game_started"], doubles: [1, 0] },
      { indexes: ["game_finished"], blobs: ["game_finished"], doubles: [1, 1] },
    ]);
    expect(JSON.stringify(events)).not.toContain(code);
    expect(JSON.stringify(events)).not.toContain("Owls");
  });

  it("never breaks a game when counting is unavailable or fails", () => {
    const withoutBinding = { ROOMS: env.ROOMS, ASSETS: env.ASSETS };
    expect(() => count(withoutBinding, "room_created")).not.toThrow();
    recorded().mockImplementation(() => {
      throw new Error("down");
    });
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => count(env, "room_created")).not.toThrow();
    expect(logged.mock.calls).toEqual([[{ event: "stats_write_failed", reason: "Error" }]]);
  });
});
