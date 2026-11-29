// The room sends a temporary `flash` with the time it has left, plus the phase's default
// `banner`. Clients show the flash until it runs out and then fall back to the banner, so the
// server never needs a timer or a write just to clear a message (plan 7.2).

import { useEffect, useState } from "react";
import type { Banner, PublicState } from "../protocol/types.ts";

/** Local time (ms) at which the flash in `state` stops showing, or null if there is none. */
export function flashExpiresAt(state: PublicState, receivedAt: number): number | null {
  return state.flash ? receivedAt + Math.max(0, state.flash.remainingMs) : null;
}

/** What the banner should say at local time `now`. */
export function activeBanner(state: PublicState, receivedAt: number, now: number): Banner {
  const until = flashExpiresAt(state, receivedAt);
  if (state.flash && until !== null && now < until) {
    return { text: state.flash.text, tone: state.flash.tone };
  }
  return state.banner;
}

/** The banner to render, re-rendering once when the flash expires. */
export function useBanner(state: PublicState, receivedAt: number): Banner {
  const [now, setNow] = useState(() => Date.now());
  const until = flashExpiresAt(state, receivedAt);

  useEffect(() => {
    setNow(Date.now());
    const wait = until === null ? 0 : until - Date.now();
    if (wait <= 0) return undefined;
    const id = setTimeout(() => setNow(Date.now()), wait + 10);
    return () => clearTimeout(id);
  }, [state, until]);

  return activeBanner(state, receivedAt, Math.max(now, receivedAt));
}
