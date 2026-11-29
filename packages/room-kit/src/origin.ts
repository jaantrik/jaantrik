// Origin allowlist for room creation and WebSocket upgrades. Browsers always send Origin on
// these requests, so a missing or unlisted Origin means another site (or a script) is calling.

/**
 * Parse a comma- or whitespace-separated list such as
 * "https://jaantrik.dev, http://localhost:8787". Entries may use `*` for part of one DNS label
 * (`https://pr-*-app.example.workers.dev`); it never matches a dot.
 */
export function parseOriginList(list: string | undefined): string[] {
  return (list ?? "")
    .split(/[\s,]+/)
    .map((entry) => stripTrailingSlashes(entry).toLowerCase())
    .filter(Boolean);
}

// A loop, because a regex like /\/+$/ takes quadratic time on a long run of slashes that
// doesn't end the string.
function stripTrailingSlashes(text: string): string {
  let end = text.length;
  while (text[end - 1] === "/") end--;
  return text.slice(0, end);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
}

function matches(origin: string, pattern: string): boolean {
  if (!pattern.includes("*")) return origin === pattern;
  const source = pattern.split("*").map(escapeRegExp).join("[a-z0-9-]+");
  return new RegExp(`^${source}$`).test(origin);
}

/** True if the request's Origin header is on the allowlist. */
export function isAllowedOrigin(origin: string | null, allowlist: readonly string[]): boolean {
  if (!origin || origin === "null") return false;
  let normalized: string;
  try {
    const url = new URL(origin);
    // An Origin is scheme://host[:port] and nothing else.
    if (url.origin.toLowerCase() !== origin.toLowerCase()) return false;
    normalized = url.origin.toLowerCase();
  } catch {
    return false;
  }
  return allowlist.some((pattern) => matches(normalized, pattern));
}
