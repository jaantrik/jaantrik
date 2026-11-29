"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useBanner } from "../../client/flash.ts";
import { useRoom } from "../../client/useRoom.ts";
import { vibrate, vibrationFor } from "../../lib/effects.ts";
import type { Fx } from "../../protocol/types.ts";
import { isReconnecting, StatusScreen, Toasts } from "../game/Notices.tsx";
import { Controller } from "./Controller.tsx";
import { JoinScreen } from "./JoinScreen.tsx";

const RECLAIM_WAIT_MS = 60_000;

interface PlayRoomProps {
  code: string;
  onLeave: () => void;
}

export function PlayRoom({ code, onLeave }: PlayRoomProps) {
  const myTeamRef = useRef<string | null>(null);
  const onFx = useCallback((fx: Fx) => {
    const pattern = vibrationFor(fx, myTeamRef.current);
    if (pattern !== null) vibrate(pattern);
  }, []);

  const room = useRoom({ code, role: "player", onFx });
  myTeamRef.current = room.myTeamId;
  const [lastTeamName, setLastTeamName] = useState<string | null>(null);
  const [pendingReclaim, setPendingReclaim] = useState<string | null>(null);

  const me = room.state?.teams.find((t) => t.id === room.myTeamId) ?? null;
  useEffect(() => {
    if (me) setLastTeamName(me.name);
  }, [me]);

  // A reclaim ends when we get a team (approved) or a toast (denied); give up eventually.
  useEffect(() => {
    if (room.myTeamId) setPendingReclaim(null);
  }, [room.myTeamId]);
  useEffect(() => {
    if (room.toasts.length) setPendingReclaim(null);
  }, [room.toasts.length]);
  useEffect(() => {
    if (!pendingReclaim) return undefined;
    const id = setTimeout(() => setPendingReclaim(null), RECLAIM_WAIT_MS);
    return () => clearTimeout(id);
  }, [pendingReclaim]);

  const reconnecting = isReconnecting(room.status) && room.state !== null;

  switch (room.status) {
    case "ended":
      return (
        <StatusScreen title="This game has ended">
          <p>Thanks for playing! Ask the host for a new room code to play again.</p>
          <div className="status-actions">
            <button type="button" className="pop-btn pop-mint" onClick={onLeave}>
              Join another game
            </button>
          </div>
        </StatusScreen>
      );
    case "notFound":
      return (
        <StatusScreen title="No game with that code">
          <p>
            Room <b>{code}</b> doesn&apos;t exist, or it has already ended. Check the code on the
            big screen.
          </p>
          <div className="status-actions">
            <button type="button" className="pop-btn pop-mint" onClick={onLeave}>
              Try another code
            </button>
          </div>
        </StatusScreen>
      );
    case "replaced":
      return (
        <StatusScreen title="Another device took over">
          <p>
            {lastTeamName ? (
              <>
                <b>{lastTeamName}</b> is now being played from another phone or tab.
              </>
            ) : (
              "This game is now open on another phone or tab."
            )}{" "}
            This one has stopped so you don&apos;t press buttons that do nothing.
          </p>
          <div className="status-actions">
            <button type="button" className="pop-btn pop-mint" onClick={room.restart}>
              Use this phone again
            </button>
          </div>
        </StatusScreen>
      );
    default:
      break;
  }

  if (!room.state || !room.identified) {
    return (
      <>
        <StatusScreen title={room.status === "reconnecting" ? "Reconnecting…" : "Connecting…"}>
          <p>Finding room {code}…</p>
        </StatusScreen>
        <Toasts toasts={room.toasts} />
      </>
    );
  }

  return (
    <div className="play-root">
      {reconnecting && (
        <div className="conn-pill" role="status">
          Reconnecting…
        </div>
      )}
      {me ? (
        <PlayerView state={room.state} receivedAt={room.receivedAt} meId={me.id} send={room.send} />
      ) : (
        <JoinScreen
          state={room.state}
          code={code}
          send={room.send}
          pendingReclaim={pendingReclaim}
          onReclaim={(teamId) => {
            if (room.send({ type: "reclaim", teamId })) setPendingReclaim(teamId);
          }}
        />
      )}
      <Toasts toasts={room.toasts} />
    </div>
  );
}

function PlayerView({
  state,
  receivedAt,
  meId,
  send,
}: {
  state: NonNullable<ReturnType<typeof useRoom>["state"]>;
  receivedAt: number;
  meId: string;
  send: ReturnType<typeof useRoom>["send"];
}) {
  const banner = useBanner(state, receivedAt);
  const me = state.teams.find((t) => t.id === meId);
  if (!me) return null;
  return <Controller state={state} banner={banner} me={me} send={send} />;
}
