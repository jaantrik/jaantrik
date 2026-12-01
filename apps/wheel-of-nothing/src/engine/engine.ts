// Authoritative game rules as a pure state machine:
//   step(state, event, { now, rng, deck }) → { state, fx, reply, changed }
// No I/O, no timers, no Cloudflare imports. The one pending timer is `state.deadline`;
// the room turns it into an alarm and sends { type: "alarm" } when it fires.

import type { Fx, Tone } from "../protocol/types.ts";
import {
  CAP_FLASH_MS,
  CONSONANTS,
  FLASH_MS,
  MAX_GUESS,
  MAX_TEAM_NAME,
  MAX_TEAMS,
  ROUND_START_FLASH_MS,
  TEAM_COLORS,
  TIE_BREAKER_FLASH_MS,
  VOWELS,
  WHEEL_SEGMENTS,
} from "./constants.ts";
import { normalize } from "./normalize.ts";
import {
  applyHostSettings,
  CLOCK_PRESETS,
  DEFAULT_SETTINGS,
  type Settings,
  type TimerKey,
} from "./settings.ts";
import type { GameEvent, GameState, Reply, StepContext, StepResult, Team } from "./types.ts";

const DECISION_PHASES = ["TURN_IDLE", "GUESS_CONSONANT", "BUY_VOWEL", "SOLVING"] as const;
const MAX_SETTLE_STEPS = 1000;

export function createGame(
  options: { settings?: Partial<Settings>; speed?: number } = {},
): GameState {
  return {
    v: 1,
    // The chosen clock preset first, so explicit timer overrides (tests, rehearsals) still win.
    settings: {
      ...DEFAULT_SETTINGS,
      ...CLOCK_PRESETS[options.settings?.clock ?? DEFAULT_SETTINGS.clock],
      ...options.settings,
    },
    speed: options.speed && options.speed > 1 ? options.speed : 1,
    phase: "LOBBY",
    round: 0,
    isTieBreaker: false,
    teams: [],
    teamSeq: 0,
    gameTeamIds: [],
    activeTeamIds: [],
    turnIndex: 0,
    turnHits: 0,
    roundStarter: -1,
    puzzle: null,
    usedPuzzles: [],
    lastPuzzleIndex: null,
    guessed: [],
    lastLetter: null,
    hintRevealed: false,
    spinValue: null,
    spinCounter: 0,
    lastSpin: null,
    locked: false,
    flash: null,
    roundResult: null,
    standings: null,
    deadline: null,
    decisionAt: null,
    pausedClock: null,
  };
}

/** Apply one event. Never mutates `state`. Overdue timers fire first, in order. */
export function step(state: GameState, event: GameEvent, ctx: StepContext): StepResult {
  const g = new Game(structuredClone(state), ctx);
  // If a very long gap left timers still overdue, the action is ignored; the next
  // alarm (due immediately) continues catching up.
  const caughtUp = g.settle();
  if (caughtUp && event.type !== "alarm") {
    g.handle(event);
    g.syncClock();
  }
  const next = g.s;
  return {
    state: next,
    fx: g.fx,
    reply: g.reply,
    changed: JSON.stringify(next) !== JSON.stringify(state),
  };
}

// ───────────────────────── read-only helpers (also used for public state) ─────────────────────────

export function teamById(s: GameState, id: string | null | undefined): Team | undefined {
  return s.teams.find((t) => t.id === id);
}

export function currentTeam(s: GameState): Team | undefined {
  if (!s.activeTeamIds.length) return undefined;
  return teamById(s, s.activeTeamIds[s.turnIndex % s.activeTeamIds.length]);
}

export function timer(s: GameState, key: TimerKey): number {
  return Math.round(s.settings[key] / s.speed);
}

export function isLongGone(s: GameState, t: Team, now: number): boolean {
  return (
    !t.connected &&
    t.disconnectedAt !== null &&
    now - t.disconnectedAt > s.settings.autoSkipOfflineAfterMs
  );
}

