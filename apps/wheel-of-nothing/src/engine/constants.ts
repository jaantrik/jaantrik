import type { Segment } from "../protocol/types.ts";

export const VOWELS: readonly string[] = ["A", "E", "I", "O", "U"];
export const CONSONANTS: readonly string[] = "BCDFGHJKLMNPQRSTVWXYZ".split("");

/** Team colors, assigned in order; also caps a room at 8 teams. */
export const TEAM_COLORS: readonly string[] = [
  "#ff6b6b",
  "#3b82f6",
  "#34d399",
  "#facc15",
  "#a78bfa",
  "#fb923c",
  "#f472b6",
  "#2dd4bf",
];
export const MAX_TEAMS = TEAM_COLORS.length;
export const MAX_TEAM_NAME = 24;
export const MAX_GUESS = 80;

/** 18 slices, clockwise, each equally likely. */
export const WHEEL_SEGMENTS: readonly Segment[] = [
  500,
  100,
  300,
  "BANKRUPT",
  750,
  200,
  1000,
  100,
  "LOSE A TURN",
  300,
  500,
  200,
  "FREE SPIN",
  750,
  100,
  "BANKRUPT",
  300,
  200,
];

export const FLASH_MS = 3500;
export const ROUND_START_FLASH_MS = 4500;
export const CAP_FLASH_MS = 5000;
export const TIE_BREAKER_FLASH_MS = 7000;
