// Wire protocol between the browser and the room (Worker + Durable Object).
// The server validates every client message with these schemas; unknown types,
// extra fields and oversized frames are rejected.

import * as v from "valibot";
import { MAX_GUESS, MAX_TEAM_NAME } from "../engine/constants.ts";
import type { Fx, HostSettings, PublicState } from "./types.ts";

export const PROTOCOL_VERSION = 1;

/** Largest client frame the server accepts, in bytes. */
export const MAX_CLIENT_FRAME = 2048;

/** Room codes: 6 characters from an alphabet without 0/O/1/I/L. */
export const ROOM_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const ROOM_CODE_LENGTH = 6;
export const ROOM_CODE_PATTERN = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/;

/** WebSocket close codes the client understands. */
export const CLOSE = {
  /** Room expired or was deleted: show "This game has ended". */
  roomEnded: 4000,
  /** Authentication failed (bad or missing token for a host). */
  unauthorized: 4001,
  /** Another device took over this team or host seat. */
  replaced: 4002,
  /** Too many messages or connections. */
  rateLimited: 4003,
  /** Malformed or oversized frame. */
  badMessage: 4004,
  /** No heartbeat for STALE_SOCKET_MS: the connection is presumed dead. Reconnect. */
  stale: 4005,
} as const;

// ───────────────────────── heartbeat ─────────────────────────
//
// Send the text frame "ping" every PING_INTERVAL_MS; the room answers "pong" without waking up.
// A socket with no ping or message for STALE_SOCKET_MS is closed and its team marked offline, so
// half-open connections (a phone that went to sleep) don't keep a team "online".

export const HEARTBEAT_PING = "ping";
export const HEARTBEAT_PONG = "pong";
export const PING_INTERVAL_MS = 10_000;
export const STALE_SOCKET_MS = 35_000;

// ───────────────────────── HTTP ─────────────────────────
//
// POST {base}/api/rooms            body CreateRoomRequest → 201 CreateRoomResponse
//                                  400 (bad body), 403 (origin / Turnstile / speed), 429 (rate limit)
// GET  {base}/api/rooms/{code}/ws  WebSocket upgrade; 404 if the room doesn't exist.
//                                  The first client message must be `hello`. Tokens never go in URLs.
//                                  Without an upgrade: 404 or 426, so our pages can ask whether a
//                                  room exists after a socket fails.
//
// Errors from both come back as JSON ApiError with a matching status.

export const API_PATH = "/api";

/** Largest timer speed-up a test or rehearsal room may ask for. */
export const MAX_SPEED = 1000;

export const CreateRoomRequest = v.strictObject({
  turnstileToken: v.pipe(v.string(), v.maxLength(2048)),
  /**
   * Test and rehearsal only: divides every game timer. Refused (403) unless the Worker runs with
   * ALLOW_SPEED=1, which only local `.dev.vars` and the test config set.
   */
  speed: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(MAX_SPEED))),
});
export type CreateRoomRequest = v.InferOutput<typeof CreateRoomRequest>;

export interface ApiError {
  error: "badRequest" | "forbidden" | "notFound" | "rateLimited" | "unavailable";
  message: string;
}

export interface CreateRoomResponse {
  code: string;
  /** Secret for the host screen. Keep in localStorage; send only inside `hello`. */
  hostToken: string;
}

// ───────────────────────── client → server ─────────────────────────

const Token = v.pipe(v.string(), v.minLength(16), v.maxLength(128));
const Letter = v.pipe(v.string(), v.regex(/^[A-Za-z]$/));
const TeamId = v.pipe(v.string(), v.maxLength(16));

export const HostSettingsUpdate = v.strictObject({
  clock: v.optional(v.picklist(["off", "relaxed", "normal"])),
  maxConsonantsPerTurn: v.optional(v.number()),
  trailingTeamStarts: v.optional(v.boolean()),
  totalRounds: v.optional(v.number()),
  vowelCost: v.optional(v.number()),
  hintCost: v.optional(v.number()),
  minSolveBonus: v.optional(v.number()),
});

