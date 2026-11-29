"use client";

import type { ReactNode } from "react";
import type { ReclaimRequest } from "../../client/useRoom.ts";
import { MOMENT_LINES } from "../../content/taglines.ts";
import type { ClientMessage } from "../../protocol/messages.ts";
import type { PublicState } from "../../protocol/types.ts";
import { Countdown } from "../game/Countdown.tsx";
import { Podium } from "../game/Podium.tsx";
import { beep } from "./ActiveGame.tsx";

export function RoundOverlay({ state }: { state: PublicState }) {
  const r = state.roundResult;
  if (state.phase !== "ROUND_OVER" || !r) return null;
  const team = state.teams.find((t) => t.id === r.teamId);
  return (
    <div className="round-overlay">
      <section
        className="round-card pop-card"
        style={{ "--team": team?.color ?? "#ffffff" }}
        aria-live="polite"
        aria-label="Round result"
      >
        <div className="round-card-kicker">
          {r.tieBreaker ? "Tie-breaker won!" : "Puzzle solved!"}
        </div>
        <div className="round-card-team">{team?.name ?? "Someone"}</div>
        <div className="round-card-phrase">{r.phrase}</div>
        <div className="round-card-payout">
          +{r.payout.toLocaleString()} pts banked
          {r.boosted && (
            <div className="round-card-note">
              Minimum solve bonus applied ({state.settings.minSolveBonus})
            </div>
          )}
        </div>
        <Countdown timer={state.countdown} variant="big" onSecond={beep} />
      </section>
    </div>
  );
}

interface GameOverProps {
  state: PublicState;
  send: (m: ClientMessage) => boolean;
  onOpenSettings: () => void;
  footer: ReactNode;
}

export function GameOver({ state, send, onOpenSettings, footer }: GameOverProps) {
  return (
    <main className="tv-root tv-over">
      <header className="over-head" data-card>
        <h1 className="over-title">🏆 Final Results</h1>
        <p className="over-tagline">{MOMENT_LINES.podium}</p>
        <button
          type="button"
          className="gear-btn"
          onClick={onOpenSettings}
          aria-label="Game settings"
          title="Game settings"
        >
          ⚙️
        </button>
      </header>
      <Podium standings={state.standings ?? []} />
      <div className="over-actions" data-card>
        <button
          type="button"
          className="pop-btn pop-mint"
          onClick={() => send({ type: "playAgain" })}
        >
          🔁 Play Again (New Puzzles, Same Teams)
        </button>
        <button
          type="button"
          className="pop-btn pop-lavender"
          onClick={() => send({ type: "resetLobby" })}
        >
          ↺ Reset to Lobby
        </button>
      </div>
      {footer}
    </main>
  );
}

/** A device asks to take over a team (lost phone, new browser): the host decides. */
export function ReclaimPrompts({
  requests,
  send,
}: {
  requests: ReclaimRequest[];
  send: (m: ClientMessage) => boolean;
}) {
  if (!requests.length) return null;
  return (
    <div className="reclaim-stack" role="alertdialog" aria-label="Team takeover requests">
      {requests.map((r) => (
        <div key={r.requestId} className="reclaim-card pop-card">
          <p>
            📱 A new phone wants to take over <b>{r.teamName}</b>. Is that them?
          </p>
          <div className="reclaim-actions">
            <button
              type="button"
              className="mini-btn mini-go"
              onClick={() =>
                send({ type: "resolveReclaim", requestId: r.requestId, approve: true })
              }
            >
              Allow
            </button>
            <button
              type="button"
              className="mini-btn mini-bad"
              onClick={() =>
                send({ type: "resolveReclaim", requestId: r.requestId, approve: false })
              }
            >
              Deny
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
