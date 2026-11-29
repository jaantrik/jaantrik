// The turn clock waits while no team in play is connected.

import { describe, expect, it } from "vitest";
import { Driver } from "./harness.ts";

const CLOCK = { turnTimeLimitMs: 1000, solveTimeLimitMs: 3000 };
const HOUR = 3_600_000;

function game(...names: string[]) {
  const d = new Driver({ settings: CLOCK });
  const ids = d.join(...names);
  d.send({ type: "start" }).setPuzzle("HELLO WORLD").clearFlash();
  const drop = (...teams: string[]) => {
    for (const teamId of teams) d.send({ type: "disconnected", teamId });
  };
  const back = (teamId: string) => d.send({ type: "connected", teamId });
  return { d, ids, drop, back };
}

describe("an abandoned game", () => {
  it("stops the clock once the last team leaves, and nothing more happens", () => {
    const { d, ids, drop } = game("A", "B");
    const [a = "", b = ""] = ids;
    d.advance(400);
    drop(a);
    expect(d.state.deadline?.kind).toBe("turnClock");
    drop(b);
    expect(d.state.deadline).toBeNull();
    expect(d.pub.turnClock).toBeNull();

    const before = d.state;
    d.advance(HOUR);
    expect(d.state).toEqual(before);
    expect(d.cur.id).toBe(a);
  });

  it("resumes with the time that was left, whichever team returns", () => {
    const { d, ids, drop, back } = game("A", "B");
    const [a = "", b = ""] = ids;
    d.advance(400);
    drop(a, b);
    d.advance(HOUR);
    back(b);
    expect(d.pub.turnClock).toMatchObject({ remainingMs: 600, totalMs: 1000 });
    d.advance(599);
    expect(d.state.locked).toBe(false);
    d.advance(1);
    expect(d.fxTypes()).toContain("timeUp");
  });

  it("gives no extra time for dropping off while typing an answer or backing out", () => {
    const { d, ids, drop, back } = game("A");
    const [a = ""] = ids;
    d.advance(400);
    d.send({ type: "solveStart", teamId: a });
    d.advance(1000);
    drop(a);
    d.advance(HOUR);
    back(a);
    expect(d.pub.turnClock?.remainingMs).toBe(2000);
    // The decision clock had 600 ms left when typing began and ran out while typing.
    d.send({ type: "cancel", teamId: a });
    expect(d.state.locked).toBe(true);
  });

  it("finishes a spin and a pause already running, then waits on the next turn", () => {
    const { d, ids, drop } = game("A", "B");
    d.forceSpin("LOSE A TURN");
    drop(...ids);
    d.advance(50);
    expect(d.state.locked).toBe(true);
    d.advance(50);
    expect(d.state).toMatchObject({ locked: false, phase: "TURN_IDLE", deadline: null });
    expect(d.state.pausedClock?.remainingMs).toBe(1000);
  });

  it("moves on from a round break and waits at the start of the next round", () => {
    const d = new Driver({ settings: { ...CLOCK, roundOverAutoAdvanceMs: 200 } });
    const [a] = d.join("A");
    d.send({ type: "start" }).setPuzzle("HELLO WORLD");
    d.send({ type: "solveStart", teamId: a }).send({
      type: "solve",
      teamId: a,
      guess: "HELLO WORLD",
    });
    d.send({ type: "disconnected", teamId: a });
    d.advance(HOUR);
    expect(d.state).toMatchObject({ round: 2, phase: "TURN_IDLE", deadline: null });
  });

  it("stays paused when the host skips a turn, and forgets the clock on a lobby reset", () => {
    const { d, ids, drop, back } = game("A", "B");
    const [a = ""] = ids;
    drop(...ids);
    d.send({ type: "skipTurn" });
    expect(d.state.deadline).toBeNull();
    d.send({ type: "resetLobby" });
    expect(d.state).toMatchObject({ phase: "LOBBY", pausedClock: null, deadline: null });
    d.send({ type: "addTeam", name: "C" });
    expect(d.state.deadline).toBeNull();
    back(a);
    expect(d.state.deadline).toBeNull();
  });

  it("pauses a tie-breaker even if a team that is sitting out stays connected", () => {
    const { d, ids } = game("A", "B");
    const [a = "", b = ""] = ids;
    d.state = { ...d.state, activeTeamIds: [a], isTieBreaker: true };
    d.send({ type: "disconnected", teamId: a });
    expect(d.team(b).connected).toBe(true);
    expect(d.state.deadline).toBeNull();
  });

  it("still picks up a room stored before the clock could pause", () => {
    const { d, ids } = game("A");
    const { pausedClock: _absent, ...old } = d.state;
    d.state = old;
    d.send({ type: "disconnected", teamId: ids[0] ?? "" });
    expect(d.state.pausedClock?.remainingMs).toBe(1000);
  });
});
