"use client";

// Canvas wheel. The server sends the outcome with the spin and how long the animation
// has left, so a screen that (re)connects mid-spin joins the animation where it is and
// stops on time instead of replaying it from the start (source bug B7).

import { useEffect, useRef } from "react";
import { prefersReducedMotion } from "../../lib/motion.ts";
import { playTick } from "../../lib/sound.ts";
import type { PublicSpin, Segment } from "../../protocol/types.ts";

const INK = "#18181b";
const SLICE_COLORS = [
  "#ff6b6b",
  "#3b82f6",
  "#34d399",
  "#facc15",
  "#a78bfa",
  "#fb923c",
  "#2dd4bf",
  "#f472b6",
];
const TWO_PI = Math.PI * 2;
const FONT = '"Arial Rounded MT Bold", "Nunito", system-ui, sans-serif';

interface SliceStyle {
  fill: string;
  text: string;
  stripe?: string;
}

function sliceStyle(seg: Segment, i: number): SliceStyle {
  if (seg === "BANKRUPT") return { fill: INK, text: "#ffffff" };
  if (seg === "LOSE A TURN") return { fill: "#ffffff", text: INK };
  if (seg === "FREE SPIN") return { fill: "#fde047", text: INK, stripe: "#f472b6" };
  return { fill: SLICE_COLORS[i % SLICE_COLORS.length] ?? "#ffffff", text: INK };
}

const norm = (r: number) => ((r % TWO_PI) + TWO_PI) % TWO_PI;

/** Rotation that puts the pointer (top) over slice `index`, `jitter` slice-widths off centre. */
export function targetRotation(index: number, jitter: number, n: number): number {
  return norm(-Math.PI / 2 - (index + 0.5 + jitter) * (TWO_PI / n));
}

export const easeOut = (t: number) => 1 - (1 - t) ** 4;

function draw(canvas: HTMLCanvasElement, size: number, segments: readonly Segment[], rot: number) {
  const dpr = window.devicePixelRatio || 1;
  const px = Math.max(1, Math.round(size * dpr));
  if (canvas.width !== px) {
    canvas.width = px;
    canvas.height = px;
  }
  canvas.style.width = `${size}px`;
  canvas.style.height = `${size}px`;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, size, size);

  const c = size / 2;
  const R = Math.max(10, c - Math.max(6, size * 0.025));
  const n = segments.length;
  const a = TWO_PI / n;
  const line = Math.max(1.5, size * 0.006);

  // Hard offset shadow.
  ctx.beginPath();
  ctx.arc(c + size * 0.012, c + size * 0.012, R, 0, TWO_PI);
  ctx.fillStyle = INK;
  ctx.fill();

  segments.forEach((seg, i) => {
    const s = sliceStyle(seg, i);
    const a0 = rot + i * a;
    ctx.beginPath();
    ctx.moveTo(c, c);
    ctx.arc(c, c, R, a0, a0 + a);
    ctx.closePath();
    ctx.fillStyle = s.fill;
    ctx.fill();
    if (s.stripe) {
      ctx.save();
      ctx.clip();
      ctx.strokeStyle = s.stripe;
      ctx.lineWidth = R * 0.06;
      ctx.beginPath();
      ctx.arc(c, c, R * 0.86, a0, a0 + a);
      ctx.stroke();
      ctx.restore();
    }
    ctx.lineWidth = line;
    ctx.strokeStyle = INK;
    ctx.stroke();

    // Label along the radius.
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate(a0 + a / 2);
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillStyle = s.text;
    const isNum = typeof seg === "number";
    ctx.font = `900 ${isNum ? R * 0.115 : R * 0.064}px ${FONT}`;
    ctx.fillText(String(seg), R * 0.93, 0);
    ctx.restore();
  });

  // Rim and pegs.
  ctx.beginPath();
  ctx.arc(c, c, R, 0, TWO_PI);
  ctx.lineWidth = line * 2;
  ctx.strokeStyle = INK;
  ctx.stroke();
  for (let i = 0; i < n; i++) {
    const ang = rot + i * a;
    ctx.beginPath();
    ctx.arc(
      c + Math.cos(ang) * (R - line * 2),
      c + Math.sin(ang) * (R - line * 2),
      Math.max(2, R * 0.018),
      0,
      TWO_PI,
    );
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.lineWidth = line * 0.7;
    ctx.stroke();
  }

  // Hub.
  ctx.beginPath();
  ctx.arc(c, c, R * 0.16, 0, TWO_PI);
  ctx.fillStyle = "#fff7ed";
  ctx.fill();
  ctx.lineWidth = line * 1.6;
  ctx.stroke();
  ctx.fillStyle = INK;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `900 ${R * 0.1}px system-ui, sans-serif`;
  ctx.fillText("★", c, c + 1);
}

