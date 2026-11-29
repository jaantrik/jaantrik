"use client";

import { QRCodeSVG } from "qrcode.react";
import { useState } from "react";
import type { ClientMessage } from "../../protocol/messages.ts";
import type { Banner, PublicState } from "../../protocol/types.ts";
import { Logo } from "../Logo.tsx";
import { HowToStrip } from "./HowToStrip.tsx";
import { WifiCard } from "./WifiCard.tsx";

interface LobbyProps {
  state: PublicState;
  banner: Banner;
  code: string;
  joinLink: string;
  tagline: string;
  send: (m: ClientMessage) => boolean;
  onOpenSettings: () => void;
}

export function Lobby({
  state,
  banner,
  code,
  joinLink,
  tagline,
  send,
  onOpenSettings,
}: LobbyProps) {
  const [wifiShown, setWifiShown] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const teams = state.teams;
  const displayLink = joinLink.replace(/^https?:\/\//, "");

  return (
    <main className="tv-root tv-lobby">
      <header className="lobby-head" data-card>
        <Logo tagline={tagline} size="md" />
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
      <p className={`lobby-banner tone-text-${banner.tone}`} aria-live="polite" data-card>
        {banner.text}
      </p>

      <div className={`qr-row${wifiShown ? " has-wifi" : ""}`}>
        <WifiCard onShownChange={setWifiShown} />
        <section className="qr-card join-card pop-card" aria-labelledby="join-title" data-card>
          {wifiShown && (
            <div className="qr-step" aria-hidden="true">
              2
            </div>
          )}
          <h2 id="join-title">
            {wifiShown && <span className="visually-hidden">Step 2: </span>}Join the game
          </h2>
          <div className="qr-box">
            <QRCodeSVG value={joinLink} size={240} level="M" title="QR code to join the game" />
          </div>
          <div className="room-code" aria-label={`Room code ${code.split("").join(" ")}`}>
            {code}
          </div>
          <div className="qr-url">{displayLink}</div>
        </section>
      </div>

      <HowToStrip settings={state.settings} />

      <section className="lobby-teams-wrap" aria-label="Teams">
        {teams.length === 0 ? (
          <p className="lobby-empty">Waiting for the first team to join…</p>
        ) : (
          <ul className="lobby-teams">
            {teams.map((t) => (
              <li
                key={t.id}
                className="lobby-team pop-card"
                style={{ "--team": t.color }}
                data-card
              >
                <div className="lobby-team-name">{t.name}</div>
                <div className="lobby-team-status">
                  {t.connected ? "✅ Ready" : "📵 Reconnecting"}
                </div>
                {confirmRemove === t.id ? (
                  <div className="lobby-team-confirm">
                    <button
                      type="button"
                      className="mini-btn mini-bad"
                      onClick={() => {
                        send({ type: "removeTeam", teamId: t.id });
                        setConfirmRemove(null);
                      }}
                    >
                      Remove
                    </button>
                    <button
                      type="button"
                      className="mini-btn"
                      onClick={() => setConfirmRemove(null)}
                    >
                      Keep
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="lobby-team-remove"
                    aria-label={`Remove ${t.name}`}
                    title={`Remove ${t.name}`}
                    onClick={() => setConfirmRemove(t.id)}
                  >
                    ×
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="lobby-start" data-card>
        <button
          type="button"
          className="pop-btn pop-mint start-btn"
          disabled={!teams.length}
          onClick={() => send({ type: "start" })}
        >
          ▶ Start Game
          {teams.length ? ` (${teams.length} team${teams.length > 1 ? "s" : ""})` : ""}
        </button>
      </div>
    </main>
  );
}
