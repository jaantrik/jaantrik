"use client";

import type { ReactNode } from "react";
import { playCountdown } from "../../lib/sound.ts";
import type { Banner, PublicState } from "../../protocol/types.ts";
import { Board } from "../game/Board.tsx";
import { Countdown } from "../game/Countdown.tsx";
import { LetterStrip } from "../game/LetterStrip.tsx";
import { TeamCards } from "../game/TeamCards.tsx";
import { Wheel } from "../game/Wheel.tsx";

/** TV beeps at 3, 2, 1 for both countdowns. */
export const beep = (secs: number) => {
  if (secs > 0 && secs <= 3) playCountdown();
};

/** Text equivalent of the wheel for screen readers. */
export function wheelLabel(state: PublicState): string {
  const spin = state.wheel.spin;
  if (state.phase === "WHEEL_SPINNING") return "The wheel is spinning.";
  if (!spin) return "The wheel is ready.";
  const seg = state.wheel.segments[spin.index];
  return seg === undefined ? "The wheel has stopped." : `The wheel landed on ${String(seg)}.`;
}

export function roundLabel(state: PublicState): string {
  return state.isTieBreaker
    ? "⚡ SUDDEN DEATH TIE-BREAKER"
    : `Round ${state.round} of ${state.totalRounds}`;
}

interface ActiveGameProps {
  state: PublicState;
  banner: Banner;
  /** Short-lived sticker such as the BANKRUPT moment line. */
  moment: string | null;
  footer: ReactNode;
  overlay: ReactNode;
}

export function ActiveGame({ state, banner, moment, footer, overlay }: ActiveGameProps) {
  const { board } = state;
  // B5: the "pts / letter" badge only while a letter can actually be picked.
  const showValue = state.phase === "GUESS_CONSONANT" && !state.locked && state.spinValue !== null;

  return (
    <main className="tv-root tv-game">
      <TeamCards state={state} />

      <div className={`next-banner tone-${banner.tone}`} data-card>
        <div key={banner.text} className="banner-text" aria-live="polite">
          {banner.text}
        </div>
        <div className="banner-timers">
          {state.phase !== "ROUND_OVER" && (
            <Countdown timer={state.countdown} variant="tv" onSecond={beep} />
          )}
          <Countdown timer={state.turnClock} variant="tv" clock onSecond={beep} />
        </div>
      </div>

      <div className="tv-main">
        <div className="tv-left" data-card>
          <Wheel
            segments={state.wheel.segments}
            spin={state.wheel.spin}
            label={wheelLabel(state)}
          />
          {showValue && <div className="spin-value pop-card">{state.spinValue} pts / letter</div>}
          {moment && (
            <div className="moment-sticker" role="note">
              {moment}
            </div>
          )}
        </div>

        <div className="tv-right">
          <div className="board-head">
            <span className="category-badge pop-card" data-card>
              {board?.category ?? ""}
            </span>
            <span className={`round-badge${state.isTieBreaker ? " is-tb" : ""}`}>
              {roundLabel(state)}
            </span>
          </div>

          <div className="board-area" data-card>
            {board && <Board words={board.words} lastLetter={state.lastLetter} />}
          </div>

          <div className={`hint-strip${board?.hint ? " is-shown" : ""}`} data-card>
            {board?.hint ? (
              <>
                💡 <b>Hint:</b> {board.hint}
              </>
            ) : (
              <>💡 Hint available for {state.settings.hintCost} pts</>
            )}
          </div>

          <LetterStrip guessed={state.guessed} board={board} />
        </div>
      </div>

      {footer}
      {overlay}
    </main>
  );
}
