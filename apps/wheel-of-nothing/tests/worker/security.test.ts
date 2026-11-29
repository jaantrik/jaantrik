// Security and privacy controls of the room (plan 9, 10) not already covered by the HTTP,
// socket and game tests.

import { runInDurableObject } from "cloudflare:test";
import { describe, expect, it, vi } from "vitest";
import { MAX_GUESS, MAX_TEAM_NAME } from "../../src/engine/constants.ts";
import { CLOSE } from "../../src/protocol/messages.ts";
import { MAX_PENDING_SOCKETS, MAX_SOCKETS } from "../../src/worker/room.ts";
import { Client, createRoom, freshIp, openSocket, roomStub } from "./helpers.ts";

describe("limits inside a room", () => {
  it("stops one IP guessing tokens, without locking out anyone else", async () => {
    const { code } = await createRoom();
    const ip = freshIp();
    for (let i = 0; i < 30; i++) {
      const guess = await Client.open(code, { ip });
      guess.send({ type: "hello", v: 1, role: "host", token: `guess-${i}`.padEnd(43, "x") });
      expect(await guess.waitForClose()).toMatchObject({ code: CLOSE.unauthorized });
    }
    const blocked = await Client.open(code, { ip });
    blocked.send({ type: "hello", v: 1, role: "player" });
    expect(await blocked.waitForClose()).toMatchObject({ code: CLOSE.rateLimited });
    expect(blocked.state).toBeNull();

    const other = await Client.player(code);
    expect(other.state?.phase).toBe("LOBBY");
  });

  it("counts join and reclaim attempts too", async () => {
    const { code } = await createRoom();
    const owner = await Client.player(code);
    const { teamId } = await owner.join("Owls");

    const ip = freshIp();
    const phones: Client[] = [];
    // Three phones share the IP, so the per-socket message limit isn't what stops them.
    for (let i = 0; i < 3; i++) {
      const phone = await Client.open(code, { ip });
      phone.send({ type: "hello", v: 1, role: "player" });
      await phone.next("welcome");
      phones.push(phone);
    }
    // 3 hellos + 27 attempts reach the limit of 30.
    for (const phone of phones) {
      for (let i = 0; i < 9; i++) {
        phone.send(i % 2 ? { type: "reclaim", teamId } : { type: "join", teamName: "Owls" });
      }
    }
    const last = phones[0];
    if (!last) throw new Error("no phone");
    await last.next("toast");
    const mark = last.mark();
    last.send({ type: "join", teamName: "Bats" });
    await last.next("error", (m) => m.code === "rateLimited", mark);
    expect(owner.state?.teams).toHaveLength(1);
  });

  it("caps the sockets a room holds", async () => {
    const { code } = await createRoom();
    for (let i = 0; i < MAX_SOCKETS; i++) await Client.player(code);
    expect((await openSocket(code)).status).toBe(429);
  });

  it("drops the oldest silent socket rather than let them fill the room", async () => {
    const { code } = await createRoom();
    const seated = await Client.player(code);
    const silent: Client[] = [];
    for (let i = 0; i < MAX_PENDING_SOCKETS; i++) silent.push(await Client.open(code));
    expect(silent.some((c) => c.closed)).toBe(false);

    for (let i = 0; i < MAX_SOCKETS; i++) silent.push(await Client.open(code));
    const [oldest] = silent;
    expect(await oldest?.waitForClose()).toMatchObject({ code: CLOSE.rateLimited });
    // A new device still gets in, and one that had said hello keeps its seat.
    const newcomer = await Client.player(code);
    await newcomer.join("Owls");
    await seated.waitForState((s) => s.teams.length === 1);
    expect(seated.closed).toBeNull();
  });
});

describe("untrusted input", () => {
  it.each([
    ["a bare null", "null"],
    ["a null hello token", '{"type":"hello","v":1,"role":"player","token":null}'],
    ["a null team name", '{"type":"join","teamName":null}'],
    ["a null reclaim", '{"type":"reclaim","teamId":null}'],
    ["an extra field", '{"type":"spin","teamId":"t1"}'],
    ["an oversized guess", JSON.stringify({ type: "solve", guess: "A".repeat(MAX_GUESS * 2 + 1) })],
  ])("closes the sender of %s and carries on (B2)", async (_what, frame) => {
    const { code } = await createRoom();
    const bad = await Client.player(code);
    bad.send(frame);
    expect(await bad.waitForClose()).toMatchObject({ code: CLOSE.badMessage });
    const next = await Client.player(code);
    await next.join("Owls");
  });

  it("refuses a team name too long for the shared screen", async () => {
    const { code } = await createRoom();
    const phone = await Client.player(code);
    const mark = phone.mark();
    phone.send({ type: "join", teamName: "x".repeat(MAX_TEAM_NAME + 1) });
    await phone.next("toast", () => true, mark);
    expect(phone.messages.some((m) => m.type === "you" && m.teamId !== null)).toBe(false);
  });

  it("ignores a phone that acts out of turn", async () => {
    const { code, hostToken } = await createRoom();
    const host = await Client.host(code, hostToken);
    const a = await Client.player(code);
    const b = await Client.player(code);
    const { teamId: aId } = await a.join("Owls");
    await b.join("Bats");
    host.send({ type: "start" });
    await host.waitForState((s) => s.phase === "TURN_IDLE" && s.currentTeamId === aId);
    const rows = () => runInDurableObject(roomStub(code), (room) => room.rowsWritten);
    const before = await rows();

    b.send({ type: "spin" });
    b.send({ type: "solveStart" });
    b.send("ping");
    await b.waitForPong();
    // A rejected action writes nothing (plan 7.3).
    expect(await rows()).toBe(before);
    expect(host.state?.phase).toBe("TURN_IDLE");
  });
});

describe("privacy", () => {
  it("stores only hashes of the tokens", async () => {
    const { code, hostToken } = await createRoom();
    const phone = await Client.player(code);
    const { token } = await phone.join("Owls");
    const stored = await runInDurableObject(roomStub(code), (_room, state) =>
      JSON.stringify(state.storage.sql.exec("SELECT meta, game FROM room").toArray()),
    );
    expect(stored).toContain("Owls");
    expect(stored).not.toContain(hostToken);
    expect(stored).not.toContain(token);
  });

  it("logs nothing while teams join, play and are turned away", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((level) =>
      vi.spyOn(console, level),
    );
    const { code, hostToken } = await createRoom();
    const host = await Client.host(code, hostToken);
    const phone = await Client.player(code);
    await phone.join("Secretive Owls");
    host.send({ type: "start" });
    await host.waitForState((s) => s.phase === "TURN_IDLE");
    phone.send({ type: "solveStart" });
    await host.waitForState((s) => s.phase === "SOLVING");
    phone.send({ type: "solve", guess: "A PRIVATE GUESS" });
    await host.waitForState((s) => s.locked);
    phone.send("not json");
    await phone.waitForClose();
    for (const spy of spies) {
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    }
  });
});
