import { evictDurableObject, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { describe, expect, it, vi } from "vitest";
import { CLOSE, STALE_SOCKET_MS } from "../../src/protocol/messages.ts";
import { HELLO_TIMEOUT_MS, IDLE_MS, MAX_AGE_MS } from "../../src/worker/room.ts";
import { answer } from "../../scripts/rehearsal/bot.ts";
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
    // Real speed, so the spin can't resolve during the eviction or the late player's hello.
    const { code, host, a, stub } = await startedGame(1);
    a.send({ type: "spin" });
    const spinning = await host.waitForState((s) => s.phase === "WHEEL_SPINNING");
    await evictDurableObject(stub);

    // A device connecting now sees the persisted spin...
    const late = await Client.player(code);
    expect(late.state?.phase).toBe("WHEEL_SPINNING");
    expect(late.state?.wheel.spin?.id).toBe(spinning.wheel.spin?.id);
    // ...and once it is due, the alarm resolves it, also for sockets from before the eviction.
    await runInDurableObject(stub, (_room, state) => {
      state.storage.sql.exec(
        "UPDATE room SET game = json_set(game, '$.deadline.at', ?) WHERE id = 1",
        Date.now() - 1000,
      );
    });
    await evictDurableObject(stub);
    expect(await runDurableObjectAlarm(stub)).toBe(true);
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

/** Backdate a room field and reload the room. */
async function backdate(code: string, field: "createdAt" | "lastActiveAt", ago: number) {
  const stub = roomStub(code);
  await runInDurableObject(stub, (_room, state) => {
    state.storage.sql.exec(
      `UPDATE room SET meta = json_set(meta, '$.${field}', ?) WHERE id = 1`,
      Date.now() - ago,
    );
  });
  await evictDurableObject(stub); // reload the backdated row
  return stub;
}

/** Backdate a room field, reload the room and run its alarm. */
async function expire(field: "createdAt" | "lastActiveAt", ago: number) {
  const { code, hostToken } = await createRoom();
  const host = await Client.host(code, hostToken);
  const phone = await Client.player(code);
  await phone.join("Owls");
  const stub = await backdate(code, field, ago);
  expect(await runDurableObjectAlarm(stub)).toBe(true);
  return { code, host, phone, stub };
}

describe("a game everyone has left", () => {
  it("sets no more game alarms until a phone returns", async () => {
    const { code, hostToken } = await createRoom();
    const host = await Client.host(code, hostToken);
    const phone = await Client.player(code);
    const { token } = await phone.join("Owls");
    host.send({ type: "start" });
    await host.waitForState((s) => s.turnClock !== null);
    phone.close();
    await host.waitForState((s) => s.turnClock === null);

    const alarmAt = () =>
      runInDurableObject(roomStub(code), (_room, state) => state.storage.getAlarm());
    // The clock's alarm is still set (alarms only move earlier). It finds nothing to do, and
    // only the room's expiry is left.
    const rows = () => runInDurableObject(roomStub(code), (room) => room.writeCounts.sqlRows);
    const before = await rows();
    expect(await runDurableObjectAlarm(roomStub(code))).toBe(true);
    expect(await rows()).toBe(before);
    expect(await alarmAt()).toBeGreaterThan(Date.now() + IDLE_MS - 60_000);

    await Client.player(code, token);
    await host.waitForState((s) => s.turnClock !== null);
    expect(await alarmAt()).toBeLessThan(Date.now() + 60_000);
  });
});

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

  it("ends on a message that arrives before the late alarm", async () => {
    const { code, hostToken } = await createRoom();
    const host = await Client.host(code, hostToken);
    await backdate(code, "lastActiveAt", IDLE_MS + 1000);
    host.send({ type: "updateSettings", settings: { totalRounds: 3 } });
    expect(await host.waitForClose()).toMatchObject({ code: CLOSE.roomEnded });
    expect(host.state?.settings.totalRounds).not.toBe(3);
    expect((await openSocket(code)).status).toBe(404);
  });

  it("tries again if deleting the storage fails", async () => {
    const { code } = await createRoom();
    const stub = await backdate(code, "lastActiveAt", IDLE_MS + 1000);
    const tables = await runInDurableObject(stub, async (room, state) => {
      const failure = vi.spyOn(state.storage, "deleteAll").mockRejectedValueOnce(new Error("no"));
      await expect(room.alarm()).rejects.toThrow("no");
      expect(await state.storage.getAlarm()).not.toBeNull();
      await room.alarm();
      failure.mockRestore();
      return state.storage.sql
        .exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'room'")
        .toArray().length;
    });
    expect(tables).toBe(0);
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

describe("reclaiming a team", () => {
  it("leaves the old phone in charge if the new token can't be stored", async () => {
    const { code, hostToken } = await createRoom();
    const host = await Client.host(code, hostToken);
    const oldPhone = await Client.player(code);
    const { teamId, token } = await oldPhone.join("Owls");
    const newPhone = await Client.player(code);
    newPhone.send({ type: "reclaim", teamId });
    const { requestId } = await host.next("reclaimRequest");
    const stub = roomStub(code);
    await runInDurableObject(stub, async (room, state) => {
      state.storage.sql.exec(
        "CREATE TRIGGER fail BEFORE UPDATE ON room BEGIN SELECT RAISE(ABORT, 'disk full'); END",
      );
      const hostSocket = state.getWebSockets().find((ws) => {
        const att: unknown = ws.deserializeAttachment();
        return typeof att === "object" && att !== null && "role" in att && att.role === "host";
      });
      if (!hostSocket) throw new Error("no host socket");
      const approve = JSON.stringify({ type: "resolveReclaim", requestId, approve: true });
      await expect(room.webSocketMessage(hostSocket, approve)).rejects.toThrow("disk full");
      state.storage.sql.exec("DROP TRIGGER fail");
    });
    expect(oldPhone.closed).toBeNull();
    expect(newPhone.messages).not.toContainEqual(expect.objectContaining({ teamId }));
    const again = await Client.player(code, token);
    expect(again.messages).toContainEqual({ type: "you", teamId });
  });
});

describe("late and withdrawn requests", () => {
  it("ignores a host hello that arrives after the hello timeout", async () => {
    const { code, hostToken } = await createRoom();
    const host = await Client.host(code, hostToken);
    const late = await Client.open(code);
    await runInDurableObject(roomStub(code), (_room, state) => {
      for (const ws of state.getWebSockets()) {
        const att: unknown = ws.deserializeAttachment();
        if (typeof att === "object" && att !== null && "role" in att && att.role === "pending") {
          ws.serializeAttachment({ ...att, connectedAt: Date.now() - HELLO_TIMEOUT_MS - 1000 });
        }
      }
    });
    late.send({ type: "hello", v: 1, role: "host", token: hostToken });
    expect(await late.waitForClose()).toMatchObject({ code: CLOSE.unauthorized });
    expect(host.closed).toBeNull();
  });

  it("tells the host when joining withdraws a reclaim request", async () => {
    const { code, hostToken } = await createRoom();
    const host = await Client.host(code, hostToken);
    const owner = await Client.player(code);
    const { teamId } = await owner.join("Owls");
    const asker = await Client.player(code);
    asker.send({ type: "reclaim", teamId });
    const { requestId } = await host.next("reclaimRequest");
    await asker.join("Bats");
    await host.next("reclaimCleared", (m) => m.requestId === requestId);
  });
});

describe("joining", () => {
  it("delivers the team token when only one write succeeds", async () => {
    const { code, hostToken } = await createRoom();
    const host = await Client.host(code, hostToken);
    const phone = await Client.player(code);
    const stub = roomStub(code);
    await runInDurableObject(stub, async (room, state) => {
      const sql = state.storage.sql;
      sql.exec("CREATE TABLE writes (n INTEGER)");
      sql.exec(
        "CREATE TRIGGER once BEFORE UPDATE ON room WHEN EXISTS (SELECT 1 FROM writes) " +
          "BEGIN SELECT RAISE(ABORT, 'disk full'); END",
      );
      sql.exec(
        "CREATE TRIGGER counted AFTER UPDATE ON room BEGIN INSERT INTO writes VALUES (1); END",
      );
      const player = state.getWebSockets().find((ws) => {
        const att: unknown = ws.deserializeAttachment();
        return typeof att === "object" && att !== null && "role" in att && att.role === "player";
      });
      if (!player) throw new Error("no player socket");
      await room.webSocketMessage(player, JSON.stringify({ type: "join", teamName: "Owls" }));
    });
    const you = await phone.next("you", (m) => m.teamId !== null);
    expect(you.token).toBeDefined();
    await host.waitForState((s) => s.teams.length === 1);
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
    await pinging.waitForPong();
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
