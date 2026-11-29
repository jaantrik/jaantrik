// The only view of the game that leaves the server. Secrecy rules (plan 6.3):
// unrevealed letters are null, the hint is null until bought, tokens never appear.

import type { Banner, PublicState, Timer } from "../protocol/types.ts";
import { WHEEL_SEGMENTS } from "./constants.ts";
import {
  allRevealed,
  consonantsLeft,
  currentTeam,
  peekNextIndex,
  spinsLeft,
  vowelsLeft,
} from "./engine.ts";
import type { GameState } from "./types.ts";

const OFFLINE = " (📵 phone offline — wake it up!)";

/** Default guidance for the current phase (a flash overrides it while it lasts). */
export function defaultBanner(s: GameState): Banner {
  const t = currentTeam(s);
  const name = t?.name ?? "";
  const offline = t && !t.connected ? OFFLINE : "";
  switch (s.phase) {
    case "LOBBY":
      return { text: "Scan the code to join, then name your team!", tone: "info" };
    case "TURN_IDLE":
      if (allRevealed(s)) {
        return { text: `🎤 ${name}, every letter is showing — SOLVE IT!${offline}`, tone: "go" };
      }
      if (!consonantsLeft(s)) {
        return { text: `Only vowels left! ${name}: Buy a Vowel or Solve!${offline}`, tone: "warn" };
      }
      if (spinsLeft(s) === 0) {
        return {
          text: `🎯 ${name}, ${s.turnHits} in a row — no more spins! Solve, buy a vowel, or pass.${offline}`,
          tone: "warn",
        };
      }
      return { text: `🎤 ${name}, you're up! Spin, buy a vowel, or solve.${offline}`, tone: "go" };
    case "WHEEL_SPINNING":
      return { text: `🎡 ${name} spun the wheel… where will it land?`, tone: "info" };
    case "GUESS_CONSONANT":
      return {
        text: `${name} landed on ${s.spinValue}! Pick a consonant on your phone.`,
        tone: "go",
      };
    case "BUY_VOWEL":
      return { text: `${name} is choosing a vowel (-${s.settings.vowelCost})…`, tone: "info" };
    case "SOLVING":
      return { text: `🤫 ${name} is typing their answer…`, tone: "warn" };
    case "ROUND_OVER": {
      const r = s.roundResult;
      const solver = r && s.teams.find((x) => x.id === r.teamId);
      return solver
        ? { text: `🎉 ${solver.name} solved it! +${r.payout}`, tone: "win" }
        : { text: "Round over!", tone: "win" };
    }
    case "GAME_OVER": {
      const w = s.standings?.[0];
      return w
        ? { text: `🏆 ${w.name} win the game!`, tone: "win" }
        : { text: "Game over!", tone: "win" };
    }
    default:
      return { text: "", tone: "info" };
  }
}

export function toPublicState(s: GameState, now: number): PublicState {
  const revealAll = s.phase === "ROUND_OVER" || s.phase === "GAME_OVER";
  const cur = currentTeam(s);
  const playing = !!cur && !["LOBBY", "ROUND_OVER", "GAME_OVER"].includes(s.phase);
  const d = s.deadline;
  const left = (at: number) => Math.max(0, at - now);

  let countdown: Timer | null = null;
  let turnClock: Timer | null = null;
  if (d?.kind === "passTurn" || d?.kind === "nextRound") {
    countdown = { label: d.label, remainingMs: left(d.at), totalMs: d.totalMs };
  } else if (d?.kind === "turnClock") {
    turnClock = { label: "Time's up", remainingMs: left(d.at), totalMs: d.totalMs };
  }

  let nextTeamId: string | null = null;
  if (playing && s.activeTeamIds.length > 1) {
    const idx = d?.kind === "passTurn" ? d.nextIndex : peekNextIndex(s, now);
    nextTeamId = s.activeTeamIds[idx] ?? null;
  }

  const spin = s.lastSpin;
  const flash = s.flash && s.flash.until > now ? s.flash : null;

  return {
    phase: s.phase,
    round: s.round,
    totalRounds: s.settings.totalRounds,
    isTieBreaker: s.isTieBreaker,
    settings: {
      clock: s.settings.clock,
      maxConsonantsPerTurn: s.settings.maxConsonantsPerTurn,
      trailingTeamStarts: s.settings.trailingTeamStarts,
      totalRounds: s.settings.totalRounds,
      vowelCost: s.settings.vowelCost,
      hintCost: s.settings.hintCost,
      minSolveBonus: s.settings.minSolveBonus,
      turnTimeLimitMs: s.settings.turnTimeLimitMs,
      solveTimeLimitMs: s.settings.solveTimeLimitMs,
    },
    teams: s.teams.map((t) => ({
      id: t.id,
      name: t.name,
      color: t.color,
      connected: t.connected,
      roundBank: t.roundBank,
      total: t.total,
      shields: t.shields,
      inGame: s.gameTeamIds.includes(t.id),
      inPlay: s.activeTeamIds.includes(t.id),
    })),
    gameTeamIds: [...s.gameTeamIds],
    activeTeamIds: [...s.activeTeamIds],
    currentTeamId: cur && s.phase !== "LOBBY" && s.phase !== "GAME_OVER" ? cur.id : null,
    nextTeamId,
    locked: s.locked,
    countdown,
    turnClock,
    board: s.puzzle
      ? {
          category: s.puzzle.category,
          words: s.puzzle.phrase
            .split(" ")
            .map((w) => w.split("").map((ch) => (revealAll || s.guessed.includes(ch) ? ch : null))),
          hint: s.hintRevealed || revealAll ? s.puzzle.hint : null,
          hintRevealed: s.hintRevealed,
        }
      : null,
    guessed: [...s.guessed],
    lastLetter: s.lastLetter,
    consonantsLeft: s.puzzle ? consonantsLeft(s) : false,
    vowelsLeft: s.puzzle ? vowelsLeft(s) : false,
    allRevealed: s.puzzle ? allRevealed(s) : false,
    spinValue: s.spinValue,
    spinsLeft: spinsLeft(s),
    wheel: {
      segments: WHEEL_SEGMENTS,
      spin: spin
        ? {
            id: spin.id,
            index: spin.index,
            jitter: spin.jitter,
            turns: spin.turns,
            duration: spin.duration,
            remainingMs: Math.max(0, spin.startedAt + spin.duration - now),
          }
        : null,
    },
    banner: defaultBanner(s),
    flash: flash ? { text: flash.text, tone: flash.tone, remainingMs: flash.until - now } : null,
    roundResult: s.roundResult,
    standings: s.standings,
  };
}
