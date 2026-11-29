/**
 * Dress rehearsal: bot teams play full games against a running local Worker while a referee
 * checks every state the room sends (plan 12.3). Exits 1 on any violation or stall.
 *
 *   pnpm dev:worker                 in one terminal (needs .dev.vars, see .dev.vars.example)
 *   pnpm rehearsal                  in another: creates a room and hosts it itself
 *   pnpm rehearsal --code ABC234    join a room opened on a real host screen, to watch it:
 *                                   you press Start and Play Again, at real speed
 *
 *   --games N    games to play back to back (default 1)
 *   --teams N    bot teams, 1-8 (default 5); with --code, the other seats are left for phones
 *   --speed N    divide every game timer by N, up to 90 (default 20; not with --code)
 *   --url URL    where the Worker runs (default http://localhost:8787)
 *
 * It plays with the public sample deck, so the Worker must be using it too (no PUZZLES_FILE).
 */
import { parseArgs } from "node:util";
import { WebSocket } from "ws";
import { GAME_PATH } from "../src/app/site.ts";
import { parseServerMessage } from "../src/client/server-message.ts";
import { sampleDeck } from "../src/content/puzzles.ts";
import { CLOCK_PRESETS, DEFAULT_SETTINGS } from "../src/engine/settings.ts";
import {
  API_PATH,
  HEARTBEAT_PING,
  PING_INTERVAL_MS,
  ROOM_CODE_PATTERN,
  type ClientMessage,
  type CreateRoomResponse,
  type ServerMessage,
} from "../src/protocol/messages.ts";
import type { PublicState } from "../src/protocol/types.ts";
import { Bot, WRONG_GUESS } from "./rehearsal/bot.ts";
import { Referee } from "./rehearsal/referee.ts";

/** Cloudflare's always-pass Turnstile test token, accepted with the test secret. */
const TEST_TURNSTILE_TOKEN = "XXXX.DUMMY.TOKEN.XXXX";
/** The room allows each socket 5 messages a second; bots stay under it. */
const MIN_SEND_GAP_MS = 220;
/** Above this, the turn clock would run out before a bot could get an answer through. */
const MAX_REHEARSAL_SPEED = Math.floor(
  CLOCK_PRESETS.relaxed.turnTimeLimitMs / (2 * MIN_SEND_GAP_MS),
);
/** Slack on top of the longest expected quiet spell before a game counts as stuck. */
const STALL_SLACK_MS = 10_000;

const EFFECTS = [
  "newRound",
  "turn",
  "spin",
  "landed",
  "correct",
  "wrong",
  "bankrupt",
  "loseTurn",
  "freeSpin",
  "shield",
  "hint",
  "pass",
  "timeUp",
  "solve",
  "tieBreaker",
  "gameOver",
] as const;

function usage(message: string): never {
  console.error(`rehearsal: ${message}`);
  process.exit(2);
}

function integer(name: string, text: string, min: number, max: number): number {
  const n = Number(text);
  if (!Number.isInteger(n) || n < min || n > max) {
    usage(`--${name} must be a whole number from ${min} to ${max}.`);
  }
  return n;
}

const { values } = parseArgs({
  options: {
    games: { type: "string", default: "1" },
    teams: { type: "string", default: "5" },
    speed: { type: "string" },
    code: { type: "string" },
    url: { type: "string", default: "http://localhost:8787" },
  },
});
const games = integer("games", values.games, 1, 1000);
const teamCount = integer("teams", values.teams, 1, 8);
const joinCode = values.code?.toUpperCase();
if (joinCode && !ROOM_CODE_PATTERN.test(joinCode)) usage("--code is not a room code.");
if (joinCode && values.speed) usage("--speed is set when a room is created, so not with --code.");
const speed = joinCode ? 1 : integer("speed", values.speed ?? "20", 1, MAX_REHEARSAL_SPEED);
const origin = new URL(values.url).origin;
const api = `${origin}${GAME_PATH}${API_PATH}`;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const startedAt = Date.now();
const stamp = () => `${((Date.now() - startedAt) / 1000).toFixed(1).padStart(6)}s`;
const problems: string[] = [];

function problem(text: string): void {
  problems.push(`[${stamp()}] ${text}`);
  console.log(`   FAIL ${text}`);
}

let finished = false;

interface Device {
  send(message: ClientMessage): void;
}

