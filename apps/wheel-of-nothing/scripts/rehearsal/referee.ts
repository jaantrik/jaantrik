// Checks every public state of a room against the game's invariants (plan 12.3). It knows only
// what any screen knows, so it judges what players could actually see.

import type { PublicState, PublicTeam } from "../../src/protocol/types.ts";

const ENDED = new Set(["ROUND_OVER", "GAME_OVER"]);

export class Referee {
  readonly violations: string[] = [];
  /** Phrases of solved rounds, in order, across every game in the room. */
  readonly solved: string[] = [];
  private prev: PublicState | null = null;

  private readonly deckSize: number;

  constructor(deckSize: number) {
    this.deckSize = deckSize;
  }

  /** Feed states in the order the room sent them. Returns what this one violated. */
  check(s: PublicState): string[] {
    const found: string[] = [];
    const fail = (message: string) => found.push(`round ${s.round} ${s.phase}: ${message}`);
    this.checkState(s, fail);
    if (this.prev) this.checkChange(this.prev, s, fail);
    this.prev = s;
    this.violations.push(...found);
    return found;
  }

  /** What must hold in any single state. */
  private checkState(s: PublicState, fail: (message: string) => void): void {
    for (const t of s.teams) {
      if (t.roundBank < 0) fail(`${t.name} has a negative round bank (${t.roundBank})`);
      if (t.total < 0) fail(`${t.name} has a negative total (${t.total})`);
    }
    if (s.board && !ENDED.has(s.phase)) {
      for (const letter of s.board.words.flat()) {
        if (letter !== null && !s.guessed.includes(letter)) {
          fail(`unguessed letter "${letter}" is visible`);
        }
      }
      if (s.board.hint !== null && !s.board.hintRevealed) fail("hint is visible but not bought");
      if (s.roundResult) fail("the answer is in the state before the round ended");
    }
    if (s.locked && !s.countdown) fail("the turn is paused with no countdown");
    if (s.phase === "ROUND_OVER" && !s.countdown) fail("no countdown to the next round");
  }

  /** What must hold between one state and the next. */
  private checkChange(p: PublicState, s: PublicState, fail: (message: string) => void): void {
    const name = (id: string) => s.teams.find((t) => t.id === id)?.name ?? id;
    const before = (t: PublicTeam) => p.teams.find((x) => x.id === t.id);

    const newRound = s.round !== p.round && s.round > 0;
    if (newRound && s.round > 1 && !s.isTieBreaker && s.settings.trailingTeamStarts) {
      const starter = s.teams.find((t) => t.id === s.currentTeamId);
      const present = s.teams.filter((t) => s.activeTeamIds.includes(t.id) && t.connected);
      const lowest = Math.min(...present.map((t) => t.total));
      if (starter && starter.total > lowest) {
        fail(`${starter.name} (${starter.total}) opened the round, but the lowest has ${lowest}`);
      }
    }

    if (s.phase === "WHEEL_SPINNING" && p.phase === "TURN_IDLE" && p.spinsLeft === 0) {
      fail("a team spun after reaching the spin cap");
    }

    const sameRound = s.round === p.round && p.phase !== "ROUND_OVER" && p.phase !== "LOBBY";
    if (
      sameRound &&
      s.currentTeamId &&
      p.currentTeamId &&
      p.nextTeamId &&
      s.currentTeamId !== p.currentTeamId &&
      s.currentTeamId !== p.nextTeamId
    ) {
      fail(`turn went to ${name(s.currentTeamId)}, not to NEXT UP ${name(p.nextTeamId)}`);
    }

    // A one-round game played again goes straight from its results back to round 1.
    const replayed = p.phase === "GAME_OVER" && s.phase !== "GAME_OVER";
    const newGame = replayed || (newRound && s.round === 1);
    const solve = s.phase === "ROUND_OVER" && p.phase !== "ROUND_OVER" ? s.roundResult : null;
    if (!newGame && s.phase !== "LOBBY") {
      for (const t of s.teams) {
        const old = before(t);
        if (!old) continue;
        const expected = solve?.teamId === t.id ? old.total + solve.payout : old.total;
        if (t.total !== expected) {
          fail(`${t.name}'s total went ${old.total} → ${t.total}, expected ${expected}`);
        }
      }
    }

    if (solve) {
      if (solve.teamId !== p.currentTeamId) {
        fail(`${name(solve.teamId)} was paid for a solve outside their turn`);
      }
      const { minSolveBonus } = s.settings;
      if (solve.payout < minSolveBonus) {
        fail(`the solve paid ${solve.payout}, below the minimum ${minSolveBonus}`);
      }
      const bank = p.teams.find((t) => t.id === solve.teamId)?.roundBank;
      if (bank !== undefined && solve.payout !== Math.max(bank, minSolveBonus)) {
        fail(`the solve paid ${solve.payout} on a bank of ${bank}`);
      }
      if (s.teams.some((t) => t.roundBank !== 0)) fail("round banks were not reset by the solve");
      this.checkRepeat(solve.phrase, fail);
    }

    if (s.phase === "GAME_OVER" && p.phase !== "GAME_OVER") this.checkStandings(s, fail);
  }

  /** No repeats until the deck runs out, and never the same puzzle twice in a row. */
  private checkRepeat(phrase: string, fail: (message: string) => void): void {
    const inThisDeck = this.solved.slice(this.solved.length - (this.solved.length % this.deckSize));
    if (inThisDeck.includes(phrase) || this.solved.at(-1) === phrase) {
      fail(`puzzle "${phrase}" repeated before the deck ran out`);
    }
    this.solved.push(phrase);
  }

  private checkStandings(s: PublicState, fail: (message: string) => void): void {
    const standings = s.standings ?? [];
    if (standings.length !== s.gameTeamIds.length) {
      fail(`standings list ${standings.length} of ${s.gameTeamIds.length} teams`);
    }
    const totals = standings.map((x) => x.total);
    if (totals.some((total, i) => i > 0 && total > (totals[i - 1] ?? 0))) {
      fail("standings are not sorted by total");
    }
    // Only a sudden death that paid nothing may leave the winner level with another team.
    const unpaidSuddenDeath = s.isTieBreaker && s.roundResult?.payout === 0;
    if (totals.length > 1 && totals[0] === totals[1] && !unpaidSuddenDeath) {
      fail("the game ended with a tie for first place");
    }
  }
}
