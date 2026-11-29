import type { ClockPreset, HostSettings } from "../protocol/types.ts";

export interface Settings extends HostSettings {
  spinDurationMs: number;
  /** Beat between the wheel stopping and the result. */
  spinSettleMs: number;
  /** Pause after a miss, a pass or a timeout. */
  missDelayMs: number;
  /** Pause after BANKRUPT, LOSE A TURN or a wrong solve. */
  penaltyDelayMs: number;
  roundOverAutoAdvanceMs: number;
  /** Per decision; 0 = no clock. */
  turnTimeLimitMs: number;
  /** Typing an answer; 0 = no clock. */
  solveTimeLimitMs: number;
  /** A team offline longer than this is skipped when the turn passes. */
  autoSkipOfflineAfterMs: number;
}

export const CLOCK_PRESETS: Readonly<
  Record<ClockPreset, { turnTimeLimitMs: number; solveTimeLimitMs: number }>
> = {
  off: { turnTimeLimitMs: 0, solveTimeLimitMs: 0 },
  relaxed: { turnTimeLimitMs: 40_000, solveTimeLimitMs: 90_000 },
  normal: { turnTimeLimitMs: 20_000, solveTimeLimitMs: 45_000 },
};

export const DEFAULT_SETTINGS: Readonly<Settings> = {
  clock: "relaxed",
  ...CLOCK_PRESETS.relaxed,
  maxConsonantsPerTurn: 3,
  trailingTeamStarts: true,
  totalRounds: 5,
  vowelCost: 250,
  hintCost: 150,
  minSolveBonus: 500,
  spinDurationMs: 5000,
  spinSettleMs: 300,
  missDelayMs: 3000,
  penaltyDelayMs: 3500,
  roundOverAutoAdvanceMs: 10_000,
  autoSkipOfflineAfterMs: 45_000,
};

/** Allowed values for what the host can change (owner decision D3). */
export const HOST_SETTING_LIMITS = {
  maxConsonantsPerTurn: [0, 2, 3, 4],
  totalRounds: { min: 1, max: 10 },
  vowelCost: { min: 0, max: 1000, step: 50 },
  hintCost: { min: 0, max: 1000, step: 50 },
  minSolveBonus: { min: 0, max: 2000, step: 50 },
} as const;

function inRange(
  n: unknown,
  { min, max, step = 1 }: { min: number; max: number; step?: number },
): n is number {
  return typeof n === "number" && Number.isInteger(n) && n >= min && n <= max && n % step === 0;
}

/**
 * Apply a host's partial settings update. Returns the new settings, or null if any
 * field is invalid (the whole update is then ignored).
 */
const caps: readonly number[] = HOST_SETTING_LIMITS.maxConsonantsPerTurn;

export function applyHostSettings(
  current: Settings,
  update: Partial<HostSettings>,
): Settings | null {
  const next: Settings = { ...current };
  for (const [key, value] of Object.entries(update)) {
    switch (key) {
      case "clock":
        if (value !== "off" && value !== "relaxed" && value !== "normal") return null;
        next.clock = value;
        Object.assign(next, CLOCK_PRESETS[value]);
        break;
      case "maxConsonantsPerTurn":
        if (typeof value !== "number" || !caps.includes(value)) return null;
        next.maxConsonantsPerTurn = value;
        break;
      case "trailingTeamStarts":
        if (typeof value !== "boolean") return null;
        next.trailingTeamStarts = value;
        break;
      case "totalRounds":
      case "vowelCost":
      case "hintCost":
      case "minSolveBonus":
        if (!inRange(value, HOST_SETTING_LIMITS[key])) return null;
        next[key] = value;
        break;
      default:
        return null;
    }
  }
  return next;
}

export const TIMER_KEYS = [
  "spinDurationMs",
  "spinSettleMs",
  "missDelayMs",
  "penaltyDelayMs",
  "roundOverAutoAdvanceMs",
  "turnTimeLimitMs",
  "solveTimeLimitMs",
] as const;
export type TimerKey = (typeof TIMER_KEYS)[number];
