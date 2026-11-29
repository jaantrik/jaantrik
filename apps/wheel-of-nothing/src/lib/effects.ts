// What each one-shot effect does on the host screen (sounds, confetti) and on a phone
// (vibration for the phone's own team), per plan 6.2.

import type { Fx } from "../protocol/types.ts";
import * as sfx from "./sound.ts";

export type VibrationPattern = number | number[];

const BAD: VibrationPattern = [80, 60, 160];
const GOOD: VibrationPattern = 60;
const TURN: VibrationPattern = [40, 40, 40];

/** Vibration for a phone, or null. Only effects about the phone's own team buzz. */
export function vibrationFor(fx: Fx, myTeamId: string | null): VibrationPattern | null {
  if (!myTeamId || !("teamId" in fx) || fx.teamId !== myTeamId) return null;
  switch (fx.type) {
    case "turn":
      return TURN;
    case "correct":
    case "freeSpin":
    case "solve":
      return GOOD;
    case "wrong":
    case "bankrupt":
    case "loseTurn":
    case "timeUp":
      return BAD;
    default:
      return null;
  }
}

export function vibrate(pattern: VibrationPattern): void {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    // Not supported (desktop, iOS Safari): fine.
  }
}

/** Delay before the victory moment, so the podium has started rising. */
export const GAME_OVER_DELAY_MS = 700;

/** Sounds and confetti for one effect on the host screen. */
export function playHostFx(fx: Fx, confetti: (big: boolean) => void): void {
  switch (fx.type) {
    case "newRound":
      sfx.playRoundStart();
      return;
    case "turn":
      sfx.playTurn();
      return;
    case "spin":
      sfx.playSpin();
      return;
    case "landed":
      sfx.playLanded();
      return;
    case "correct":
      // One chime per tile, in step with the staggered tile flips.
      for (let i = 0; i < fx.count; i++) sfx.playChime(i, 0.15 + i * 0.28);
      return;
    case "wrong":
      sfx.playWrong();
      return;
    case "bankrupt":
      sfx.playBankrupt();
      return;
    case "loseTurn":
    case "timeUp":
      sfx.playBuzz();
      return;
    case "freeSpin":
    case "shield":
      sfx.playFreeSpin();
      return;
    case "hint":
      sfx.playHint();
      return;
    case "solve":
      sfx.playFanfare();
      confetti(false);
      return;
    case "gameOver":
      setTimeout(() => {
        sfx.playVictory();
        confetti(true);
      }, GAME_OVER_DELAY_MS);
      return;
    case "pass":
    case "tieBreaker":
      return;
  }
}
