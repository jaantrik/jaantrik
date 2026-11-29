import { evictDurableObject, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { CLOSE, STALE_SOCKET_MS } from "../../src/protocol/messages.ts";
import { IDLE_MS, MAX_AGE_MS } from "../../src/worker/room.ts";
import { answer } from "./bot.ts";
import { Client, createRoom, openSocket, roomStub } from "./helpers.ts";

/** A started two-team game with the clock off. */
async function startedGame(speed: number) {
  const { code, hostToken } = await createRoom({ speed });
  const host = await Client.host(code, hostToken);
  const a = await Client.player(code);
  const b = await Client.player(code);
  const { teamId: aId } = await a.join("Owls");
  const { teamId: bId, token: bToken } = await b.join("Bats");
  host.send({ type: "updateSettings", settings: { clock: "off" } });
  await host.waitForState((s) => s.settings.clock === "off");
  host.send({ type: "start" });
  await host.waitForState((s) => s.phase === "TURN_IDLE" && s.currentTeamId === aId);
  return { code, hostToken, host, a, b, aId, bId, bToken, stub: roomStub(code) };
}

describe("resuming after the Durable Object is evicted", () => {
  it("finishes a spin that was in flight", async () => {
    const { code, host, a, stub } = await startedGame(20);
    a.send({ type: "spin" });
    const spinning = await host.waitForState((s) => s.phase === "WHEEL_SPINNING");
    await evictDurableObject(stub);

    // A device connecting now sees the persisted spin...
    const late = await Client.player(code);
    expect(late.state?.phase).toBe("WHEEL_SPINNING");
    expect(late.state?.wheel.spin?.id).toBe(spinning.wheel.spin?.id);
    // ...and the alarm still resolves it, for sockets that were connected before the eviction too.
    await host.waitForState((s) => s.phase !== "WHEEL_SPINNING");
    await late.waitForState((s) => s.phase !== "WHEEL_SPINNING");
  });

  it("passes the turn after a pause that was in progress", async () => {
    const { host, a, bId, stub } = await startedGame(20);
    a.send({ type: "pass" });
    const pausing = await host.waitForState((s) => s.locked);
    expect(pausing.countdown?.label).toBe("Next up: Bats");
    await evictDurableObject(stub);
    await host.waitForState((s) => !s.locked && s.currentTeamId === bId);
  });

  it("starts the next round after a round that had ended", async () => {
    const { host, a, stub } = await startedGame(20);
    a.send({ type: "solveStart" });
    const solving = await host.waitForState((s) => s.phase === "SOLVING");
    a.send({ type: "solve", guess: answer(solving) });
    const over = await host.waitForState((s) => s.phase === "ROUND_OVER");
    expect(over.countdown?.label).toBe("Round 2");
    await evictDurableObject(stub);
    await host.waitForState((s) => s.round === 2 && s.phase === "TURN_IDLE");
  });

  it("keeps team tokens, so a phone can reconnect after its socket was dropped", async () => {
    const { code, host, b, bId, bToken, stub } = await startedGame(20);
    await evictDurableObject(stub, { webSockets: "close" });
    await b.waitForClose();
    const again = await Client.player(code, bToken);
    expect(again.messages).toContainEqual({ type: "you", teamId: bId });
    host.close();
  });
});

describe("alarms", () => {
  it("are harmless when they fire twice or early", async () => {
    const { host, a, stub } = await startedGame(1);
    a.send({ type: "pass" });
    await host.waitForState((s) => s.locked); // passTurn is due in 3 s
    await host.next("fx", (m) => m.fx.type === "pass");
    const framesBefore = host.frames.length;
    const writes = await runInDurableObject(stub, async (room) => {
      const before = room.rowsWritten;
      await room.alarm();
      await room.alarm();
      return room.rowsWritten - before;
    });
    expect(writes).toBe(0);
    // The scheduled alarm, run early: nothing is due yet, so nothing changes...
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    expect(host.frames.length).toBe(framesBefore);
    expect(host.state?.locked).toBe(true);
    // ...and the alarm is planned again for the pending pause.
    const alarm = await runInDurableObject(stub, (_room, state) => state.storage.getAlarm());
    expect(alarm).not.toBeNull();
  });
});

/** Backdate a room field, reload the room and run its alarm. */
async function expire(field: "createdAt" | "lastActiveAt", ago: number) {
  const { code, hostToken } = await createRoom();
  const host = await Client.host(code, hostToken);
  const phone = await Client.player(code);
  await phone.join("Owls");
  const stub = roomStub(code);
  await runInDurableObject(stub, (_room, state) => {
    state.storage.sql.exec(
      `UPDATE room SET meta = json_set(meta, '$.${field}', ?) WHERE id = 1`,
      Date.now() - ago,
    );
  });
  await evictDurableObject(stub); // reload the backdated row
  expect(await runDurableObjectAlarm(stub)).toBe(true);
  return { code, host, phone, stub };
}

describe("expiry", () => {
  it.each([
    ["after 12 hours", "createdAt", MAX_AGE_MS + 1000],
    ["after 2 idle hours", "lastActiveAt", IDLE_MS + 1000],
  ] as const)("deletes all storage and closes sockets %s", async (_label, field, ago) => {
    const { code, host, phone, stub } = await expire(field, ago);
    expect(await host.waitForClose()).toMatchObject({ code: CLOSE.roomEnded });
    expect(await phone.waitForClose()).toMatchObject({ code: CLOSE.roomEnded });
    const left = await runInDurableObject(stub, async (_room, state) => ({
      tables: state.storage.sql
        .exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'room'")
        .toArray().length,
      alarm: await state.storage.getAlarm(),
    }));
    expect(left).toEqual({ tables: 0, alarm: null });
    expect((await openSocket(code)).status).toBe(404);
  });

  it("does not end a room that is still in use", async () => {
    const { code, hostToken } = await createRoom();
    const host = await Client.host(code, hostToken);
    expect(await runDurableObjectAlarm(roomStub(code))).toBe(true);
    expect(host.closed).toBeNull();
    const alarm = await runInDurableObject(roomStub(code), (_room, state) =>
      state.storage.getAlarm(),
    );
    expect(alarm).toBeGreaterThan(Date.now() + IDLE_MS - 60_000);
  });
});

describe("half-open sockets", () => {
  it("are closed and their team marked offline when the heartbeat stops", async () => {
    const { code, hostToken } = await createRoom();
    const host = await Client.host(code, hostToken);
    const silent = await Client.player(code);
    const pinging = await Client.player(code);
    await silent.join("Owls");
    await pinging.join("Bats");
    pinging.send("ping");
    await host.waitForState((s) => s.teams.length === 2);
    await new Promise<void>((resolve) => {
      const check = () => (pinging.frames.includes("pong") ? resolve() : setTimeout(check, 10));
      check();
    });
    const stub = roomStub(code);
    // Pretend every socket connected long ago, then drop in-memory "last message" times.
    await runInDurableObject(stub, (_room, state) => {
      for (const ws of state.getWebSockets()) {
        const att: unknown = ws.deserializeAttachment();
        if (typeof att === "object" && att !== null) {
          ws.serializeAttachment({ ...att, connectedAt: Date.now() - STALE_SOCKET_MS - 1000 });
        }
      }
    });
    await evictDurableObject(stub);
    // The next event sweeps: the host's own message keeps it alive.
    host.send({ type: "updateSettings", settings: { totalRounds: 3 } });
    expect(await silent.waitForClose()).toMatchObject({ code: CLOSE.stale });
    const state = await host.waitForState((s) => s.teams[0]?.connected === false);
    expect(state.teams[1]?.connected).toBe(true);
    expect(pinging.closed).toBeNull();
  });
});
