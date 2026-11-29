import { SocketRateLimiter } from "@jaantrik/room-kit";
import { runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { ServerMessage } from "../../src/protocol/messages.ts";
import type { PublicState } from "../../src/protocol/types.ts";
import { Bot } from "../../scripts/rehearsal/bot.ts";
import { Client, createRoom, roomStub, sleep } from "./helpers.ts";

const TEAMS = ["Owls", "Bats", "Foxes", "Otters", "Hares"];
/** Plan 7.3: rows written for a 5-round, 5-team game, alarms included. */
const WRITE_BUDGET = 600;

interface PlayedGame {
  host: Client;
  phones: Client[];
  hostToken: string;
  tokens: Map<Client, string>;
  rowsWritten: number;
  writeCounts: { sqlRows: number; alarmChanges: number };
}

/** Five bots play a full game with the default (Relaxed) clock, timers sped up 50×. */
async function playGame(): Promise<PlayedGame> {
  const { code, hostToken } = await createRoom({ speed: 50 });
  const host = await Client.host(code, hostToken);
  const phones: Client[] = [];
  const tokens = new Map<Client, string>();
  const byTeam = new Map<string, Client>();
  for (const name of TEAMS) {
    const phone = await Client.player(code);
    const { teamId, token } = await phone.join(name);
    phones.push(phone);
    tokens.set(phone, token);
    byTeam.set(teamId, phone);
  }
  host.send({ type: "start" });
  const bots = new Map(phones.map((phone) => [phone, new Bot()]));

  // At 50x speed bots can outrun the room's per-socket message limit, so they stay under it.
  const pace = new SocketRateLimiter<Client>({ capacity: 10, perSecond: 4 });
  const deadline = Date.now() + 90_000;
  while (host.state?.phase !== "GAME_OVER") {
    if (Date.now() > deadline) throw new Error(`game stalled in ${host.state?.phase}`);
    const waiting = byTeam.get(host.state?.currentTeamId ?? "");
    if (waiting && !pace.take(waiting, Date.now())) {
      await sleep(50);
      continue;
    }
    const s: PublicState | null = host.state;
    const phone = s?.currentTeamId ? byTeam.get(s.currentTeamId) : undefined;
    const mark = host.mark();
    const message = s && phone ? bots.get(phone)?.decide(s) : null;
    if (message) phone?.send(message);
    // Wait for the room to move on (an action, a timer or the clock), then look again.
    await host.next("state", () => true, mark, 5000);
  }
  const { rowsWritten, writeCounts } = await runInDurableObject(roomStub(code), (room) => ({
    rowsWritten: room.rowsWritten,
    writeCounts: room.writeCounts,
  }));
  return { host, phones, hostToken, tokens, rowsWritten, writeCounts };
}

type Answers = Map<number, { phrase: string; hint: string }>;

/** Where a client is in the game when a frame reaches it. */
interface Progress {
  round: number;
  ended: boolean;
  hintBought: boolean;
}

/** Only the answers of rounds that have ended may appear; the current hint also once bought. */
function expectNoLeak(frame: string, answers: Answers, { round, ended, hintBought }: Progress) {
  for (const [n, secret] of answers) {
    if (n < round || (n === round && ended)) continue;
    expect(frame, `round ${n} phrase leaked`).not.toContain(secret.phrase);
    if (n === round && hintBought) continue;
    expect(frame, `round ${n} hint leaked`).not.toContain(secret.hint);
  }
}

function isStateMessage(value: unknown): value is Extract<ServerMessage, { type: "state" }> {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    value.type === "state" &&
    "state" in value
  );
}

/** Until a round ends, the board shows only letters that have been guessed. */
function expectMasked({ board, guessed }: Pick<PublicState, "board" | "guessed">) {
  for (const tile of board?.words.flat() ?? []) {
    if (tile !== null && /[A-Z]/.test(tile)) {
      expect(guessed, "unguessed letter shown").toContain(tile);
    }
  }
}

