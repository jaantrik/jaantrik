"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { createRoomUrl, turnstileSiteKey } from "../../client/config.ts";
import { saveHostToken } from "../../client/storage.ts";
import { ROOM_CODE_PATTERN, type CreateRoomRequest } from "../../protocol/messages.ts";
import { Logo } from "../Logo.tsx";
import { Turnstile } from "./Turnstile.tsx";

function isCreated(v: unknown): v is { code: string; hostToken: string } {
  return (
    typeof v === "object" &&
    v !== null &&
    "code" in v &&
    "hostToken" in v &&
    typeof v.code === "string" &&
    ROOM_CODE_PATTERN.test(v.code) &&
    typeof v.hostToken === "string"
  );
}

function errorText(status: number): string {
  if (status === 403) return "The human check didn't pass. Please try again.";
  if (status === 429)
    return "Lots of rooms were created from here just now. Wait a minute and try again.";
  return "Couldn't create a room. Please try again.";
}

export function CreateRoom({
  onCreated,
  tagline,
}: {
  onCreated: (code: string) => void;
  tagline: string;
}) {
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resetKey, setResetKey] = useState(0);

  // The host may leave this screen while the request is still on its way.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const create = async () => {
    if (!token || busy) return;
    setBusy(true);
    setError(null);
    try {
      const body: CreateRoomRequest = { turnstileToken: token };
      const res = await fetch(createRoomUrl(window.location.origin), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const data: unknown = res.ok ? await res.json() : null;
      if (!mounted.current) return;
      if (res.status !== 201 || !isCreated(data)) {
        setError(errorText(res.status));
        return;
      }
      saveHostToken(data.code, data.hostToken);
      onCreated(data.code);
    } catch {
      setError("Couldn't reach the game server. Check your connection and try again.");
    } finally {
      setBusy(false);
      // Tokens are single-use: get a fresh one for any retry.
      setToken(null);
      setResetKey((k) => k + 1);
    }
  };

  return (
    <main className="create-room">
      <Logo tagline={tagline} />
      <section className="create-card pop-card" aria-labelledby="create-title">
        <h1 id="create-title">Host a game</h1>
        <p>
          This screen becomes the wheel and the board. Put it on a TV or laptop everyone can see;
          players join on their phones.
        </p>
        <Turnstile siteKey={turnstileSiteKey()} onToken={setToken} resetKey={resetKey} />
        <button
          type="button"
          className="pop-btn pop-mint"
          disabled={!token || busy}
          onClick={() => void create()}
        >
          {busy ? "Creating…" : "🎬 Create a room"}
        </button>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <p className="create-foot">
          Joining someone else&apos;s game? <Link href="/play/">Enter a code</Link>
        </p>
      </section>
    </main>
  );
}
