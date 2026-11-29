/** Original taglines (owner decision D4). Public: they ship to the browser. */
export const TAGLINES: readonly string[] = [
  "Spin Big. Win Literally Nothing.",
  "High Stakes. Zero Prizes. Maximum Ego.",
  "Where Everything Is Made Up and the Points Don't Matter.",
  "Risking Fake Money You Never Had.",
  "All the Drama of TV. None of the Cash.",
  "Guess Consonants. Lose Friends. Win Nothing.",
  "Proudly Sponsored by Your Own Wi-Fi.",
  "No Tax. No Cash. Just Bragging Rights.",
];

/** Lines tied to moments in the game. */
export const MOMENT_LINES = {
  bankrupt: "Risking Fake Money You Never Had.",
  podium: "No Tax. No Cash. Just Bragging Rights.",
  wifi: "Proudly Sponsored by Your Own Wi-Fi.",
} as const;

export const DEFAULT_TAGLINE = TAGLINES[0] ?? "";

/** A tagline other than `previous`, for rotating one per game. */
export function pickTagline(rng: () => number, previous?: string): string {
  const pool = TAGLINES.filter((t) => t !== previous);
  return pool[Math.floor(rng() * pool.length)] ?? DEFAULT_TAGLINE;
}