/**
 * Plan 6.3: no client sees a phrase before its round ends, a hint before it is bought, or any
 * token except its own team token in its own `you` message.
 */
function checkSecrets({ host, phones, hostToken, tokens }: PlayedGame): void {
  const clients = [host, ...phones];
  // What each round's answer and hint were, from the host's view once the round ended.
  const answers: Answers = new Map();
  for (const m of host.messages) {
    if (m.type === "state" && m.state.roundResult && m.state.board?.hint) {
      answers.set(m.state.round, { phrase: m.state.roundResult.phrase, hint: m.state.board.hint });
    }
  }
  expect(answers.size).toBeGreaterThanOrEqual(5);

  for (const client of clients) {
    let round = 0;
    let ended = false;
    let hintBought = false;
    for (const frame of client.frames) {
      expect(frame).not.toContain(hostToken);
      for (const [owner, token] of tokens) {
        if (!frame.includes(token)) continue;
        expect(owner).toBe(client);
        expect(JSON.parse(frame)).toMatchObject({ type: "you", token });
      }
      if (frame === "pong") continue;
      const data: unknown = JSON.parse(frame);
      if (
        typeof data === "object" &&
        data !== null &&
        "type" in data &&
        data.type === "state" &&
        "state" in data
      ) {
        const state = data.state;
        if (
          typeof state === "object" &&
          state !== null &&
          "round" in state &&
          typeof state.round === "number"
        ) {
          if (state.round !== round) {
            round = state.round;
            ended = false;
            hintBought = false;
          }
          if ("phase" in state && (state.phase === "ROUND_OVER" || state.phase === "GAME_OVER"))
            ended = true;
          if (
            "board" in state &&
            typeof state.board === "object" &&
            state.board !== null &&
            "hintRevealed" in state.board &&
            state.board.hintRevealed === true
          )
            hintBought = true;
        }
      }
      expectNoLeak(frame, answers, { round, ended, hintBought });
      if (isStateMessage(data) && !ended) expectMasked(data.state);
    }
  }
}

describe("the secrecy check", () => {
  const answers: Answers = new Map([
    [1, { phrase: "FIRST PHRASE", hint: "first hint" }],
    [2, { phrase: "SECOND PHRASE", hint: "second hint" }],
  ]);
  const betweenRounds = { round: 1, ended: true, hintBought: true };

  it("allows the answer of a round that has ended", () => {
    expect(() => expectNoLeak("FIRST PHRASE, first hint", answers, betweenRounds)).not.toThrow();
  });

  it("rejects an unguessed letter on the board", () => {
    const board = { category: "Phrase", words: [["A", null]], hint: null, hintRevealed: false };
    expect(() => expectMasked({ board, guessed: ["A"] })).not.toThrow();
    expect(() => expectMasked({ board, guessed: [] })).toThrow("unguessed letter shown");
  });

  it("rejects a later round's answer or hint sent between rounds", () => {
    expect(() => expectNoLeak("SECOND PHRASE", answers, betweenRounds)).toThrow(
      "round 2 phrase leaked",
    );
    expect(() => expectNoLeak("second hint", answers, betweenRounds)).toThrow(
      "round 2 hint leaked",
    );
  });
});

describe("a scripted 5-team, 5-round game", () => {
  it(
    "stays within the storage write budget and leaks no secrets",
    { timeout: 120_000 },
    async () => {
      const game = await playGame();
      const final = game.host.state;
      expect(final?.standings).toHaveLength(5);
      expect(final?.round).toBeGreaterThanOrEqual(5);
      const { sqlRows, alarmChanges } = game.writeCounts;
      console.log(
        `rows written for a ${final?.round}-round, 5-team game: ${game.rowsWritten}` +
          ` (${sqlRows} SQL rows, ${alarmChanges} alarm changes)`,
      );
      expect(game.rowsWritten).toBeLessThanOrEqual(WRITE_BUDGET);
      checkSecrets(game);
    },
  );
});
