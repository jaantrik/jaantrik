import type { Fx, HostSettings, Phase, RoundResult, Standing, Tone } from "../protocol/types.ts";
import type { Settings } from "./settings.ts";

export interface Puzzle {
  category: string;
  phrase: string;
  hint: string;
}

export interface Team {
  id: string;
  name: string;
  color: string;
  connected: boolean;
  disconnectedAt: number | null;
  roundBank: number;
  total: number;
  shields: number;
}

export interface Spin {
  id: number;
  index: number;
  jitter: number;
  turns: number;
  duration: number;
  startedAt: number;
}

/** The one pending game timer. The room turns it into a Durable Object alarm. */
export type Deadline =
  | { kind: "resolveSpin"; at: number; totalMs: number }
  | { kind: "passTurn"; at: number; totalMs: number; nextIndex: number; label: string }
  | { kind: "nextRound"; at: number; totalMs: number; label: string }
  | { kind: "turnClock"; at: number; totalMs: number };

export interface Flash {
  text: string;
  tone: Tone;
  until: number;
}

/** Complete game state. Plain JSON: safe to persist and reload. Holds secrets: never send it. */
export interface GameState {
  v: 1;
  settings: Settings;
  /** Test and rehearsal only: divides every game timer. Never settable by a client. */
  speed: number;
  phase: Phase;
  round: number;
  isTieBreaker: boolean;
  teams: Team[];
  teamSeq: number;
  gameTeamIds: string[];
  activeTeamIds: string[];
  turnIndex: number;
  turnHits: number;
  roundStarter: number;
  puzzle: (Puzzle & { index: number }) | null;
  usedPuzzles: number[];
  lastPuzzleIndex: number | null;
  guessed: string[];
  lastLetter: string | null;
  hintRevealed: boolean;
  spinValue: number | null;
  spinCounter: number;
  lastSpin: Spin | null;
  locked: boolean;
  flash: Flash | null;
  roundResult: RoundResult | null;
  standings: Standing[] | null;
  deadline: Deadline | null;
  /**
   * When the current TURN_IDLE decision runs out. Kept while buying a vowel or typing an
   * answer, so backing out with Cancel can't restart the clock (source bug B3).
   */
  decisionAt: number | null;
  /**
   * A turn clock stopped because no team in play was connected, with the time it had left.
   * It resumes when one returns. Absent in rooms stored before this field existed.
   */
  pausedClock?: PausedClock | null;
}

export interface PausedClock {
  remainingMs: number;
  totalMs: number;
  /** What was left of the TURN_IDLE decision (see decisionAt). */
  decisionMs: number | null;
}

type TeamEvent<T extends string, P = object> = { type: T; teamId: string } & P;

export type GameEvent =
  // lobby and connections (sent by the room on behalf of a device)
  | { type: "addTeam"; name: string }
  | TeamEvent<"leaveTeam">
  | TeamEvent<"connected">
  | TeamEvent<"disconnected">
  // host
  | { type: "start" }
  | { type: "playAgain" }
  | { type: "skipTurn" }
  | { type: "nextRound" }
  | { type: "resetLobby" }
  | { type: "removeTeam"; teamId: string }
  | { type: "updateSettings"; settings: Partial<HostSettings> }
  // player
  | TeamEvent<"spin">
  | TeamEvent<"consonant", { letter: string }>
  | TeamEvent<"buyVowelStart">
  | TeamEvent<"vowel", { letter: string }>
  | TeamEvent<"hint">
  | TeamEvent<"solveStart">
  | TeamEvent<"solve", { guess: string }>
  | TeamEvent<"cancel">
  | TeamEvent<"pass">
  // time passing (Durable Object alarm)
  | { type: "alarm" };

export interface StepContext {
  now: number;
  /** Uniform in [0, 1). Cryptographically secure in the Worker; seeded in tests. */
  rng: () => number;
  deck: readonly Puzzle[];
}

/** Answer to the device that sent the event. */
export type Reply = { type: "teamAdded"; teamId: string } | { type: "toast"; text: string };

export interface StepResult {
  state: GameState;
  fx: Fx[];
  reply: Reply | null;
  /** False when nothing changed, so the room can skip the storage write. */
  changed: boolean;
}