/** Index of the team after the current one, skipping long-offline phones (current team last). */
export function peekNextIndex(s: GameState, now: number): number {
  const n = s.activeTeamIds.length;
  if (!n) return 0;
  for (let k = 1; k <= n; k++) {
    const idx = (s.turnIndex + k) % n;
    const t = teamById(s, s.activeTeamIds[idx]);
    if (k === n || (t && !isLongGone(s, t, now))) return idx;
  }
  return s.turnIndex;
}

function unrevealed(s: GameState, set: readonly string[]): string[] {
  if (!s.puzzle) return [];
  const out = new Set<string>();
  for (const ch of s.puzzle.phrase) if (set.includes(ch) && !s.guessed.includes(ch)) out.add(ch);
  return [...out];
}

export const consonantsLeft = (s: GameState): boolean => unrevealed(s, CONSONANTS).length > 0;
export const vowelsLeft = (s: GameState): boolean => unrevealed(s, VOWELS).length > 0;
export const allRevealed = (s: GameState): boolean => !consonantsLeft(s) && !vowelsLeft(s);

/** Spins left this turn; null = no cap. Only correct consonants count. */
export function spinsLeft(s: GameState): number | null {
  const cap = s.settings.maxConsonantsPerTurn;
  return cap > 0 ? Math.max(0, cap - s.turnHits) : null;
}

/** Label for what follows the current round. */
export function afterRoundLabel(s: GameState): string {
  if (s.isTieBreaker) return "Final results";
  if (s.round < s.settings.totalRounds) return `Round ${s.round + 1}`;
  const totals = s.gameTeamIds.map((id) => teamById(s, id)?.total ?? 0);
  const top = Math.max(...totals);
  return totals.filter((x) => x === top).length > 1 ? "Sudden-death tie-breaker" : "Final results";
}

export function validateTeamName(s: GameState, raw: string): { name: string } | { error: string } {
  // Whitespace (tabs, newlines) becomes single spaces; other control characters are dropped.
  const name = Array.from(raw.replace(/\s+/g, " "))
    .filter((ch) => {
      const code = ch.codePointAt(0) ?? 0;
      return code > 0x1f && code !== 0x7f;
    })
    .join("")
    .trim();
  if (!name) return { error: "Type a team name first." };
  if (name.length > MAX_TEAM_NAME)
    return { error: `Keep it under ${MAX_TEAM_NAME + 1} characters.` };
  if (s.teams.some((t) => t.name.toLowerCase() === name.toLowerCase())) {
    return { error: `"${name}" is taken. Pick another name.` };
  }
  if (s.teams.length >= MAX_TEAMS) return { error: `This room is full (${MAX_TEAMS} teams).` };
  return { name };
}

// ───────────────────────── the state machine ─────────────────────────

class Game {
  fx: Fx[] = [];
  reply: Reply | null = null;
  /** The time the current transition happens: ctx.now, or a deadline's time while settling. */
  private now: number;

  constructor(
    readonly s: GameState,
    private readonly ctx: StepContext,
  ) {
    this.now = ctx.now;
  }

  // ── timers ──

  /**
   * Fire every deadline that is due, each at its own time. Idempotent: nothing due → no-op.
   * Bounded per call; returns false if timers are still overdue afterwards.
   */
  settle(): boolean {
    for (let i = 0; i < MAX_SETTLE_STEPS; i++) {
      const d = this.s.deadline;
      if (!d || d.at > this.ctx.now) break;
      this.s.deadline = null;
      this.now = d.at;
      switch (d.kind) {
        case "resolveSpin":
          this.resolveSpin();
          break;
        case "passTurn":
          this.nextTurn(d.nextIndex);
          break;
        case "nextRound":
          this.advance();
          break;
        case "turnClock":
          this.clockExpired();
          break;
      }
      this.syncClock();
    }
    this.now = this.ctx.now;
    const pending = this.s.deadline;
    return !pending || pending.at > this.ctx.now;
  }

