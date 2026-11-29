import { describe, expect, it } from "vitest";
import { Driver } from "./harness.ts";

describe("teams and lobby", () => {
  it("adds teams with unique colors", () => {
    const d = new Driver();
    const [a, b] = d.join("Lovebirds", "Night Owls");
    expect(d.team(a).color).not.toBe(d.team(b).color);
    expect(d.pub.teams.map((t) => t.name)).toEqual(["Lovebirds", "Night Owls"]);
  });

  it("validates team names", () => {
    const d = new Driver();
    d.join("Lovebirds");
    const reject = (name: string) => {
      d.send({ type: "addTeam", name });
      return d.lastReply;
    };
    expect(reject("   ")).toMatchObject({ type: "toast" });
    expect(reject("x".repeat(25))).toMatchObject({ type: "toast" });
    expect(reject("  LOVEBIRDS ")).toMatchObject({
      type: "toast",
      text: expect.stringMatching(/taken/),
    });
    expect(d.state.teams).toHaveLength(1);

    d.send({ type: "addTeam", name: "  Tab\tand\u0007bell  " });
    expect(d.state.teams[1]?.name).toBe("Tab andbell");
  });

  it("caps a room at 8 teams", () => {
    const d = new Driver();
    d.join(...Array.from({ length: 8 }, (_, i) => `Team ${i + 1}`));
    d.send({ type: "addTeam", name: "One too many" });
    expect(d.lastReply).toMatchObject({ type: "toast", text: expect.stringMatching(/full/) });
  });

  it("starting with nobody shows a warning", () => {
    const d = new Driver();
    d.send({ type: "start" });
    expect(d.state.phase).toBe("LOBBY");
    expect(d.pub.flash?.text).toBe("Nobody has joined yet!");
  });

  it("starts with every team, including offline ones; one team is allowed", () => {
    const d = new Driver();
    const [a, b] = d.join("A", "B");
    d.send({ type: "disconnected", teamId: b });
    d.send({ type: "start" });
    expect(d.state.gameTeamIds).toEqual([a, b]);
    expect(d.state.phase).toBe("TURN_IDLE");

    const solo = new Driver();
    solo.join("Solo");
    solo.send({ type: "start" });
    expect(solo.state.phase).toBe("TURN_IDLE");
  });

  it("leaving in the lobby frees the team; mid-game it keeps its slot and score", () => {
    const d = new Driver();
    const [a, b] = d.join("A", "B");
    d.send({ type: "leaveTeam", teamId: b });
    expect(d.state.teams.map((t) => t.id)).toEqual([a]);

    const [c] = d.join("C");
    d.send({ type: "start" });
    d.team(c).total = 900;
    d.send({ type: "leaveTeam", teamId: c });
    expect(d.team(c)).toMatchObject({ connected: false, total: 900 });
    expect(d.state.gameTeamIds).toContain(c);
  });

  it("a team joining mid-game plays from the next game", () => {
    const d = new Driver();
    d.join("A");
    d.send({ type: "start" });
    const [late] = d.join("Late");
    expect(d.state.gameTeamIds).not.toContain(late);
    expect(d.pub.teams.find((t) => t.id === late)?.inGame).toBe(false);
  });

  it("host can remove a team only in the lobby", () => {
    const d = new Driver();
    const [a, b] = d.join("A", "B");
    d.send({ type: "removeTeam", teamId: b });
    expect(d.state.teams.map((t) => t.id)).toEqual([a]);
    d.join("C");
    d.send({ type: "start" });
    d.send({ type: "removeTeam", teamId: a });
    expect(d.state.teams.map((t) => t.id)).toContain(a);
  });

  it("lobby reset frees offline teams and keeps connected ones", () => {
    const d = new Driver();
    const [a, b] = d.join("A", "B");
    d.send({ type: "start" });
    d.team(a).total = 500;
    d.send({ type: "disconnected", teamId: b });
    d.send({ type: "resetLobby" });
    expect(d.state.phase).toBe("LOBBY");
    expect(d.state.teams.map((t) => t.id)).toEqual([a]);
    expect(d.team(a).total).toBe(0);
  });
});