/** Open one socket, say hello and hand every message to `onMessage`. */
function connect(
  code: string,
  hello: ClientMessage,
  onMessage: (message: ServerMessage) => void,
  label: string,
): Promise<Device> {
  const url = `${api.replace(/^http/, "ws")}/rooms/${code}/ws`;
  const ws = new WebSocket(url, { origin });
  let lastSent = 0;
  let queue = Promise.resolve();
  const send = (message: ClientMessage) => {
    queue = queue.then(async () => {
      await sleep(Math.max(0, lastSent + MIN_SEND_GAP_MS - Date.now()));
      lastSent = Date.now();
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
    });
  };
  const heartbeat = setInterval(() => {
    if (ws.readyState === WebSocket.OPEN) ws.send(HEARTBEAT_PING);
  }, PING_INTERVAL_MS);
  return new Promise((resolve, reject) => {
    ws.on("open", () => {
      send(hello);
      resolve({ send });
    });
    ws.addEventListener("message", ({ data }) => {
      // "pong" is not a message, so it parses to null.
      const message = typeof data === "string" ? parseServerMessage(data) : null;
      if (message) onMessage(message);
    });
    ws.on("error", (cause) => reject(new Error(`${label}: ${cause.message}`)));
    ws.on("close", (closeCode, reason) => {
      clearInterval(heartbeat);
      if (finished) return;
      problem(`${label} was disconnected (${closeCode} ${String(reason)})`);
      report();
    });
  });
}

function isRoom(body: unknown): body is CreateRoomResponse {
  return (
    typeof body === "object" &&
    body !== null &&
    "code" in body &&
    typeof body.code === "string" &&
    "hostToken" in body &&
    typeof body.hostToken === "string"
  );
}

async function createRoom(): Promise<{ code: string; hostToken: string }> {
  const res = await fetch(`${api}/rooms`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify({
      turnstileToken: TEST_TURNSTILE_TOKEN,
      ...(speed === 1 ? {} : { speed }),
    }),
  }).catch(() => usage(START_HINT));
  const body: unknown = await res.json();
  if (!isRoom(body)) {
    usage(
      `no room (${res.status}): ${JSON.stringify(body)} Check .dev.vars against .dev.vars.example.`,
    );
  }
  return body;
}

// ───────────────────────── the game ─────────────────────────

const referee = new Referee(sampleDeck().length);
const effects = new Map<string, number>();
const bots = new Map<string, { bot: Bot; device: Device }>();
let latest: PublicState | null = null;
let gamesDone = 0;
let wrongSolves = 0;
let lastChange = Date.now();
let lastKey = "";
let host: Device | null = null;
let joined = false;

/** What a decision depends on: the same key means this turn was already answered. */
function decisionKey(s: PublicState): string {
  return [
    s.round,
    s.phase,
    s.currentTeamId,
    s.guessed.join(""),
    s.wheel.spin?.id,
    s.board?.hintRevealed,
  ].join("|");
}

function think(): number {
  return (900 + Math.random() * 900) / speed;
}

function maybeAct(s: PublicState): void {
  const waiting = !["TURN_IDLE", "GUESS_CONSONANT", "BUY_VOWEL", "SOLVING"].includes(s.phase);
  if (s.locked || waiting) {
    lastKey = "";
    return;
  }
  const player = bots.get(s.currentTeamId ?? "");
  const key = decisionKey(s);
  if (!player || key === lastKey) return;
  lastKey = key;
  setTimeout(() => {
    // The room may have moved on while the bot was thinking.
    if (!latest || latest.locked || decisionKey(latest) !== key) return;
    const message = player.bot.decide(latest);
    if (!message) return;
    if (message.type === "solve" && message.guess === WRONG_GUESS) wrongSolves++;
    player.device.send(message);
  }, think());
}

function onState(s: PublicState): void {
  const prev = latest;
  latest = s;
  lastChange = Date.now();
  if (!joined) return;
  for (const text of referee.check(s)) problem(text);
  if (s.phase === "ROUND_OVER" && prev?.phase !== "ROUND_OVER") {
    console.log(`[${stamp()}] round ${s.round}: ${s.banner.text}`);
  }
  if (s.phase === "GAME_OVER" && prev && prev.phase !== "GAME_OVER") return onGameOver(s);
  maybeAct(s);
}

function onGameOver(s: PublicState): void {
  gamesDone++;
  console.log(`\nGame ${gamesDone} of ${games} finished:`);
  for (const x of s.standings ?? []) console.log(`   ${x.place}. ${x.name.padEnd(24)} ${x.total}`);
  console.log("");
  // Give the last effects a moment to arrive.
  if (gamesDone >= games) setTimeout(report, 500);
  else if (host) host.send({ type: "playAgain" });
  else console.log("Press Play Again on the host screen.");
}