  private setDeadline(kind: "resolveSpin" | "turnClock", ms: number): void {
    this.s.deadline = { kind, at: this.now + ms, totalMs: ms };
  }

  /**
   * Stop the turn clock while no team in play is connected, so an abandoned game doesn't keep
   * passing turns (and writing to storage). The first one back gets the time that was left.
   * Other timers run on; whatever turn they lead to starts out paused.
   */
  syncClock(): void {
    const s = this.s;
    const present = s.activeTeamIds.some((id) => teamById(s, id)?.connected);
    const d = s.deadline;
    if (!present && d?.kind === "turnClock") {
      s.pausedClock = {
        remainingMs: d.at - this.now,
        totalMs: d.totalMs,
        decisionMs: s.decisionAt === null ? null : s.decisionAt - this.now,
      };
      s.deadline = null;
      s.decisionAt = null;
    } else if (present && s.pausedClock) {
      const { remainingMs, totalMs, decisionMs } = s.pausedClock;
      s.pausedClock = null;
      s.deadline = { kind: "turnClock", at: this.now + remainingMs, totalMs };
      s.decisionAt = decisionMs === null ? null : this.now + decisionMs;
    }
  }

  /** Fresh decision clock for the current team (none if the clock is off). */
  private armDecision(): void {
    this.s.pausedClock = null;
    const ms = timer(this.s, "turnTimeLimitMs");
    if (ms > 0) {
      this.setDeadline("turnClock", ms);
      this.s.decisionAt = this.now + ms;
    } else {
      this.s.deadline = null;
      this.s.decisionAt = null;
    }
  }

  private clockExpired(): void {
    const t = currentTeam(this.s);
    if (!t) return;
    this.s.spinValue = null;
    this.s.phase = "TURN_IDLE"; // close any open letter grid / answer box
    this.flash(`⏰ Time's up, ${t.name}! Turn passes.`, "bad");
    this.fx.push({ type: "timeUp", teamId: t.id });
    this.passAfter(timer(this.s, "missDelayMs"));
  }

  private flash(text: string, tone: Tone, ms = FLASH_MS): void {
    this.s.flash = { text, tone, until: this.now + ms };
  }

  // ── events ──

  handle(e: Exclude<GameEvent, { type: "alarm" }>): void {
    switch (e.type) {
      case "addTeam":
        return this.addTeam(e.name);
      case "leaveTeam":
        return this.leaveTeam(e.teamId);
      case "connected":
        return this.setConnected(e.teamId, true);
      case "disconnected":
        return this.setConnected(e.teamId, false);
      case "start":
        return this.start();
      case "playAgain":
        return this.playAgain();
      case "skipTurn":
        return this.skipTurn();
      case "nextRound":
        if (this.s.phase === "ROUND_OVER") {
          this.s.deadline = null;
          this.advance();
        }
        return;
      case "resetLobby":
        return this.resetLobby();
      case "removeTeam":
        if (this.s.phase === "LOBBY") this.dropTeam(e.teamId);
        return;
      case "updateSettings":
        return this.updateSettings(e.settings);
      case "spin":
        return this.spin(e.teamId);
      case "consonant":
        return this.guessConsonant(e.teamId, e.letter);
      case "buyVowelStart":
        return this.startBuyVowel(e.teamId);
      case "vowel":
        return this.buyVowel(e.teamId, e.letter);
      case "hint":
        return this.revealHint(e.teamId);
      case "solveStart":
        return this.startSolve(e.teamId);
      case "solve":
        return this.solve(e.teamId, e.guess);
      case "cancel":
        return this.cancel(e.teamId);
      case "pass":
        return this.pass(e.teamId);
    }
  }

  // ── teams and connections ──