interface WheelProps {
  segments: readonly Segment[];
  spin: PublicSpin | null;
  /** Text equivalent of what the wheel shows (spinning, or where it landed). */
  label: string;
}

export function Wheel({ segments, spin, label }: WheelProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rotRef = useRef(0);
  const sizeRef = useRef(0);
  const lastSpinId = useRef<number | null>(null);
  const segRef = useRef(segments);
  segRef.current = segments;

  const redraw = () => {
    const canvas = canvasRef.current;
    if (canvas && sizeRef.current > 0)
      draw(canvas, sizeRef.current, segRef.current, rotRef.current);
  };

  // Size from the container, and redraw whenever it changes.
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return undefined;
    const measure = () => {
      sizeRef.current = Math.floor(Math.min(wrap.clientWidth, wrap.clientHeight));
      redraw();
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(wrap);
    return () => ro.disconnect();
    // redraw only reads refs
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const spinId = spin?.id ?? null;
  useEffect(() => {
    const n = segRef.current.length;
    if (!spin || !n) {
      redraw();
      return undefined;
    }
    const final = targetRotation(spin.index, spin.jitter, n);
    const previousId = lastSpinId.current;
    const firstSight = lastSpinId.current === null;
    lastSpinId.current = spin.id;
    if (spin.remainingMs <= 0 || spin.duration <= 0) {
      rotRef.current = final;
      redraw();
      return undefined;
    }

    let raf = 0;
    let timeout: ReturnType<typeof setTimeout> | null = null;
    let finished = false;
    // A cancelled spin counts as unseen, so running the effect again (Strict Mode) resumes it.
    const forgetUnfinished = () => {
      if (!finished) lastSpinId.current = previousId;
    };
    if (prefersReducedMotion()) {
      // No spinning animation: hold still, then show the result when the spin ends.
      timeout = setTimeout(() => {
        finished = true;
        rotRef.current = final;
        redraw();
      }, spin.remainingMs);
      return () => {
        if (timeout) clearTimeout(timeout);
        forgetUnfinished();
      };
    }

    // Where the animation would be if we had watched from the start.
    const startProgress = 1 - spin.remainingMs / spin.duration;
    const travel = spin.turns * TWO_PI;
    let from: number;
    let to: number;
    if (firstSight) {
      // Joined mid-spin: reconstruct a start so the motion matches the other screens.
      to = final + travel;
      from = final;
    } else {
      from = rotRef.current;
      to = from + travel + norm(final - norm(from));
    }
    const a = TWO_PI / n;
    const t0 = performance.now();
    let lastPeg = Math.floor((from + (to - from) * easeOut(startProgress)) / a);

    const frame = (now: number) => {
      const t = Math.min(1, startProgress + (now - t0) / spin.duration);
      rotRef.current = from + (to - from) * easeOut(t);
      const peg = Math.floor(rotRef.current / a);
      if (peg !== lastPeg) {
        lastPeg = peg;
        playTick();
      }
      redraw();
      if (t < 1) {
        raf = requestAnimationFrame(frame);
      } else {
        finished = true;
        rotRef.current = final;
      }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      forgetUnfinished();
    };
    // Restart only for a new spin; remainingMs changes on every state update.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [spinId]);

  return (
    <div className="wheel-wrap" ref={wrapRef}>
      <div className="wheel-pointer" aria-hidden="true" />
      <canvas ref={canvasRef} aria-hidden="true" />
      <p className="visually-hidden" aria-live="polite">
        {label}
      </p>
    </div>
  );
}