export const ClientMessage = v.variant("type", [
  // First message on every connection.
  v.strictObject({
    type: v.literal("hello"),
    v: v.literal(PROTOCOL_VERSION),
    role: v.literal("host"),
    token: Token,
  }),
  v.strictObject({
    type: v.literal("hello"),
    v: v.literal(PROTOCOL_VERSION),
    role: v.literal("player"),
    /** Team token from an earlier `you`, to resume the same team. */
    token: v.optional(Token),
  }),

  // Player: lobby and identity
  v.strictObject({
    type: v.literal("join"),
    teamName: v.pipe(v.string(), v.maxLength(MAX_TEAM_NAME * 4)),
  }),
  /** Ask the host to move an existing team to this device (lost phone, new browser). */
  v.strictObject({ type: v.literal("reclaim"), teamId: TeamId }),
  v.strictObject({ type: v.literal("release") }),

  // Player: game actions (only the current team's device may act)
  v.strictObject({ type: v.literal("spin") }),
  v.strictObject({ type: v.literal("consonant"), letter: Letter }),
  v.strictObject({ type: v.literal("buyVowelStart") }),
  v.strictObject({ type: v.literal("vowel"), letter: Letter }),
  v.strictObject({ type: v.literal("hint") }),
  v.strictObject({ type: v.literal("solveStart") }),
  v.strictObject({
    type: v.literal("solve"),
    guess: v.pipe(v.string(), v.maxLength(MAX_GUESS * 2)),
  }),
  v.strictObject({ type: v.literal("cancel") }),
  v.strictObject({ type: v.literal("pass") }),

  // Host controls (host token required)
  v.strictObject({ type: v.literal("start") }),
  v.strictObject({ type: v.literal("playAgain") }),
  v.strictObject({ type: v.literal("skipTurn") }),
  v.strictObject({ type: v.literal("nextRound") }),
  v.strictObject({ type: v.literal("resetLobby") }),
  v.strictObject({ type: v.literal("removeTeam"), teamId: TeamId }),
  v.strictObject({ type: v.literal("updateSettings"), settings: HostSettingsUpdate }),
  v.strictObject({
    type: v.literal("resolveReclaim"),
    requestId: v.pipe(v.string(), v.maxLength(32)),
    approve: v.boolean(),
  }),
]);
export type ClientMessage = v.InferOutput<typeof ClientMessage>;

const encoder = new TextEncoder();

export function parseClientMessage(raw: string): ClientMessage | null {
  // A string is never longer than its UTF-8 bytes, so checking the length first
  // avoids encoding a huge frame.
  if (raw.length > MAX_CLIENT_FRAME) return null;
  if (encoder.encode(raw).byteLength > MAX_CLIENT_FRAME) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  const result = v.safeParse(ClientMessage, data);
  return result.success ? result.output : null;
}

// ───────────────────────── server → client ─────────────────────────

export type ServerMessage =
  /** Sent after a valid hello. `teamId` is null for hosts and for players without a team. */
  | { type: "welcome"; role: "host" | "player"; code: string; teamId: string | null }
  /** Full public state; sent on connect and after every change. */
  | { type: "state"; state: PublicState }
  | { type: "fx"; fx: Fx }
  /** This device now controls `teamId` (token: store it, keyed by room code). null = no team. */
  | { type: "you"; teamId: string | null; token?: string }
  | { type: "toast"; text: string }
  /** Host only: a device asks to take over a team. */
  | { type: "reclaimRequest"; requestId: string; teamId: string; teamName: string }
  /** Host only: pending requests were answered or withdrawn. */
  | { type: "reclaimCleared"; requestId: string }
  | {
      type: "error";
      code: "badMessage" | "unauthorized" | "rateLimited" | "notFound";
      message: string;
    };

export type { HostSettings };