  private addTeam(rawName: string): void {
    const v = validateTeamName(this.s, rawName);
    if ("error" in v) {
      this.reply = { type: "toast", text: v.error };
      return;
    }
    const used = new Set(this.s.teams.map((t) => t.color));
    const color = TEAM_COLORS.find((c) => !used.has(c)) ?? TEAM_COLORS[0] ?? "#ffffff";
    const team: Team = {
      id: `t${++this.s.teamSeq}`,
      name: v.name,
      color,
      connected: true,
      disconnectedAt: null,
      roundBank: 0,
      total: 0,
      shields: 0,
    };
    this.s.teams.push(team);
    this.reply = { type: "teamAdded", teamId: team.id };
  }

  /** A device lets go of its team. In a running game the team keeps its slot and score. */
  private leaveTeam(teamId: string): void {
    const t = teamById(this.s, teamId);
    if (!t) return;
    if (this.s.phase !== "LOBBY" && this.s.gameTeamIds.includes(t.id)) {
      t.connected = false;
      t.disconnectedAt = this.now;
    } else {
      this.dropTeam(t.id);
    }
  }

  private dropTeam(teamId: string): void {
    if (this.s.phase !== "LOBBY" && this.s.gameTeamIds.includes(teamId)) return;
    this.s.teams = this.s.teams.filter((t) => t.id !== teamId);
  }

  private setConnected(teamId: string, connected: boolean): void {
    const t = teamById(this.s, teamId);
    if (!t || t.connected === connected) return;
    t.connected = connected;
    t.disconnectedAt = connected ? null : this.now;
  }

  private updateSettings(update: Parameters<typeof applyHostSettings>[1]): void {
    if (this.s.phase !== "LOBBY" && this.s.phase !== "GAME_OVER") return;
    const next = applyHostSettings(this.s.settings, update);
    if (next) this.s.settings = next;
  }

  // ── host controls ──

  private start(): void {
    if (this.s.phase !== "LOBBY") return;
    if (!this.s.teams.length) {
      this.flash("Nobody has joined yet!", "warn");
      return;
    }
    this.beginNewGame();
  }

  private playAgain(): void {
    if (this.s.phase !== "GAME_OVER") return;
    if (!this.s.teams.length) return this.resetLobby();
    this.beginNewGame();
  }

  private beginNewGame(): void {
    for (const t of this.s.teams) {
      t.roundBank = 0;
      t.total = 0;
      t.shields = 0;
    }
    this.s.gameTeamIds = this.s.teams.map((t) => t.id);
    this.s.activeTeamIds = [...this.s.gameTeamIds];
    this.s.isTieBreaker = false;
    this.s.standings = null;
    this.s.roundStarter = -1;
    this.startRound(1);
  }

  private resetLobby(): void {
    // Offline teams are freed; connected devices keep their team.
    this.s.teams = this.s.teams.filter((t) => t.connected);
    for (const t of this.s.teams) {
      t.roundBank = 0;
      t.total = 0;
      t.shields = 0;
    }
    Object.assign(this.s, {
      phase: "LOBBY",
      round: 0,
      isTieBreaker: false,
      gameTeamIds: [],
      activeTeamIds: [],
      turnIndex: 0,
      turnHits: 0,
      roundStarter: -1,
      puzzle: null, // lastPuzzleIndex survives, so an exhausted deck can't repeat it (B12)
      guessed: [],
      lastLetter: null,
      hintRevealed: false,
      spinValue: null,
      lastSpin: null,
      locked: false,
      flash: null,
      roundResult: null,
      standings: null,
      deadline: null,
      decisionAt: null,
      pausedClock: null,
    } satisfies Partial<GameState>);
  }

  private skipTurn(): void {
    if (!(DECISION_PHASES as readonly string[]).includes(this.s.phase) || this.s.locked) return;
    const t = currentTeam(this.s);
    this.flash(`Host skipped ${t ? t.name : "this team"}.`, "warn");
    this.nextTurn(peekNextIndex(this.s, this.now));
  }

  // ── rounds ──

