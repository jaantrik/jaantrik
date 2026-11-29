import { describe, expect, it } from "vitest";
import { CLOSE, MAX_CLIENT_FRAME } from "../../src/protocol/messages.ts";
import { Client, createRoom } from "./helpers.ts";

describe("hello and host authentication", () => {
  it("welcomes the host with the room code and state", async () => {
    const { code, hostToken } = await createRoom();
    const host = await Client.host(code, hostToken);
    expect(host.messages[0]).toEqual({ type: "welcome", role: "host", code, teamId: null });
    expect(host.state?.phase).toBe("LOBBY");
  });

  it("closes a host hello with the wrong token", async () => {
    const { code } = await createRoom();
    const client = await Client.open(code);
    client.send({ type: "hello", v: 1, role: "host", token: "x".repeat(43) });
    expect(await client.waitForClose()).toMatchObject({ code: CLOSE.unauthorized });
    expect(client.messages).toEqual([
      expect.objectContaining({ type: "error", code: "unauthorized" }),
    ]);
  });

  it("closes a socket that sends anything before hello", async () => {
    const { code } = await createRoom();
    const client = await Client.open(code);
    client.send({ type: "start" });
    expect(await client.waitForClose()).toMatchObject({ code: CLOSE.unauthorized });
  });

  it("refuses host actions from players and play from the host", async () => {
    const { code, hostToken } = await createRoom();
    const host = await Client.host(code, hostToken);
    const phone = await Client.player(code);
    await phone.join("Owls");
    let mark = phone.mark();
    phone.send({ type: "start" });
    await phone.next("error", (m) => m.code === "unauthorized", mark);
    expect(host.state?.phase).toBe("LOBBY");
    mark = host.mark();
    host.send({ type: "spin" });
    await host.next("error", (m) => m.code === "unauthorized", mark);
  });

  it("lets a newer host screen replace the older one, which is told", async () => {
    const { code, hostToken } = await createRoom();
    const first = await Client.host(code, hostToken);
    await Client.host(code, hostToken);
    expect(await first.waitForClose()).toMatchObject({ code: CLOSE.replaced });
    expect(first.messages.some((m) => m.type === "toast")).toBe(true);
  });
});

describe("bad frames and flooding", () => {
  it("closes on malformed JSON, unknown types, binary and oversized frames", async () => {
    const { code } = await createRoom();
    for (const frame of [
      "{nope",
      JSON.stringify({ type: "teleport" }),
      "x".repeat(MAX_CLIENT_FRAME + 1),
    ]) {
      const client = await Client.player(code);
      client.send(frame);
      expect(await client.waitForClose()).toMatchObject({ code: CLOSE.badMessage });
      expect(client.messages.at(-1)).toMatchObject({ type: "error", code: "badMessage" });
    }
    const binary = await Client.player(code);
    binary.ws.send(new Uint8Array([1, 2, 3]));
    expect(await binary.waitForClose()).toMatchObject({ code: CLOSE.badMessage });
  });

  it("closes a socket that floods the room", async () => {
    const { code } = await createRoom();
    const client = await Client.player(code);
    for (let i = 0; i < 40; i++) client.send({ type: "pass" });
    expect(await client.waitForClose()).toMatchObject({ code: CLOSE.rateLimited });
  });

  it("answers heartbeat pings without involving the game", async () => {
    const { code } = await createRoom();
    const client = await Client.player(code);
    client.send("ping");
    await client.waitForPong();
    expect(client.closed).toBeNull();
  });
});

