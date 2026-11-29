/** Uppercase, drop anything that isn't a letter or whitespace, collapse whitespace, trim. */
export function normalize(input: string): string {
  return input
    .toUpperCase()
    .replace(/[^A-Z\s]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