  private drawPuzzle(): GameState["puzzle"] {
    const deck = this.ctx.deck;
    if (!deck.length) throw new Error("Puzzle deck is empty");
    const all = deck.map((_, i) => i);
    let pool = all.filter((i) => !this.s.usedPuzzles.includes(i));
    if (!pool.length) {
      // Deck exhausted: start over, but never repeat the puzzle just played.
      this.s.usedPuzzles = [];
      pool = all.filter((i) => i !== this.s.lastPuzzleIndex);
      if (!pool.length) pool = all;
    }
    const index = pool[Math.floor(this.ctx.rng() * pool.length)] ?? pool[0] ?? 0;
    const p = deck[index];
    if (!p) throw new Error("Puzzle index out of range");
    this.s.usedPuzzles.push(index);
    this.s.lastPuzzleIndex = index;
    return { index, category: p.category, phrase: normalize(p.phrase), hint: p.hint };
  }

  /**
   * Who opens round n. Round 1 and tie-breakers go in seat order; later rounds go to the
   * lowest total (catch-up), ties for last rotating from the previous starter.
   * Long-offline phones are passed over (B10).
   */
  private pickStarter(n: number): { index: number; trailing: boolean } {
    const s = this.s;
    const ids = s.activeTeamIds;
    const len = ids.length;
    const present = (i: number) => {
      const t = teamById(s, ids[i]);
      return !!t && !isLongGone(s, t, this.now);
    };
    if (s.isTieBreaker || n === 1) {
      const first = ids.findIndex((_, i) => present(i));
      return { index: Math.max(0, first), trailing: false };
    }
    const order = Array.from({ length: len }, (_, k) => (s.roundStarter + 1 + k + len) % len);
    if (!s.settings.trailingTeamStarts) {
      return { index: order.find(present) ?? order[0] ?? 0, trailing: false };
    }
    const here = order.filter(present);
    const pool = here.length ? here : order;
    const totals = pool.map((i) => teamById(s, ids[i])?.total ?? 0);
    const low = Math.min(...totals);
    const index = pool[totals.indexOf(low)] ?? 0;
    // Only call it a catch-up start if the eligible teams' scores actually differ.
    const trailing = pool.some((i) => teamById(s, ids[i])?.total !== low);
    return { index, trailing };
  }

  private startRound(n: number): void {
    const s = this.s;
    s.round = n;
    s.puzzle = this.drawPuzzle();
    s.guessed = [];
    s.lastLetter = null;
    s.hintRevealed = false;
    s.spinValue = null;
    s.locked = false;
    s.roundResult = null;
    s.flash = null;
    s.turnHits = 0;
    for (const t of s.teams) t.roundBank = 0;
    const { index, trailing } = this.pickStarter(n);
    s.turnIndex = index;
    s.roundStarter = index;
    s.phase = "TURN_IDLE";
    this.armDecision();
    if (!s.isTieBreaker) {
      const last = n === s.settings.totalRounds ? " (final round!)" : "";
      const who = currentTeam(s)?.name ?? "";
      const how = trailing ? "lowest score goes first" : "you go first";
      this.flash(`🎤 Round ${n}${last} — ${who}, ${how}!`, "info", ROUND_START_FLASH_MS);
    }
    this.fx.push({ type: "newRound", round: n, tieBreaker: s.isTieBreaker });
  }

  private advance(): void {
    const s = this.s;
    if (s.isTieBreaker) return this.finishGame();
    if (s.round < s.settings.totalRounds) return this.startRound(s.round + 1);
    const contenders = s.gameTeamIds.map((id) => teamById(s, id)).filter((t) => t !== undefined);
    const top = Math.max(...contenders.map((t) => t.total));
    const tied = contenders.filter((t) => t.total === top);
    if (tied.length > 1) {
      s.isTieBreaker = true;
      s.activeTeamIds = tied.map((t) => t.id);
      this.fx.push({ type: "tieBreaker", teamIds: [...s.activeTeamIds] });
      this.startRound(s.round + 1);
      this.flash(
        `⚡ It's a tie! Sudden death: ${tied.map((t) => t.name).join(" vs ")}. First to solve wins!`,
        "warn",
        TIE_BREAKER_FLASH_MS,
      );
      return;
    }
    this.finishGame();
  }

