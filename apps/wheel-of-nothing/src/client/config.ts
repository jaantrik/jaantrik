// Where the room API lives. In production the Worker serves the pages and the API from the
// same origin, so the default is the page's own origin. For local development against a
// separate server, NEXT_PUBLIC_ROOM_ORIGIN (e.g. http://localhost:8787) overrides it.

import { GAME_PATH } from "../app/site.ts";
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH, ROOM_CODE_PATTERN } from "../protocol/messages.ts";

declare global {
  namespace NodeJS {
    interface ProcessEnv {
      NEXT_PUBLIC_ROOM_ORIGIN?: string;
      NEXT_PUBLIC_TURNSTILE_SITE_KEY?: string;
    }
  }
}

/** Cloudflare's always-passing test key, for local runs and tests. */
export const TURNSTILE_TEST_SITE_KEY = "1x00000000000000000000AA";

export function basePath(): string {
  return process.env.NEXT_PUBLIC_BASE_PATH ?? GAME_PATH;
}

export function turnstileSiteKey(): string {
  return process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || TURNSTILE_TEST_SITE_KEY;
}

/** Origin of the room API, without a trailing slash. */
export function roomOrigin(pageOrigin: string): string {
  const override = process.env.NEXT_PUBLIC_ROOM_ORIGIN;
  return (override || pageOrigin).replace(/\/+$/, "");
}

export function createRoomUrl(pageOrigin: string): string {
  return `${roomOrigin(pageOrigin)}${basePath()}/api/rooms`;
}

/** HTTP URL of a room's socket endpoint (used to tell "no such room" from a network error). */
export function roomHttpUrl(pageOrigin: string, code: string): string {
  return `${roomOrigin(pageOrigin)}${basePath()}/api/rooms/${code}/ws`;
}

export function roomSocketUrl(pageOrigin: string, code: string): string {
  return roomHttpUrl(pageOrigin, code).replace(/^http/, "ws");
}

/** The link phones open: the room code rides in the fragment, so it never reaches a server log. */
export function joinUrl(pageOrigin: string, code: string): string {
  return `${pageOrigin}${basePath()}/play/#${code}`;
}

/** Uppercase, drop anything outside the code alphabet, cut to length. */
export function cleanRoomCode(raw: string): string {
  return Array.from(raw.toUpperCase())
    .filter((ch) => ROOM_CODE_ALPHABET.includes(ch))
    .join("")
    .slice(0, ROOM_CODE_LENGTH);
}

/** The room code in a location hash such as "#ABC234", or null. */
export function codeFromHash(hash: string): string | null {
  const code = hash.replace(/^#/, "").trim().toUpperCase();
  return ROOM_CODE_PATTERN.test(code) ? code : null;
}
