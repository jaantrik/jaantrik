"use client";

// React binding for a room connection: live public state, connection status, this
// device's team, toasts, host reclaim prompts and one-shot effects.

import { useCallback, useEffect, useRef, useState } from "react";
import { PROTOCOL_VERSION, type ClientMessage, type ServerMessage } from "../protocol/messages.ts";
import type { Fx, PublicState } from "../protocol/types.ts";
import { roomHttpUrl, roomSocketUrl } from "./config.ts";
import { RoomConnection, type ConnectionStatus, type ProbeResult } from "./connection.ts";
import { loadHostToken, loadTeamClaim, saveTeamClaim } from "./storage.ts";

export type RoomRole = "host" | "player";

export interface Toast {
  id: number;
  text: string;
}

export interface ReclaimRequest {
  requestId: string;
  teamId: string;
  teamName: string;
}

export const TOAST_MS = 3500;

export interface UseRoomOptions {
  code: string;
  role: RoomRole;
  /** Called for every effect (sounds, confetti, vibration). */
  onFx?: (fx: Fx) => void;
}

export interface Room {
  state: PublicState | null;
  /** Local time the current state arrived; flashes count down from here. */
  receivedAt: number;
  status: ConnectionStatus;
  /** Player: the team this device controls. */
  myTeamId: string | null;
  /** Player: true once the server has said which team (if any) this device controls. */
  identified: boolean;
  toasts: Toast[];
  reclaimRequests: ReclaimRequest[];
  send: (message: ClientMessage) => boolean;
  addToast: (text: string) => void;
  /** Subscribe to effects; returns an unsubscribe function. */
  subscribeFx: (fn: (fx: Fx) => void) => () => void;
  /** Reconnect after a terminal status (e.g. "Use this device again"). */
  restart: () => void;
}

type HelloMessage = Extract<ClientMessage, { type: "hello" }>;

function makeHello(code: string, role: RoomRole): HelloMessage | null {
  if (role === "host") {
    const token = loadHostToken(code);
    return token ? { type: "hello", v: PROTOCOL_VERSION, role: "host", token } : null;
  }
  const claim = loadTeamClaim(code);
  return claim
    ? { type: "hello", v: PROTOCOL_VERSION, role: "player", token: claim.token }
    : { type: "hello", v: PROTOCOL_VERSION, role: "player" };
}

export function useRoom({ code, role, onFx }: UseRoomOptions): Room {
  const [state, setState] = useState<PublicState | null>(null);
  const [receivedAt, setReceivedAt] = useState(0);
  const [status, setStatus] = useState<ConnectionStatus>("connecting");
  const [myTeamId, setMyTeamId] = useState<string | null>(null);
  const [identified, setIdentified] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [reclaimRequests, setReclaimRequests] = useState<ReclaimRequest[]>([]);

  const connRef = useRef<RoomConnection | null>(null);
  const onFxRef = useRef(onFx);
  onFxRef.current = onFx;
  const fxSubs = useRef(new Set<(fx: Fx) => void>());
  const toastSeq = useRef(0);
  const sentToken = useRef(false);

  const addToast = useCallback((text: string) => {
    const id = ++toastSeq.current;
    setToasts((list) => [...list.slice(-2), { id, text }]);
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), TOAST_MS);
  }, []);

  useEffect(() => {
    const origin = window.location.origin;
    const handle = (m: ServerMessage): void => {
      switch (m.type) {
        case "welcome":
          if (m.role === "player") {
            setMyTeamId(m.teamId);
            setIdentified(true);
          }
          return;
        case "state":
          setState(m.state);
          setReceivedAt(Date.now());
          return;
        case "fx":
          onFxRef.current?.(m.fx);
          for (const fn of fxSubs.current) fn(m.fx);
          return;
        case "you":
          setMyTeamId(m.teamId);
          setIdentified(true);
          if (m.teamId === null) saveTeamClaim(code, null);
          else if (m.token) saveTeamClaim(code, { teamId: m.teamId, token: m.token });
          return;
        case "toast":
          addToast(m.text);
          return;
        case "reclaimRequest":
          setReclaimRequests((list) => [
            ...list.filter((r) => r.requestId !== m.requestId),
            { requestId: m.requestId, teamId: m.teamId, teamName: m.teamName },
          ]);
          return;
        case "reclaimCleared":
          setReclaimRequests((list) => list.filter((r) => r.requestId !== m.requestId));
          return;
        case "error":
          addToast(m.message);
          return;
      }
    };

    const probe = async (): Promise<ProbeResult> => {
      const res = await fetch(roomHttpUrl(origin, code), { cache: "no-store" });
      return res.status === 404 ? "missing" : "unknown";
    };

    const conn = new RoomConnection({
      url: roomSocketUrl(origin, code),
      hello: () => {
        const hello = makeHello(code, role);
        sentToken.current = hello?.token !== undefined;
        // A host without a token can't do anything: the server closes with 4001.
        return hello ?? { type: "hello", v: PROTOCOL_VERSION, role: "player" };
      },
      onMessage: handle,
      onStatus: (next) => {
        if (next === "unauthorized" && role === "player" && sentToken.current) {
          // Our saved team token is no good any more: forget it and join fresh.
          saveTeamClaim(code, null);
          sentToken.current = false;
          setStatus("reconnecting");
          setTimeout(() => connRef.current?.restart(), 0);
          return;
        }
        setStatus(next);
        if (next !== "open") setReclaimRequests([]);
      },
      deps: { probe },
    });
    connRef.current = conn;
    setStatus("connecting");
    setIdentified(false);
    setState(null);

    if (role === "host" && !loadHostToken(code)) {
      setStatus("unauthorized");
    } else {
      conn.start();
    }

    const wake = () => {
      if (document.visibilityState === "visible") conn.wake();
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    window.addEventListener("pageshow", wake);
    return () => {
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
      window.removeEventListener("pageshow", wake);
      conn.stop();
      connRef.current = null;
    };
  }, [code, role, addToast]);

  const send = useCallback((message: ClientMessage) => connRef.current?.send(message) ?? false, []);
  const subscribeFx = useCallback((fn: (fx: Fx) => void) => {
    fxSubs.current.add(fn);
    return () => {
      fxSubs.current.delete(fn);
    };
  }, []);
  const restart = useCallback(() => {
    setIdentified(false);
    connRef.current?.restart();
  }, []);

  return {
    state,
    receivedAt,
    status,
    myTeamId,
    identified,
    toasts,
    reclaimRequests,
    send,
    addToast,
    subscribeFx,
    restart,
  };
}