  private finishGame(): void {
    const s = this.s;
    s.deadline = null;
    s.decisionAt = null;
    s.pausedClock = null;
    s.locked = false;
    s.flash = null;
    const winner = s.isTieBreaker ? s.roundResult?.teamId : undefined;
    const rank = (id: string) => (id === winner ? 0 : 1);
    s.standings = s.gameTeamIds
      .map((id) => teamById(s, id))
      .filter((t) => t !== undefined)
      // Sudden death: first to solve wins, even if the payout left totals level (bonus 0).
      // Other ties keep seat order (B8, unchanged).
      .toSorted((a, b) => b.total - a.total || rank(a.id) - rank(b.id))
      .map((t, i) => ({ id: t.id, name: t.name, color: t.color, total: t.total, place: i + 1 }));
    s.phase = "GAME_OVER";
    this.fx.push({
      type: "gameOver",
      winnerId: s.standings[0]?.id ?? null,
      teams: s.gameTeamIds.length,
      rounds: s.round,
    });
  }

  // ── turns ──

  private nextTurn(nextIndex: number): void {
    const s = this.s;
    s.locked = false;
    s.spinValue = null;
    s.turnIndex = nextIndex;
    s.turnHits = 0;
    s.phase = "TURN_IDLE";
    this.armDecision();
    const t = currentTeam(s);
    if (t) this.fx.push({ type: "turn", teamId: t.id });
  }

  /** Pause, announcing who's next, then pass the turn. The next team is decided now (B4). */
  private passAfter(ms: number): void {
    const s = this.s;
    const nextIndex = peekNextIndex(s, this.now);
    const next = teamById(s, s.activeTeamIds[nextIndex]);
    const cur = currentTeam(s);
    const label =
      next && cur && next.id === cur.id ? `${next.name} go again` : `Next up: ${next?.name ?? ""}`;
    s.locked = true;
    s.decisionAt = null;
    s.deadline = { kind: "passTurn", at: this.now + ms, totalMs: ms, nextIndex, label };
    // A message about this turn must not bleed into the next one (B6).
    if (s.flash && s.flash.until > s.deadline.at) s.flash.until = s.deadline.at;
  }

  /** Free Spin shield: true if it absorbed the penalty. */
  private useShield(t: Team, what: string): boolean {
    if (t.shields <= 0) return false;
    t.shields--;
    this.flash(`🛡️ Free Spin used! ${t.name} keeps their turn after ${what}.`, "go");
    this.fx.push({ type: "shield", teamId: t.id });
    return true;
  }

  // ── player actions ──

  /** The acting team if it may act now; otherwise null (the action is silently ignored). */
  private actor(teamId: string, ...phases: GameState["phase"][]): Team | null {
    if (this.s.locked || !phases.includes(this.s.phase)) return null;
    const cur = currentTeam(this.s);
    if (!cur || cur.id !== teamId || !cur.connected) return null;
    return cur;
  }

  private spin(teamId: string): void {
    const s = this.s;
    const t = this.actor(teamId, "TURN_IDLE");
    if (!t || !consonantsLeft(s) || spinsLeft(s) === 0) return;
    const index = Math.floor(this.ctx.rng() * WHEEL_SEGMENTS.length) % WHEEL_SEGMENTS.length;
    const duration = timer(s, "spinDurationMs");
    s.lastSpin = {
      id: ++s.spinCounter,
      index,
      jitter: this.ctx.rng() * 0.7 - 0.35,
      turns: 4 + Math.floor(this.ctx.rng() * 3),
      duration,
      startedAt: this.now,
    };
    s.flash = null;
    s.phase = "WHEEL_SPINNING";
    s.decisionAt = null;
    this.setDeadline("resolveSpin", duration + timer(s, "spinSettleMs"));
    this.fx.push({ type: "spin", teamId: t.id });
  }

