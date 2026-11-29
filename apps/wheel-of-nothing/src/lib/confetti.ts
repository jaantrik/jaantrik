// Confetti for solves and the podium. Loaded on first use so the lobby stays light, and
// skipped entirely for people who prefer reduced motion.

import { prefersReducedMotion } from "./motion.ts";

const COLORS = ["#ff6b6b", "#3b82f6", "#34d399", "#facc15", "#a78bfa"];
const BIG_RAIN_MS = 2500;

export async function confettiBurst(big = false): Promise<void> {
  if (prefersReducedMotion()) return;
  const confetti = (await import("canvas-confetti")).default;
  const base = { colors: COLORS, disableForReducedMotion: true };
  void confetti({
    ...base,
    particleCount: big ? 220 : 140,
    spread: 100,
    startVelocity: 55,
    origin: { y: 0.6 },
  });
  setTimeout(() => {
    void confetti({ ...base, particleCount: 90, angle: 60, spread: 70, origin: { x: 0, y: 0.7 } });
  }, 250);
  setTimeout(() => {
    void confetti({ ...base, particleCount: 90, angle: 120, spread: 70, origin: { x: 1, y: 0.7 } });
  }, 400);
  if (!big) return;
  const end = Date.now() + BIG_RAIN_MS;
  const frame = () => {
    void confetti({ ...base, particleCount: 6, angle: 60, spread: 60, origin: { x: 0, y: 0.8 } });
    void confetti({ ...base, particleCount: 6, angle: 120, spread: 60, origin: { x: 1, y: 0.8 } });
    if (Date.now() < end) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
