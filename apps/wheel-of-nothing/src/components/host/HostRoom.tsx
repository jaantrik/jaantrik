"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { joinUrl } from "../../client/config.ts";
import { useBanner } from "../../client/flash.ts";
import { useRoom } from "../../client/useRoom.ts";
import { MOMENT_LINES } from "../../content/taglines.ts";
import { confettiBurst } from "../../lib/confetti.ts";
import { playHostFx } from "../../lib/effects.ts";
import type { Fx, Phase, PublicState } from "../../protocol/types.ts";
import { isReconnecting, StatusScreen, Toasts } from "../game/Notices.tsx";
import { ActiveGame } from "./ActiveGame.tsx";
import { HostControls } from "./HostControls.tsx";
import { Lobby } from "./Lobby.tsx";
import { GameOver, ReclaimPrompts, RoundOverlay } from "./Overlays.tsx";
import { SettingsPanel } from "./SettingsPanel.tsx";
import { useHostSound } from "./useHostSound.ts";
import { useTagline } from "./useTagline.ts";

const MOMENT_MS = 3500;

interface HostRoomProps {
  code: string;
  onLeave: () => void;
}

export function HostRoom({ code, onLeave }: HostRoomProps) {
  const sound = useHostSound();
  const [moment, setMoment] = useState<string | null>(null);
  const momentTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const onFx = useCallback((fx: Fx) => {
    playHostFx(fx, (big) => void confettiBurst(big));
    if (fx.type === "bankrupt") {
      setMoment(MOMENT_LINES.bankrupt);
      if (momentTimer.current) clearTimeout(momentTimer.current);
      momentTimer.current = setTimeout(() => setMoment(null), MOMENT_MS);
    }
  }, []);
  useEffect(
    () => () => {
      if (momentTimer.current) clearTimeout(momentTimer.current);
    },
    [],
  );

  const room = useRoom({ code, role: "host", onFx });
  const phase: Phase | null = room.state?.phase ?? null;
  const tagline = useTagline(phase);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [link, setLink] = useState("");
  useEffect(() => setLink(joinUrl(window.location.origin, code)), [code]);

  const editable = phase === "LOBBY" || phase === "GAME_OVER";
  useEffect(() => {
    if (!editable) setSettingsOpen(false);
  }, [editable]);

  switch (room.status) {
    case "unauthorized":
      return (
        <StatusScreen title="This isn't your host screen">
          <p>
            Room <b>{code}</b> was created on another device. To play, join it from your phone; to
            host, create a new room.
          </p>
          <div className="status-actions">
            <a className="pop-btn pop-yellow" href={`../play/#${code}`}>
              Join as a player
            </a>
            <button type="button" className="pop-btn pop-mint" onClick={onLeave}>
              Create a new room
            </button>
          </div>
        </StatusScreen>
      );
    case "replaced":
      return (
        <StatusScreen title="Another device took over">
          <p>This room&apos;s host screen was opened somewhere else, so this one stopped.</p>
          <div className="status-actions">
            <button type="button" className="pop-btn pop-mint" onClick={room.restart}>
              Use this screen again
            </button>
          </div>
        </StatusScreen>
      );
    case "ended":
    case "notFound":
      return (
        <StatusScreen title="This game has ended">
          <p>Rooms close after a while without play. Thanks for playing!</p>
          <div className="status-actions">
            <button type="button" className="pop-btn pop-mint" onClick={onLeave}>
              Host a new game
            </button>
          </div>
        </StatusScreen>
      );
    default:
      break;
  }

  const state = room.state;
  if (!state) {
    return (
      <StatusScreen title="Connecting…">
        <p>Opening room {code}.</p>
      </StatusScreen>
    );
  }

  const controls = (
    <HostControls
      state={state}
      soundOn={sound.soundOn}
      onToggleSound={sound.toggle}
      reconnecting={isReconnecting(room.status)}
      send={room.send}
    />
  );
  const footer = (
    <footer className="tv-footer" data-card>
      <span className="tv-join">
        Join: <b>{link.replace(/^https?:\/\//, "").replace(/#.*$/, "")}</b> · code <b>{code}</b>
      </span>
      {controls}
    </footer>
  );

  return (
    <>
      {sound.needsGesture && (
        <div className="sound-prompt" role="note">
          🔇 Click anywhere (or press any key) to turn on sound
        </div>
      )}
      <HostScreen
        state={state}
        receivedAt={room.receivedAt}
        code={code}
        link={link}
        tagline={tagline}
        moment={moment}
        footer={footer}
        controls={controls}
        send={room.send}
        onOpenSettings={() => setSettingsOpen(true)}
      />
      {settingsOpen && (
        <SettingsPanel
          settings={state.settings}
          editable={editable}
          onChange={(settings) => room.send({ type: "updateSettings", settings })}
          onClose={() => setSettingsOpen(false)}
        />
      )}
      <ReclaimPrompts requests={room.reclaimRequests} send={room.send} />
      <Toasts toasts={room.toasts} />
    </>
  );
}

function HostScreen({
  state,
  receivedAt,
  code,
  link,
  tagline,
  moment,
  footer,
  controls,
  send,
  onOpenSettings,
}: {
  state: PublicState;
  receivedAt: number;
  code: string;
  link: string;
  tagline: string;
  moment: string | null;
  footer: ReactNode;
  controls: ReactNode;
  send: ReturnType<typeof useRoom>["send"];
  onOpenSettings: () => void;
}) {
  const banner = useBanner(state, receivedAt);
  if (state.phase === "LOBBY") {
    return (
      <>
        <Lobby
          state={state}
          banner={banner}
          code={code}
          joinLink={link}
          tagline={tagline}
          send={send}
          onOpenSettings={onOpenSettings}
        />
        <div className="lobby-controls">{controls}</div>
      </>
    );
  }
  if (state.phase === "GAME_OVER") {
    return <GameOver state={state} send={send} onOpenSettings={onOpenSettings} footer={footer} />;
  }
  return (
    <ActiveGame
      state={state}
      banner={banner}
      moment={moment}
      footer={footer}
      overlay={<RoundOverlay state={state} />}
    />
  );
}