  /** Applies to the team that spun, even if its phone dropped mid-spin. */
  private resolveSpin(): void {
    const s = this.s;
    const t = currentTeam(s);
    const seg = s.lastSpin ? WHEEL_SEGMENTS[s.lastSpin.index] : undefined;
    if (!t || seg === undefined) return;
    if (typeof seg === "number") {
      s.spinValue = seg;
      s.phase = "GUESS_CONSONANT";
      this.armDecision();
      this.fx.push({ type: "landed", value: seg });
      return;
    }
    if (seg === "FREE SPIN") {
      t.shields++;
      this.flash(`🛡️ FREE SPIN! ${t.name} earns a shield — spin again!`, "go");
      s.phase = "TURN_IDLE";
      this.armDecision();
      this.fx.push({ type: "freeSpin", teamId: t.id });
      return;
    }
    if (this.useShield(t, seg)) {
      s.phase = "TURN_IDLE";
      this.armDecision();
      return;
    }
    if (seg === "BANKRUPT") {
      t.roundBank = 0;
      this.flash(`💸 BANKRUPT! ${t.name} loses their round bank.`, "bad");
      this.fx.push({ type: "bankrupt", teamId: t.id });
    } else {
      this.flash(`⛔ LOSE A TURN! Sorry, ${t.name}.`, "bad");
      this.fx.push({ type: "loseTurn", teamId: t.id });
    }
    this.passAfter(timer(s, "penaltyDelayMs"));
  }

  private guessConsonant(teamId: string, raw: string): void {
    const s = this.s;
    const t = this.actor(teamId, "GUESS_CONSONANT");
    const letter = raw.toUpperCase();
    if (!t || !CONSONANTS.includes(letter) || s.guessed.includes(letter) || !s.puzzle) return;
    s.guessed.push(letter);
    s.lastLetter = letter;
    const count = s.puzzle.phrase.split(letter).length - 1;
    const value = s.spinValue ?? 0;
    s.spinValue = null;
    if (count > 0) {
      const earned = value * count;
      t.roundBank += earned;
      s.turnHits++;
      const capped = spinsLeft(s) === 0 && consonantsLeft(s);
      if (capped) {
        this.flash(
          `✅ ${count} × ${letter}! +${earned}. 🎯 That's ${s.turnHits} in a row, ${t.name} — solve, buy a vowel, or pass.`,
          "go",
          CAP_FLASH_MS,
        );
      } else {
        this.flash(`✅ ${count} × ${letter}! +${earned} for ${t.name}.`, "go");
      }
      this.fx.push({ type: "correct", letter, count, teamId: t.id });
      s.phase = "TURN_IDLE";
      this.armDecision();
      return;
    }
    this.fx.push({ type: "wrong", letter, teamId: t.id });
    if (this.useShield(t, `missing ${letter}`)) {
      s.phase = "TURN_IDLE";
      this.armDecision();
      return;
    }
    this.flash(`❌ No ${letter}! Turn passes.`, "bad");
    this.passAfter(timer(s, "missDelayMs"));
  }

  private startBuyVowel(teamId: string): void {
    const s = this.s;
    const t = this.actor(teamId, "TURN_IDLE");
    if (!t || t.roundBank < s.settings.vowelCost || !vowelsLeft(s)) return;
    s.flash = null;
    s.phase = "BUY_VOWEL"; // the TURN_IDLE clock keeps running (B3)
  }

  private buyVowel(teamId: string, raw: string): void {
    const s = this.s;
    const t = this.actor(teamId, "BUY_VOWEL");
    const letter = raw.toUpperCase();
    if (!t || !VOWELS.includes(letter) || s.guessed.includes(letter) || !s.puzzle) return;
    if (t.roundBank < s.settings.vowelCost) return;
    t.roundBank -= s.settings.vowelCost;
    s.guessed.push(letter);
    s.lastLetter = letter;
    const count = s.puzzle.phrase.split(letter).length - 1;
    if (count > 0) {
      this.flash(`✅ ${count} × ${letter}! ${t.name} keeps the turn.`, "go");
      this.fx.push({ type: "correct", letter, count, teamId: t.id });
      s.phase = "TURN_IDLE";
      this.armDecision();
      return;
    }
    this.fx.push({ type: "wrong", letter, teamId: t.id });
    if (this.useShield(t, `missing ${letter}`)) {
      s.phase = "TURN_IDLE";
      this.armDecision();
      return;
    }
    this.flash(`❌ No ${letter}! Turn passes.`, "bad");
    this.passAfter(timer(s, "missDelayMs"));
  }