describe("teams", () => {
  it("joins with a name and gets a token for this room", async () => {
    const { code, hostToken } = await createRoom();
    const host = await Client.host(code, hostToken);
    const phone = await Client.player(code);
    const { teamId, token } = await phone.join("  Night   Owls ");
    expect(token.length).toBeGreaterThanOrEqual(22);
    const state = await host.waitForState((s) => s.teams.length === 1);
    expect(state.teams[0]).toMatchObject({ id: teamId, name: "Night Owls", connected: true });
  });

  it("reports name problems as a toast", async () => {
    const { code } = await createRoom();
    const a = await Client.player(code);
    await a.join("Owls");
    const b = await Client.player(code);
    const mark = b.mark();
    b.send({ type: "join", teamName: "owls" });
    const toast = await b.next("toast", () => true, mark);
    expect(toast.text).toContain("taken");
  });

  it("reconnects with the team token, and goes offline when the last socket closes", async () => {
    const { code, hostToken } = await createRoom();
    const host = await Client.host(code, hostToken);
    const phone = await Client.player(code);
    const { teamId, token } = await phone.join("Owls");
    phone.close();
    await host.waitForState((s) => s.teams[0]?.connected === false);

    const again = await Client.player(code, token);
    expect(again.messages).toContainEqual({ type: "you", teamId });
    expect(again.messages).toContainEqual(expect.objectContaining({ type: "welcome", teamId }));
    await host.waitForState((s) => s.teams[0]?.connected === true);
  });

  it("treats an unknown token as no team", async () => {
    const { code } = await createRoom();
    const phone = await Client.player(code, "y".repeat(43));
    expect(phone.messages).toContainEqual({ type: "you", teamId: null });
  });

  it("replaces an older socket that uses the same token, and tells it", async () => {
    const { code } = await createRoom();
    const first = await Client.player(code);
    const { token } = await first.join("Owls");
    await Client.player(code, token);
    expect(await first.waitForClose()).toMatchObject({ code: CLOSE.replaced });
    expect(first.messages.some((m) => m.type === "toast")).toBe(true);
    // Still connected through the new socket. A new device gets the state as it is now, whereas
    // an earlier one may date from the join.
    const observer = await Client.player(code);
    expect(observer.state?.teams[0]?.connected).toBe(true);
  });

  it("moves a team to a new phone only with the host's approval", async () => {
    const { code, hostToken } = await createRoom();
    const host = await Client.host(code, hostToken);
    const oldPhone = await Client.player(code);
    const { teamId, token: oldToken } = await oldPhone.join("Owls");

    // Declined: nothing changes.
    const newPhone = await Client.player(code);
    newPhone.send({ type: "reclaim", teamId });
    let request = await host.next("reclaimRequest");
    expect(request).toMatchObject({ teamId, teamName: "Owls" });
    let mark = newPhone.mark();
    host.send({ type: "resolveReclaim", requestId: request.requestId, approve: false });
    await host.next("reclaimCleared", (m) => m.requestId === request.requestId);
    await newPhone.next("toast", (m) => m.text.includes("no"), mark);
    expect(oldPhone.closed).toBeNull();

    // Approved: the new phone gets a fresh token and the old one is replaced.
    const hostMark = host.mark();
    newPhone.send({ type: "reclaim", teamId });
    request = await host.next("reclaimRequest", () => true, hostMark);
    mark = newPhone.mark();
    host.send({ type: "resolveReclaim", requestId: request.requestId, approve: true });
    const you = await newPhone.next("you", (m) => m.teamId === teamId, mark);
    expect(you.token).toBeDefined();
    expect(you.token).not.toBe(oldToken);
    expect(await oldPhone.waitForClose()).toMatchObject({ code: CLOSE.replaced });
    expect(oldPhone.messages.at(-1)).toMatchObject({
      type: "toast",
      text: "Another phone took over Owls.",
    });

    // The old token no longer works.
    const stale = await Client.player(code, oldToken);
    expect(stale.messages).toContainEqual({ type: "you", teamId: null });
  });

  it("shows pending reclaim requests to a host that connects later, and withdraws them on close", async () => {
    const { code, hostToken } = await createRoom();
    const owner = await Client.player(code);
    const { teamId } = await owner.join("Owls");
    const asker = await Client.player(code);
    asker.send({ type: "reclaim", teamId });
    // Messages are handled in order, so a reply to a second one means the reclaim is in. The
    // request itself gets no toast: the phone would take it as the host's answer.
    asker.send({ type: "spin" });
    const reply = await asker.next("toast");
    expect(reply.text).toBe("Join a team first.");
    const host = await Client.host(code, hostToken);
    const request = await host.next("reclaimRequest");
    asker.close();
    await host.next("reclaimCleared", (m) => m.requestId === request.requestId);
  });

  it("frees a team released in the lobby; the host can remove one", async () => {
    const { code, hostToken } = await createRoom();
    const host = await Client.host(code, hostToken);
    const a = await Client.player(code);
    const b = await Client.player(code);
    await a.join("Owls");
    const { teamId: bId } = await b.join("Bats");
    await host.waitForState((s) => s.teams.length === 2);

    let mark = a.mark();
    a.send({ type: "release" });
    await a.next("you", (m) => m.teamId === null, mark);
    await host.waitForState((s) => s.teams.length === 1);

    mark = b.mark();
    host.send({ type: "removeTeam", teamId: bId });
    await b.next("toast", (m) => m.text === "The host removed your team.", mark);
    await host.waitForState((s) => s.teams.length === 0);
  });
});

describe("play", () => {
  it("runs a turn over WebSockets", async () => {
    const { code, hostToken } = await createRoom({ speed: 50 });
    const host = await Client.host(code, hostToken);
    const a = await Client.player(code);
    const b = await Client.player(code);
    const { teamId: aId } = await a.join("Owls");
    await b.join("Bats");
    host.send({ type: "updateSettings", settings: { clock: "off" } });
    await host.waitForState((s) => s.settings.clock === "off");
    host.send({ type: "start" });
    const started = await host.waitForState((s) => s.phase === "TURN_IDLE");
    expect(started.currentTeamId).toBe(aId);
    expect(started.board?.words.flat().every((ch) => ch === null)).toBe(true);
    await a.next("fx", (m) => m.fx.type === "newRound");

    a.send({ type: "spin" });
    await host.waitForState((s) => s.phase === "WHEEL_SPINNING");
    await host.next("fx", (m) => m.fx.type === "spin");
    // The wheel resolves through the alarm: a letter pick, another spin or the next team.
    const after = await host.waitForState(
      (s) => s.phase !== "WHEEL_SPINNING" && !(s.locked && s.countdown !== null),
    );
    expect(["GUESS_CONSONANT", "TURN_IDLE"]).toContain(after.phase);
  });
});
