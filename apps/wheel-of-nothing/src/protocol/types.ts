// Types shared by the Worker and the browser. Nothing here may carry a secret:
// no phrase, no hint before it is bought, no tokens, no Wi-Fi details.

export const PHASES = [
  "LOBBY",
  "TURN_IDLE",
  "WHEEL_SPINNING",
  "GUESS_CONSONANT",
  "BUY_VOWEL",
  "SOLVING",
  "ROUND_OVER",
  "GAME_OVER",
] as const;
export type Phase = (typeof PHASES)[number];

export type Tone = "info" | "go" | "warn" | "bad" | "win";
export type SpecialSegment = "BANKRUPT" | "LOSE A TURN" | "FREE SPIN";
export type Segment = number | SpecialSegment;

export type ClockPreset = "off" | "relaxed" | "normal";

/** What the host may change in the lobby (owner decision D3). */
export interface HostSettings {
  clock: ClockPreset;
  /** Correct consonants per turn before spinning is blocked; 0 = unlimited. */
  maxConsonantsPerTurn: number;
  trailingTeamStarts: boolean;
  totalRounds: number;
  vowelCost: number;
  hintCost: number;
  minSolveBonus: number;
}

export interface Banner {
  text: string;
  tone: Tone;
}

export interface Timer {
  label: string;
  remainingMs: number;
  totalMs: number;
}

export interface PublicTeam {
  id: string;
  name: string;
  color: string;
  connected: boolean;
  roundBank: number;
  total: number;
  shields: number;
  inGame: boolean;
  inPlay: boolean;
}

export interface PublicSpin {
  id: number;
  index: number;
  /** Where inside the slice the pointer stops, in slice widths: [-0.35, 0.35). */
  jitter: number;
  turns: number;
  duration: number;
  /** Animation time left, so a screen that reconnects mid-spin catches up. */
  remainingMs: number;
}

export interface PublicBoard {
  category: string;
  /** Letters per word; null = not revealed yet. */
  words: (string | null)[][];
  hint: string | null;
  hintRevealed: boolean;
}

export interface RoundResult {
  teamId: string;
  payout: number;
  boosted: boolean;
  phrase: string;
  tieBreaker: boolean;
}

export interface Standing {
  id: string;
  name: string;
  color: string;
  total: number;
  place: number;
}

export interface PublicState {
  phase: Phase;
  round: number;
  totalRounds: number;
  isTieBreaker: boolean;
  settings: HostSettings & {
    turnTimeLimitMs: number;
    solveTimeLimitMs: number;
  };
  teams: PublicTeam[];
  gameTeamIds: string[];
  activeTeamIds: string[];
  currentTeamId: string | null;
  nextTeamId: string | null;
  locked: boolean;
  countdown: Timer | null;
  turnClock: Timer | null;
  board: PublicBoard | null;
  guessed: string[];
  lastLetter: string | null;
  consonantsLeft: boolean;
  vowelsLeft: boolean;
  allRevealed: boolean;
  spinValue: number | null;
  /** null = no cap. */
  spinsLeft: number | null;
  wheel: { segments: readonly Segment[]; spin: PublicSpin | null };
  /** Default guidance for the current phase. */
  banner: Banner;
  /** Temporary message that overrides the banner until remainingMs runs out. */
  flash: (Banner & { remainingMs: number }) | null;
  roundResult: RoundResult | null;
  standings: Standing[] | null;
}

/** One-shot effects for sounds, confetti and vibration. */
export type Fx =
  | { type: "newRound"; round: number; tieBreaker: boolean }
  | { type: "turn"; teamId: string }
  | { type: "spin"; teamId: string }
  | { type: "landed"; value: number }
  | { type: "correct"; letter: string; count: number; teamId: string }
  | { type: "wrong"; teamId: string; letter?: string; solve?: true }
  | { type: "bankrupt"; teamId: string }
  | { type: "loseTurn"; teamId: string }
  | { type: "timeUp"; teamId: string }
  | { type: "freeSpin"; teamId: string }
  | { type: "shield"; teamId: string }
  | { type: "hint"; teamId: string }
  | { type: "solve"; teamId: string; payout: number }
  | { type: "pass"; teamId: string }
  | { type: "tieBreaker"; teamIds: string[] }
  /** Carries the game's size: the same event can go on to reset the lobby or start again. */
  | { type: "gameOver"; winnerId: string | null; teams: number; rounds: number };
