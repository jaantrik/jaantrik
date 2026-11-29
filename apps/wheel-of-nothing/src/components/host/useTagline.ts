"use client";

// A different tagline under the logo for each game (owner decision D4): a new one on every
// visit to the lobby, never the same as last time (remembered across reloads).

import { useEffect, useRef, useState } from "react";
import { readItem, storageKeys, writeItem } from "../../client/storage.ts";
import { DEFAULT_TAGLINE, pickTagline } from "../../content/taglines.ts";
import type { Phase } from "../../protocol/types.ts";

export function useTagline(phase: Phase | null): string {
  const [tagline, setTagline] = useState(DEFAULT_TAGLINE);
  const prevPhase = useRef<Phase | null | undefined>(undefined);

  useEffect(() => {
    const first = prevPhase.current === undefined;
    const enteredLobby = phase === "LOBBY" && prevPhase.current !== "LOBBY";
    prevPhase.current = phase;
    if (!first && !enteredLobby) return;
    const next = pickTagline(Math.random, readItem(storageKeys.tagline) ?? undefined);
    writeItem(storageKeys.tagline, next);
    setTagline(next);
  }, [phase]);

  return tagline;
}
