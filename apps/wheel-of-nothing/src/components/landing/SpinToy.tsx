"use client";

import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { WHEEL_SEGMENTS } from "../../engine/constants.ts";
import type { Segment } from "../../protocol/types.ts";

const SLICE = 360 / WHEEL_SEGMENTS.length;
const SPIN_MS = 4200;

function verdict(segment: Segment): string {
  switch (segment) {
    case "BANKRUPT":
      return "BANKRUPT! You lost everything. Which was nothing.";
    case "LOSE A TURN":
      return "LOSE A TURN. The drama. The suspense. The nothing.";
    case "FREE SPIN":
      return "FREE SPIN! A shield made of pure nothing. Keep it safe.";
    default:
      return `${segment} points! Current exchange rate: nothing.`;
  }
}

/** Wraps the wheel art and lets visitors take a practice spin. */
export function SpinToy({ children, pointer }: { children: ReactNode; pointer: ReactNode }) {
  const [rotation, setRotation] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [spun, setSpun] = useState(false);
  const [message, setMessage] = useState("Go on. Nothing to lose.");
  const base = useRef(0);

  function spin() {
    if (spinning) return;
    const index = Math.floor(Math.random() * WHEEL_SEGMENTS.length);
    const segment = WHEEL_SEGMENTS[index];
    if (segment === undefined) return;
    // Rotating clockwise by R puts slice `index` under the pointer when R ≡ -index·SLICE.
    const current = base.current % 360;
    const target = (((-index * SLICE - current) % 360) + 360) % 360;
    base.current += 360 * 4 + target;
    const jitter = (Math.random() - 0.5) * (SLICE * 0.6);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setRotation(base.current + jitter);
    setSpinning(true);
    setSpun(true);
    setMessage("Spinning…");
    window.setTimeout(
      () => {
        setSpinning(false);
        setMessage(verdict(segment));
      },
      reduced ? 50 : SPIN_MS,
    );
  }

  return (
    <div className="lp-toy">
      <div className="lp-wheel-stage">
        {pointer}
        <div
          className={`lp-wheel-rotor${spun ? "" : " lp-wheel-idle"}`}
          style={{ transform: `rotate(${rotation}deg)` }}
        >
          {children}
        </div>
      </div>
      <button
        type="button"
        className="pop-btn pop-yellow lp-toy-btn"
        onClick={spin}
        disabled={spinning}
      >
        {spinning ? "Spinning…" : spun ? "Spin again" : "Take a practice spin"}
      </button>
      <p className="lp-toy-result" aria-live="polite">
        {message}
      </p>
    </div>
  );
}
