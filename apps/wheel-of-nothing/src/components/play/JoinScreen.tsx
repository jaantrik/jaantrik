"use client";

import { useId, useState, type FormEvent } from "react";
import { MAX_TEAM_NAME, MAX_TEAMS } from "../../engine/constants.ts";
import type { ClientMessage } from "../../protocol/messages.ts";
import type { PublicState } from "../../protocol/types.ts";
import { Logo } from "../Logo.tsx";

interface JoinScreenProps {
  state: PublicState;
  code: string;
  send: (m: ClientMessage) => boolean;
  pendingReclaim: string | null;
  onReclaim: (teamId: string) => void;
}

/** No team on this phone yet: name a new team, or ask the host to hand back an old one. */
export function JoinScreen({ state, code, send, pendingReclaim, onReclaim }: JoinScreenProps) {
  const [name, setName] = useState("");
  const [confirming, setConfirming] = useState<string | null>(null);
  const id = useId();
  const full = state.teams.length >= MAX_TEAMS;
  const trimmed = name.trim();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (trimmed) send({ type: "join", teamName: trimmed });
  };

  return (
    <main className="play-pad">
      <Logo size="sm" as="div" />
      <p className="room-line">
        Room <b>{code}</b>
      </p>
      {state.phase !== "LOBBY" && (
        <div className="info-card pop-card" role="note">
          A game is in progress. New teams join the next game.
        </div>
      )}

      <form className="join-form pop-card" onSubmit={submit}>
        <h1>
          <label htmlFor={id}>Name your team</label>
        </h1>
        <input
          id={id}
          className="name-input"
          value={name}
          maxLength={MAX_TEAM_NAME}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. The Vowel Movement"
          autoComplete="off"
          enterKeyHint="go"
          disabled={full}
        />
        <button type="submit" className="act-btn pop-mint" disabled={!trimmed || full}>
          {full ? `Room is full (${MAX_TEAMS} teams)` : "Join the game →"}
        </button>
      </form>

      {state.teams.length > 0 && (
        <section className="existing-teams" aria-labelledby={`${id}-teams`}>
          <h2 id={`${id}-teams`}>Lost your phone or changed browser?</h2>
          <p className="existing-help">
            Take your team back. The host approves it on the big screen.
          </p>
          <ul>
            {state.teams.map((t) => (
              <li key={t.id} className="claim-row pop-card" style={{ "--team": t.color }}>
                <span className="claim-name">
                  {t.name}
                  {!t.connected && <span className="claim-offline"> · 📵 offline</span>}
                </span>
                {pendingReclaim === t.id ? (
                  <span className="claim-wait" role="status">
                    Asking the host…
                  </span>
                ) : confirming === t.id ? (
                  <span className="claim-confirm">
                    <span className="claim-q">Your team?</span>
                    <button
                      type="button"
                      className="mini-btn mini-go"
                      onClick={() => {
                        setConfirming(null);
                        onReclaim(t.id);
                      }}
                    >
                      Yes, it&apos;s us
                    </button>
                    <button type="button" className="mini-btn" onClick={() => setConfirming(null)}>
                      No
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    className="mini-btn"
                    disabled={pendingReclaim !== null}
                    aria-label={`Reclaim ${t.name}`}
                    onClick={() => setConfirming(t.id)}
                  >
                    Reclaim
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
