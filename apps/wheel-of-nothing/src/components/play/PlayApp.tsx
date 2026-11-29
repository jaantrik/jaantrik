"use client";

// Phone entry: the room code rides in the URL hash (/play/#CODE, from the QR). Without
// one, the player types it.

import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import { cleanRoomCode, codeFromHash } from "../../client/config.ts";
import { ROOM_CODE_LENGTH } from "../../protocol/messages.ts";
import { Logo } from "../Logo.tsx";
import { PlayRoom } from "./PlayRoom.tsx";
import "../game/game.css";
import "./play.css";

export function PlayApp() {
  const [code, setCode] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const read = () => setCode(codeFromHash(window.location.hash));
    read();
    setReady(true);
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);

  const leave = useCallback(() => {
    history.replaceState(null, "", window.location.pathname + window.location.search);
    setCode(null);
  }, []);

  if (!ready) return null;
  if (!code) {
    return (
      <CodeEntry
        onCode={(c) => {
          window.location.hash = c;
          setCode(c);
        }}
      />
    );
  }
  return <PlayRoom key={code} code={code} onLeave={leave} />;
}

function CodeEntry({ onCode }: { onCode: (code: string) => void }) {
  const [value, setValue] = useState("");
  const id = useId();
  const valid = value.length === ROOM_CODE_LENGTH;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (valid) onCode(value);
  };
  return (
    <main className="play-pad">
      <Logo size="sm" as="div" />
      <form className="code-form pop-card" onSubmit={submit}>
        <h1>Join a game</h1>
        <label htmlFor={id}>Room code (on the big screen)</label>
        <input
          id={id}
          className="code-input"
          value={value}
          onChange={(e) => setValue(cleanRoomCode(e.target.value))}
          inputMode="text"
          autoCapitalize="characters"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          maxLength={ROOM_CODE_LENGTH}
          placeholder="ABC234"
          aria-describedby={`${id}-help`}
        />
        <p id={`${id}-help`} className="code-help">
          {ROOM_CODE_LENGTH} letters and numbers. Or just scan the QR code.
        </p>
        <button type="submit" className="act-btn pop-mint" disabled={!valid}>
          Join →
        </button>
      </form>
    </main>
  );
}
