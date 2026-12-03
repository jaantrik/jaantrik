// Worker entry. wrangler.jsonc runs it first only for /games/wheel-of-nothing/api/*; every other
// request is served from static assets without it (or reaches it only when no asset matches).

import {
  allowByBinding,
  claimRoomCode,
  generateToken,
  hashToken,
  isAllowedOrigin,
  parseOriginList,
  RoomCodeExhaustedError,
  verifyTurnstile,
} from "@jaantrik/room-kit";
import * as v from "valibot";
import { GAME_PATH } from "../app/site.ts";
import {
  API_PATH,
  CreateRoomRequest,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  ROOM_CODE_PATTERN,
  type ApiError,
  type CreateRoomResponse,
} from "../protocol/messages.ts";
import type { Env } from "./env.ts";
import { logError } from "./log.ts";
import { count } from "./stats.ts";

export { Room } from "./room.ts";

const API = `${GAME_PATH}${API_PATH}`;
const ROOMS = `${API}/rooms`;
const SOCKET_PATH = new RegExp(`^${ROOMS}/([^/]+)/ws$`);

/** Largest create-room body accepted, in bytes. */
const MAX_BODY = 4096;

/** Turnstile codes that mean our setup or their service failed, not the visitor's check. */
const TURNSTILE_FAULT = /^(network-error|internal-error|http-\d+|(missing|invalid)-input-secret)$/;

const NO_STORE = { "Cache-Control": "no-store" };

function error(status: number, code: ApiError["error"], message: string): Response {
  const body: ApiError = { error: code, message };
  return Response.json(body, { status, headers: NO_STORE });
}

function clientIp(request: Request): string {
  return request.headers.get("CF-Connecting-IP") ?? "unknown";
}

/**
 * The body as text, or null if it is larger than `maxBytes`. Content-Length can be missing, so
 * the bytes are counted as they arrive and the rest of an oversized body is never read.
 */
async function readText(request: Request, maxBytes: number): Promise<string | null> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

async function readBody(request: Request): Promise<unknown> {
  const declared = Number(request.headers.get("Content-Length") ?? "0");
  if (declared > MAX_BODY) return undefined;
  const text = await readText(request, MAX_BODY);
  if (text === null) return undefined;
  try {
    const body: unknown = JSON.parse(text);
    return body;
  } catch {
    return undefined;
  }
}

async function createRoom(request: Request, env: Env): Promise<Response> {
  const ip = clientIp(request);
  if (!(await allowByBinding(env.CREATE_ROOM_LIMITER, ip))) {
    return error(429, "rateLimited", "Too many new games from here. Try again in a minute.");
  }
  const parsed = v.safeParse(CreateRoomRequest, await readBody(request));
  if (!parsed.success) return error(400, "badRequest", "Malformed request.");
  const { turnstileToken, speed = 1 } = parsed.output;
  // Speeding up timers is for tests and rehearsals only (plan 7.6): deployed Workers never
  // have ALLOW_SPEED, so they refuse it outright.
  if (speed !== 1 && env.ALLOW_SPEED !== "1") {
    return error(403, "forbidden", "Timer speed can't be changed here.");
  }
  const check = await verifyTurnstile({
    secret: env.TURNSTILE_SECRET_KEY ?? "",
    token: turnstileToken,
    remoteIp: ip,
  });
  if (!check.success) {
    const fault = env.TURNSTILE_SECRET_KEY
      ? check.errorCodes.find((c) => TURNSTILE_FAULT.test(c))
      : "no-secret";
    if (fault) logError("turnstile_unavailable", fault);
    return error(403, "forbidden", "The human check failed. Try again.");
  }

  const hostToken = generateToken();
  const hostTokenHash = await hashToken(hostToken);
  try {
    const { code } = await claimRoomCode(
      { alphabet: ROOM_CODE_ALPHABET, length: ROOM_CODE_LENGTH },
      async (candidate) => {
        const stub = env.ROOMS.getByName(candidate);
        return (await stub.init({ code: candidate, hostTokenHash, speed })) || false;
      },
    );
    count(env, "room_created");
    const body: CreateRoomResponse = { code, hostToken };
    return Response.json(body, { status: 201, headers: NO_STORE });
  } catch (cause) {
    if (cause instanceof RoomCodeExhaustedError) {
      logError("room_codes_exhausted");
      return error(503, "unavailable", "Couldn't find a free room code. Try again.");
    }
    throw cause;
  }
}

function isUpgrade(request: Request): boolean {
  return request.headers.get("Upgrade")?.toLowerCase() === "websocket";
}

/**
 * One of our pages asking about a room with a plain GET, to learn why its socket failed.
 * Browsers send no Origin on a same-origin GET, but do say where it came from.
 */
function isOwnProbe(request: Request): boolean {
  return (
    request.method === "GET" &&
    !isUpgrade(request) &&
    request.headers.get("Origin") === null &&
    request.headers.get("Sec-Fetch-Site") === "same-origin"
  );
}

/** Upgrades to the room's socket; without an upgrade, the room answers 404 or 426. */
async function connect(request: Request, env: Env, code: string): Promise<Response> {
  if (!ROOM_CODE_PATTERN.test(code)) return error(404, "notFound", "No game with that code.");
  if (!(await allowByBinding(env.CONNECT_LIMITER, clientIp(request)))) {
    return error(429, "rateLimited", "Too many connections from here. Try again in a minute.");
  }
  return env.ROOMS.getByName(code).fetch(request);
}

async function api(request: Request, env: Env, path: string): Promise<Response> {
  const socket = SOCKET_PATH.exec(path);
  const allowed =
    isAllowedOrigin(request.headers.get("Origin"), parseOriginList(env.ALLOWED_ORIGINS)) ||
    (socket !== null && isOwnProbe(request));
  if (!allowed) {
    return error(403, "forbidden", "This page can't start or join games.");
  }
  if (path === ROOMS) {
    if (request.method !== "POST") return error(405, "badRequest", "Use POST.");
    return createRoom(request, env);
  }
  if (socket?.[1] !== undefined) {
    if (request.method !== "GET") return error(405, "badRequest", "Use GET.");
    return connect(request, env, socket[1]);
  }
  return error(404, "notFound", "Not found.");
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === API || pathname.startsWith(`${API}/`)) return api(request, env, pathname);
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
