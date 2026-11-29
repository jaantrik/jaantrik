"use client";

// Host screen entry: no room yet → create one; a room code in the URL hash plus the host
// token in localStorage → run that room. A refresh resumes as host.

import { useCallback, useEffect, useState } from "react";
import { codeFromHash } from "../../client/config.ts";
import { DEFAULT_TAGLINE } from "../../content/taglines.ts";
import { CreateRoom } from "./CreateRoom.tsx";
import { HostRoom } from "./HostRoom.tsx";
import "../game/game.css";
import "./host.css";

export function HostApp() {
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
      <CreateRoom
        tagline={DEFAULT_TAGLINE}
        onCreated={(c) => {
          window.location.hash = c;
          setCode(c);
        }}
      />
    );
  }
  return <HostRoom key={code} code={code} onLeave={leave} />;
}
