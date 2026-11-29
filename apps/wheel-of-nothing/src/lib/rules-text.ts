// One-line descriptions of the live settings, shared by the host lobby and the phones.

import type { PublicState } from "../protocol/types.ts";

type LiveSettings = PublicState["settings"];

export function clockText(s: LiveSettings): string {
  if (s.turnTimeLimitMs <= 0) return "No turn clock";
  return `⏰ ${s.turnTimeLimitMs / 1000} s per move, ${s.solveTimeLimitMs / 1000} s to solve`;
}

export function capText(s: LiveSettings): string {
  return s.maxConsonantsPerTurn > 0
    ? `🎯 Up to ${s.maxConsonantsPerTurn} correct consonants per turn`
    : "🎯 Unlimited consonants per turn";
}