function report(): never {
  finished = true;
  console.log("──────────── rehearsal report ────────────");
  console.log(
    `games: ${gamesDone}/${games}   puzzles solved: ${referee.solved.length}   time: ${stamp().trim()}`,
  );
  console.log("effects exercised:");
  for (const type of EFFECTS) {
    const n = effects.get(type);
    console.log(n ? `   yes ${type} x${n}` : `   no  ${type}`);
  }
  console.log(`   ${wrongSolves ? "yes" : "no "} wrong solve attempts x${wrongSolves}`);
  if (problems.length) {
    console.log(`\n${problems.length} problem(s):`);
    for (const p of problems) console.log(`   ${p}`);
    process.exit(1);
  }
  if (gamesDone < games) {
    console.log("\nStopped before all games finished.");
    process.exit(1);
  }
  console.log("\nNo rule violations, leaks, missing countdowns or stalls.");
  process.exit(0);
}

const START_HINT = `can't reach ${origin}. Start the Worker first: pnpm dev:worker`;

/** Stop with a useful message if the room to join isn't there. */
async function checkRoom(code: string): Promise<void> {
  // A plain GET of the socket URL: 426 means the room exists, 404 that it doesn't.
  const res = await fetch(`${api}/rooms/${code}/ws`, { headers: { Origin: origin } }).catch(() =>
    usage(START_HINT),
  );
  if (res.status === 404) usage(`no room ${code}. Use the code shown on your host screen.`);
  if (res.status !== 426) usage(`can't join room ${code} (${res.status} ${await res.text()})`);
}

async function main(): Promise<void> {
  if (joinCode) await checkRoom(joinCode);
  const room = joinCode ? { code: joinCode, hostToken: null } : await createRoom();
  const { code } = room;
  console.log(
    `Rehearsal in room ${code} at ${origin} (speed x${speed}, ${teamCount} bot teams, ${games} game(s))`,
  );

  // The referee watches from the host seat, or as a phone without a team beside a real host.
  await connect(
    code,
    room.hostToken
      ? { type: "hello", v: 1, role: "host", token: room.hostToken }
      : { type: "hello", v: 1, role: "player" },
    (message) => {
      if (message.type === "state") onState(message.state);
      if (message.type === "fx") {
        effects.set(message.fx.type, (effects.get(message.fx.type) ?? 0) + 1);
      }
      if (message.type === "error") problem(`referee: ${message.message}`);
    },
    "referee",
  ).then((device) => {
    if (room.hostToken) host = device;
  });

  for (let i = 1; i <= teamCount; i++) {
    const name = `Bot ${i}`;
    await new Promise<void>((resolve, reject) => {
      let device: Device | null = null;
      connect(
        code,
        { type: "hello", v: 1, role: "player" },
        (message) => {
          if (message.type === "welcome") device?.send({ type: "join", teamName: name });
          if (message.type === "you" && message.teamId && device) {
            bots.set(message.teamId, { bot: new Bot(), device });
            resolve();
          }
          if (message.type === "toast") problem(`${name}: ${message.text}`);
          if (message.type === "error") problem(`${name}: ${message.message}`);
          if (message.type === "toast" || message.type === "error") resolve();
        },
        name,
      ).then((d) => {
        device = d;
      }, reject);
    });
  }
  if (bots.size !== teamCount) report();

  joined = true;
  lastChange = Date.now();
  // The longest quiet spell a bot's turn can cause: a spin, a round break or an idle turn.
  const { roundOverAutoAdvanceMs, spinDurationMs } = DEFAULT_SETTINGS;
  setInterval(() => {
    const s = latest;
    if (!s || s.phase === "LOBBY" || s.phase === "GAME_OVER") return;
    // A person may take their time when there is no turn clock.
    if (s.currentTeamId && !bots.has(s.currentTeamId)) return;
    const quiet = Math.max(roundOverAutoAdvanceMs + spinDurationMs, s.settings.turnTimeLimitMs);
    const limit = quiet / speed + STALL_SLACK_MS;
    if (Date.now() - lastChange > limit) {
      problem(`stalled in ${s.phase} (round ${s.round}) for ${Math.round(limit / 1000)}s`);
      report();
    }
  }, 500);

  if (host) host.send({ type: "start" });
  else console.log("Press Start on the host screen when everyone has joined.\n");
}

process.on("SIGINT", () => report());

main().catch((cause: unknown) => {
  usage(cause instanceof Error ? cause.message : String(cause));
});
