"use client";

import { useEffect, useState } from "react";
import type { ClientMessage } from "../../protocol/messages.ts";
import type { PublicState } from "../../protocol/types.ts";

const DECISION_PHASES = ["TURN_IDLE", "GUESS_CONSONANT", "BUY_VOWEL", "SOLVING"];

interface HostControlsProps {
  state: PublicState;
  soundOn: boolean;
  onToggleSound: () => void;
  reconnecting: boolean;
  send: (m: ClientMessage) => boolean;
}

/** Bottom-right host buttons: dim until hovered or focused. */
export function HostControls({
  state,
  soundOn,
  onToggleSound,
  reconnecting,
  send,
}: HostControlsProps) {
  const [confirmLobby, setConfirmLobby] = useState(false);
  const canSkip = DECISION_PHASES.includes(state.phase) && !state.locked;
  const inLobby = state.phase === "LOBBY";

  useEffect(() => {
    if (!confirmLobby) return undefined;
    const id = setTimeout(() => setConfirmLobby(false), 6000);
    return () => clearTimeout(id);
  }, [confirmLobby]);

  return (
    <div className="host-controls" role="toolbar" aria-label="Host controls">
      {reconnecting && (
        <span className="host-chip host-warn" role="status">
          Reconnecting…
        </span>
      )}
      <button
        type="button"
        className={`host-btn sound-btn${soundOn ? " on" : ""}`}
        aria-pressed={soundOn}
        onClick={onToggleSound}
      >
        {soundOn ? "🔊 Sound ON" : "🔇 Sound OFF"}
      </button>
      {state.phase === "ROUND_OVER" && (
        <button type="button" className="host-btn" onClick={() => send({ type: "nextRound" })}>
          Next ▶
        </button>
      )}
      {canSkip && (
        <button
          type="button"
          className="host-btn"
          title="Skip the current team's turn"
          onClick={() => send({ type: "skipTurn" })}
        >
          Skip turn ⏭
        </button>
      )}
      {!inLobby &&
        (confirmLobby ? (
          <span className="host-confirm" role="group" aria-label="Reset to the lobby?">
            <span>Back to lobby? Scores are cleared.</span>
            <button
              type="button"
              className="host-btn host-warn"
              onClick={() => {
                setConfirmLobby(false);
                send({ type: "resetLobby" });
              }}
            >
              Yes, reset
            </button>
            <button type="button" className="host-btn" onClick={() => setConfirmLobby(false)}>
              No
            </button>
          </span>
        ) : (
          <button type="button" className="host-btn" onClick={() => setConfirmLobby(true)}>
            Lobby ↺
          </button>
        ))}
    </div>
  );
}