  private revealHint(teamId: string): void {
    const s = this.s;
    const t = this.actor(teamId, "TURN_IDLE");
    if (!t || s.hintRevealed || t.roundBank < s.settings.hintCost) return;
    t.roundBank -= s.settings.hintCost;
    s.hintRevealed = true; // buying the hint does not reset the clock
    this.flash(`💡 ${t.name} bought the hint (-${s.settings.hintCost}).`, "info");
    this.fx.push({ type: "hint", teamId: t.id });
  }

  private startSolve(teamId: string): void {
    const s = this.s;
    const t = this.actor(teamId, "TURN_IDLE");
    if (!t) return;
    s.flash = null;
    s.phase = "SOLVING";
    // Typing gets its own, longer clock, but never less than what's left of the decision.
    const ms = timer(s, "solveTimeLimitMs");
    if (ms > 0) {
      const at = Math.max(this.now + ms, s.decisionAt ?? 0);
      s.deadline = { kind: "turnClock", at, totalMs: at - this.now };
    }
  }

  /** Back to TURN_IDLE without a fresh clock: only what was left of the decision (B3). */
  private cancel(teamId: string): void {
    const s = this.s;
    const t = this.actor(teamId, "BUY_VOWEL", "SOLVING");
    if (!t) return;
    s.phase = "TURN_IDLE";
    if (s.decisionAt === null) {
      s.deadline = null;
    } else if (s.decisionAt <= this.now) {
      this.clockExpired();
    } else {
      const total = timer(s, "turnTimeLimitMs");
      s.deadline = { kind: "turnClock", at: s.decisionAt, totalMs: total };
    }
  }

  private solve(teamId: string, guess: string): void {
    const s = this.s;
    const t = this.actor(teamId, "SOLVING");
    if (!t || !s.puzzle) return;
    const attempt = normalize(guess.slice(0, MAX_GUESS));
    if (!attempt) return;
    if (attempt === s.puzzle.phrase) return this.roundSolved(t);
    this.fx.push({ type: "wrong", teamId: t.id, solve: true });
    this.flash(`❌ "${attempt}" is not it! Turn passes.`, "bad");
    this.passAfter(timer(s, "penaltyDelayMs"));
  }

  private pass(teamId: string): void {
    const t = this.actor(teamId, "TURN_IDLE");
    if (!t) return;
    this.flash(`👋 ${t.name} passed.`, "info");
    this.fx.push({ type: "pass", teamId: t.id });
    this.passAfter(timer(this.s, "missDelayMs"));
  }

  private roundSolved(t: Team): void {
    const s = this.s;
    const min = s.settings.minSolveBonus;
    const boosted = t.roundBank < min;
    const payout = Math.max(t.roundBank, min);
    t.total += payout;
    for (const other of s.teams) other.roundBank = 0;
    s.roundResult = {
      teamId: t.id,
      payout,
      boosted,
      phrase: s.puzzle?.phrase ?? "",
      tieBreaker: s.isTieBreaker,
    };
    s.flash = null;
    s.locked = false;
    s.decisionAt = null;
    s.phase = "ROUND_OVER";
    const ms = timer(s, "roundOverAutoAdvanceMs");
    s.deadline = { kind: "nextRound", at: this.now + ms, totalMs: ms, label: afterRoundLabel(s) };
    this.fx.push({ type: "solve", teamId: t.id, payout });
  }
}
