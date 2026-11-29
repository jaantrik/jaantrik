"use client";

// "Next up: X in 3…" or, for the turn clock, "⏰ 12s left to play". The server sends the
// time remaining (not a timestamp), so devices with wrong clocks still count correctly.

import { useEffect, useMemo, useRef, useState } from "react";
import type { Timer } from "../../protocol/types.ts";

interface CountdownProps {
  timer: Timer | null;
  variant: "tv" | "big" | "phone";
  /** Turn clock (rather than a pause before the next turn or round). */
  clock?: boolean;
  /** Called once per whole second shown, e.g. to beep at 3, 2, 1. */
  onSecond?: (secs: number) => void;
}

export const URGENT_SECONDS = 5;

export function Countdown({ timer, variant, clock = false, onSecond }: CountdownProps) {
  const endAt = useMemo(() => (timer ? Date.now() + timer.remainingMs : 0), [timer]);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!timer) return undefined;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(id);
  }, [timer]);

  const left = timer ? Math.max(0, endAt - now) : 0;
  const secs = Math.ceil(left / 1000);
  const lastSecs = useRef<number | null>(null);
  const onSecondRef = useRef(onSecond);
  onSecondRef.current = onSecond;
  useEffect(() => {
    if (!timer) {
      lastSecs.current = null;
      return;
    }
    if (secs !== lastSecs.current) {
      lastSecs.current = secs;
      onSecondRef.current?.(secs);
    }
  }, [secs, timer]);

  if (!timer) return null;
  const pct = timer.totalMs > 0 ? Math.min(100, (left / timer.totalMs) * 100) : 0;
  const urgent = clock && secs <= URGENT_SECONDS;

  return (
    <div
      className={`countdown countdown-${variant}${clock ? " is-clock" : ""}${urgent ? " is-urgent" : ""}`}
      role="timer"
      aria-live="off"
    >
      <div className="countdown-text">
        {clock ? (
          <>
            ⏰ <b>{secs}s</b> left to play
          </>
        ) : (
          <>
            ⏱ {timer.label}{" "}
            {secs > 0 ? (
              <>
                in <b>{secs}</b>…
              </>
            ) : (
              <b>now!</b>
            )}
          </>
        )}
      </div>
      <div className="countdown-track" aria-hidden="true">
        <div className="countdown-fill" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
