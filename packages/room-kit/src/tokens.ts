// Secrets handed to devices (host and player tokens). Only their SHA-256 hashes are stored,
// so a storage dump can't be replayed as a login.

const encoder = new TextEncoder();

/** Bytes of randomness in a token. 32 bytes = 256 bits, well above the 128-bit minimum. */
export const TOKEN_BYTES = 32;

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** A new random token, base64url without padding (43 characters for 32 bytes). */
export function generateToken(bytes: number = TOKEN_BYTES): string {
  if (!Number.isInteger(bytes) || bytes < 16) throw new RangeError("tokens need at least 16 bytes");
  return toBase64Url(crypto.getRandomValues(new Uint8Array(bytes)));
}

/** Short random id for things that are not secrets (request ids and the like). */
export function generateId(bytes = 8): string {
  return toHex(crypto.getRandomValues(new Uint8Array(bytes)));
}

/** Lowercase hex SHA-256 of the token. */
export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(token));
  return toHex(new Uint8Array(digest));
}

/**
 * Compares two strings in time that depends only on their lengths, not on where they first
 * differ. Use it for hashes, which always have the same length.
 */
export function timingSafeEqual(a: string, b: string): boolean {
  const x = encoder.encode(a);
  const y = encoder.encode(b);
  const length = Math.max(x.length, y.length);
  let diff = x.length ^ y.length;
  for (let i = 0; i < length; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

/** True if `token` hashes to `expectedHash`. */
export async function verifyToken(token: string, expectedHash: string): Promise<boolean> {
  return timingSafeEqual(await hashToken(token), expectedHash);
}

/** Uniform in [0, 1) from the platform's secure generator. */
export function secureRandom(): number {
  const [n = 0] = crypto.getRandomValues(new Uint32Array(1));
  return n / 4_294_967_296;
}
