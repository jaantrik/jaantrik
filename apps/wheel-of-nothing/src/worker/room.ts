// One Durable Object per room. It owns the authoritative game state, talks to every device
// over hibernatable WebSockets and turns the engine's single `deadline` into the object's alarm.
//
// Rules this file keeps (plan 7.2, 7.3, 9, 10):
// - no setTimeout/setInterval: timers are alarms, and the alarm handler is idempotent;
// - one SQLite row holds the room, written only when something changed, before anything is sent;
// - tokens are stored as SHA-256 hashes and never appear in public state or logs;
// - a team is connected while any open socket is attached to it.

import {
  AlarmScheduler,
  attachmentAccessor,
  earliest,
  generateId,
  generateToken,
  hashToken,
  secureRandom,
  SocketRateLimiter,
  textFrame,
  timingSafeEqual,
  WindowLimiter,
} from "@jaantrik/room-kit";
import { DurableObject } from "cloudflare:workers";
import * as v from "valibot";
import { workerDeck } from "../content/deck.ts";
import { createGame, step, toPublicState } from "../engine/index.ts";
import type { GameEvent, GameState } from "../engine/index.ts";
import {
  CLOSE,
  HEARTBEAT_PING,
  HEARTBEAT_PONG,
  MAX_CLIENT_FRAME,
  parseClientMessage,
  STALE_SOCKET_MS,
  type ClientMessage,
  type ServerMessage,
} from "../protocol/messages.ts";
import type { Fx, HostSettings } from "../protocol/types.ts";
import type { Env } from "./env.ts";
import { count } from "./stats.ts";
import { errorName, logError } from "./log.ts";

/** A room ends after this long without a player or host action... */
export const IDLE_MS = 2 * 60 * 60 * 1000;
/** ...and never lives longer than this. */
export const MAX_AGE_MS = 12 * 60 * 60 * 1000;
/** Open sockets per room: 8 teams on a couple of devices each, the host and some slack. */
export const MAX_SOCKETS = 40;
/**
 * How many of those may be waiting to say hello. One more closes the oldest, so silent
 * connections can neither fill the room nor keep a new device out.
 */
export const MAX_PENDING_SOCKETS = 10;
/** A socket must say hello within this time. */
export const HELLO_TIMEOUT_MS = 15_000;

/** hello, join and reclaim attempts per IP per room (limits token and name guessing). */
const ATTEMPTS_PER_MINUTE = 30;
/** Per socket: a burst of 20 messages, then 5 a second. Real play needs far less. */
const SOCKET_BURST = 20;
const SOCKET_PER_SECOND = 5;

const RoomMeta = v.strictObject({
  v: v.literal(1),
  code: v.string(),
  hostTokenHash: v.string(),
  createdAt: v.number(),
  /** Last change caused by a person (not by a timer). */
  lastActiveAt: v.number(),
  /** teamId → SHA-256 of that team's token. */
  teamTokens: v.record(v.string(), v.string()),
});
type RoomMeta = v.InferOutput<typeof RoomMeta>;

const Attachment = v.strictObject({
  /** "pending" until a valid hello. */
  role: v.picklist(["pending", "host", "player"]),
  teamId: v.nullable(v.string()),
  ip: v.string(),
  connectedAt: v.number(),
  /** An open request to take over a team, waiting for the host. */
  reclaim: v.nullable(v.strictObject({ requestId: v.string(), teamId: v.string() })),
});
type Attachment = v.InferOutput<typeof Attachment>;

const attachments = attachmentAccessor((value): value is Attachment => v.is(Attachment, value));

/** Our own snapshots, written by this file; checked lightly when read back. */
function isGameState(value: unknown): value is GameState {
  return (
    typeof value === "object" &&
    value !== null &&
    "v" in value &&
    value.v === 1 &&
    "phase" in value &&
    "teams" in value &&
    Array.isArray(value.teams)
  );
}

const HOST_MESSAGES = new Set<ClientMessage["type"]>([
  "start",
  "playAgain",
  "skipTurn",
  "nextRound",
  "resetLobby",
  "removeTeam",
  "updateSettings",
  "resolveReclaim",
]);

type Hello = Extract<ClientMessage, { type: "hello" }>;
type ErrorCode = Extract<ServerMessage, { type: "error" }>["code"];

/** Drop keys whose value is undefined (exactOptionalPropertyTypes). */
function definedSettings(
  update: Partial<Record<keyof HostSettings, unknown>>,
): Partial<HostSettings> {
  const out: Partial<HostSettings> = {};
  const { clock, maxConsonantsPerTurn, trailingTeamStarts, totalRounds } = update;
  const { vowelCost, hintCost, minSolveBonus } = update;
  if (clock === "off" || clock === "relaxed" || clock === "normal") out.clock = clock;
  if (typeof maxConsonantsPerTurn === "number") out.maxConsonantsPerTurn = maxConsonantsPerTurn;
  if (typeof trailingTeamStarts === "boolean") out.trailingTeamStarts = trailingTeamStarts;
  if (typeof totalRounds === "number") out.totalRounds = totalRounds;
  if (typeof vowelCost === "number") out.vowelCost = vowelCost;
  if (typeof hintCost === "number") out.hintCost = hintCost;
  if (typeof minSolveBonus === "number") out.minSolveBonus = minSolveBonus;
  return out;
}

export interface InitOptions {
  code: string;
  hostTokenHash: string;
  /** Timer speed-up; the Worker only passes values above 1 when ALLOW_SPEED=1. */
  speed: number;
}

export class Room extends DurableObject<Env> {
  private meta: RoomMeta | null = null;
  private game: GameState | null = null;
  private readonly alarms: AlarmScheduler;
  private readonly socketLimiter = new SocketRateLimiter<WebSocket>({
    capacity: SOCKET_BURST,
    perSecond: SOCKET_PER_SECOND,
  });
  private readonly attemptLimiter = new WindowLimiter({
    limit: ATTEMPTS_PER_MINUTE,
    windowMs: 60_000,
  });
  /** Last message per socket. Lost on hibernation; the auto-response timestamp covers that. */
  private readonly lastSeen = new WeakMap<WebSocket, number>();

  // What the current event produced, sent by flush().
  private dirty = false;
  /** Already written, but not yet sent to everyone. */
  private unsent = false;
  private fx: Fx[] = [];
  private outbox: { ws: WebSocket; message: ServerMessage }[] = [];
  private wantsState = new Set<WebSocket>();

  /** SQL rows written by this instance, for the storage budget test. */
  private sqlRowsWritten = 0;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(HEARTBEAT_PING, HEARTBEAT_PONG));
    this.alarms = new AlarmScheduler(ctx.storage);
    this.load();
  }

  /** Rows written so far: SQL rows plus alarm changes (each setAlarm bills as one row). */
  get rowsWritten(): number {
    return this.sqlRowsWritten + this.alarms.writes;
  }

  /** The same, split by kind. */
  get writeCounts(): { sqlRows: number; alarmChanges: number } {
    return { sqlRows: this.sqlRowsWritten, alarmChanges: this.alarms.writes };
  }

  // ───────────────────────── storage ─────────────────────────

  private load(): void {
    let row: { meta: string; game: string } | undefined;
    try {
      row = this.ctx.storage.sql
        .exec<{ meta: string; game: string }>("SELECT meta, game FROM room WHERE id = 1")
        .toArray()[0];
    } catch {
      return; // no table: this room was never created (or has been deleted)
    }
    if (!row) return;
    const meta = v.safeParse(RoomMeta, JSON.parse(row.meta));
    const game: unknown = JSON.parse(row.game);
    if (meta.success && isGameState(game)) {
      this.meta = meta.output;
      this.game = game;
    } else {
      logError("room_unreadable");
    }
  }

  private persist(): void {
    if (!this.meta || !this.game) return;
    const cursor = this.ctx.storage.sql.exec(
      "UPDATE room SET meta = ?, game = ? WHERE id = 1",
      JSON.stringify(this.meta),
      JSON.stringify(this.game),
    );
    this.sqlRowsWritten += cursor.rowsWritten;
  }

  /** Write ahead of flush(), which then only has to send the new state. */
  private commit(): void {
    this.persist();
    this.dirty = false;
    this.unsent = true;
  }

  private expiresAt(meta: RoomMeta): number {
    return Math.min(meta.createdAt + MAX_AGE_MS, meta.lastActiveAt + IDLE_MS);
  }

  /** Called by the Worker right after it picks a code. False if the code is taken. */
  async init({ code, hostTokenHash, speed }: InitOptions): Promise<boolean> {
    if (this.meta) return false;
    const now = Date.now();
    const meta: RoomMeta = {
      v: 1,
      code,
      hostTokenHash,
      createdAt: now,
      lastActiveAt: now,
      teamTokens: {},
    };
    const game = createGame({ speed });
    const sql = this.ctx.storage.sql;
    sql.exec(
      "CREATE TABLE IF NOT EXISTS room (id INTEGER PRIMARY KEY, meta TEXT NOT NULL, game TEXT NOT NULL)",
    );
    const cursor = sql.exec(
      "INSERT INTO room (id, meta, game) VALUES (1, ?, ?)",
      JSON.stringify(meta),
      JSON.stringify(game),
    );
    this.sqlRowsWritten += cursor.rowsWritten;
    this.meta = meta;
    this.game = game;
    await this.alarms.ensure(this.expiresAt(meta));
    return true;
  }

  /**
   * Close every socket and delete everything this room stored. The room is only forgotten once
   * that worked, so if it fails, the retried alarm or the next request tries again.
   */
  private async endRoom(): Promise<void> {
    for (const ws of this.ctx.getWebSockets())
      this.close(ws, CLOSE.roomEnded, "This game has ended.");
    await this.ctx.storage.deleteAll();
    await this.alarms.clear();
    this.meta = null;
    this.game = null;
    this.dirty = false;
    this.unsent = false;
    this.fx = [];
    this.outbox = [];
    this.wantsState.clear();
  }

  // ───────────────────────── events in ─────────────────────────

  override async fetch(request: Request): Promise<Response> {
    if (!this.meta || !this.game) return Response.json(notFound(), { status: 404 });
    const now = Date.now();
    if (now >= this.expiresAt(this.meta)) {
      await this.endRoom();
      return Response.json(notFound(), { status: 404 });
    }
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return Response.json(
        { error: "badRequest", message: "Expected a WebSocket upgrade." },
        { status: 426 },
      );
    }
    this.sweep(now);
    this.makeRoomForPending();
    if (this.openSockets().length >= MAX_SOCKETS) {
      await this.flush(now);
      return Response.json(
        { error: "rateLimited", message: "This room has too many connections." },
        { status: 429 },
      );
    }
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server);
    attachments.set(server, {
      role: "pending",
      teamId: null,
      ip: request.headers.get("CF-Connecting-IP") ?? "unknown",
      connectedAt: now,
      reclaim: null,
    });
    await this.flush(now);
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const now = Date.now();
    const att = attachments.get(ws);
    if (!this.meta || !this.game || !att) {
      this.close(ws, CLOSE.roomEnded, "This game has ended.");
      return;
    }
    // The expiry alarm can run late; a message must not revive a room that is due to end.
    if (now >= this.expiresAt(this.meta)) return this.endRoom();
    if (!this.socketLimiter.take(ws, now)) {
      this.reject(ws, "rateLimited", "Too many messages.", CLOSE.rateLimited);
      return this.afterClose(ws, att, now);
    }
    const text = textFrame(message, MAX_CLIENT_FRAME);
    const msg = text === null ? null : parseClientMessage(text);
    if (!msg) {
      this.reject(ws, "badMessage", "Malformed or oversized message.", CLOSE.badMessage);
      return this.afterClose(ws, att, now);
    }
    this.lastSeen.set(ws, now);
    this.sweep(now);
    // The sweep may have just closed this socket (a hello that came too late).
    if (ws.readyState !== WebSocket.OPEN) return this.flush(now);

    if (att.role === "pending") {
      if (msg.type !== "hello") {
        this.reject(ws, "unauthorized", "Say hello first.", CLOSE.unauthorized);
        return this.afterClose(ws, att, now);
      }
      await this.hello(ws, att, msg, now);
    } else if (msg.type === "hello") {
      this.queue(ws, { type: "error", code: "badMessage", message: "Already connected." });
    } else if (HOST_MESSAGES.has(msg.type) !== (att.role === "host")) {
      const reason =
        att.role === "host" ? "The host screen can't play." : "Only the host can do that.";
      this.queue(ws, { type: "error", code: "unauthorized", message: reason });
    } else {
      await this.handle(ws, att, msg, now);
    }
    await this.flush(now);
  }

  override async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    // Finish the closing handshake; 1005 and 1006 only describe a close and can't be sent.
    this.close(ws, code === 1005 || code === 1006 ? 1000 : code, "Bye.");
    const att = attachments.get(ws);
    if (att) await this.afterClose(ws, att, Date.now());
  }

  override async webSocketError(ws: WebSocket, cause: unknown): Promise<void> {
    logError("socket_error", errorName(cause));
    const att = attachments.get(ws);
    if (att) await this.afterClose(ws, att, Date.now());
  }

  override async alarm(): Promise<void> {
    this.alarms.fired();
    if (!this.meta || !this.game) return;
    const now = Date.now();
    if (now >= this.expiresAt(this.meta)) return this.endRoom();
    this.sweep(now);
    // Idempotent: the engine only acts on a deadline that is due, so a retried or early alarm
    // changes nothing and writes nothing.
    this.apply({ type: "alarm" }, now, { byPerson: false });
    await this.flush(now);
  }

  // ───────────────────────── hello and identity ─────────────────────────

  private async hello(ws: WebSocket, att: Attachment, msg: Hello, now: number): Promise<void> {
    if (!this.attemptLimiter.take(att.ip, now)) {
      this.reject(ws, "rateLimited", "Too many attempts. Wait a minute.", CLOSE.rateLimited);
      return;
    }
    const hash = msg.token === undefined ? null : await hashToken(msg.token);
    const meta = this.meta;
    if (!meta) return;

    if (msg.role === "host") {
      if (hash === null || !timingSafeEqual(hash, meta.hostTokenHash)) {
        this.reject(ws, "unauthorized", "This host link isn't valid.", CLOSE.unauthorized);
        return;
      }
      for (const other of this.openSockets(ws)) {
        if (other.att.role === "host") {
          this.replace(other.ws, "The host screen was opened somewhere else.");
        }
      }
      attachments.set(ws, { ...att, role: "host" });
      this.queue(ws, { type: "welcome", role: "host", code: meta.code, teamId: null });
      this.wantsState.add(ws);
      for (const other of this.openSockets(ws)) {
        if (other.att.reclaim) this.queue(ws, this.reclaimRequest(other.att.reclaim));
      }
      return;
    }

    const teamId = hash === null ? null : this.teamForTokenHash(hash);
    if (teamId) {
      const name = this.teamName(teamId);
      for (const other of this.openSockets(ws)) {
        if (other.att.teamId === teamId) {
          this.replace(other.ws, `${name} was opened on another device.`);
        }
      }
    }
    attachments.set(ws, { ...att, role: "player", teamId });
    this.queue(ws, { type: "welcome", role: "player", code: meta.code, teamId });
    this.queue(ws, { type: "you", teamId });
    this.wantsState.add(ws);
    this.syncConnections(now);
  }

  private teamForTokenHash(hash: string): string | null {
    if (!this.meta || !this.game) return null;
    let found: string | null = null;
    // Compare against every team (no early exit), each in constant time.
    for (const [teamId, stored] of Object.entries(this.meta.teamTokens)) {
      if (timingSafeEqual(hash, stored)) found = teamId;
    }
    return found && this.game.teams.some((t) => t.id === found) ? found : null;
  }

  private teamName(teamId: string): string {
    return this.game?.teams.find((t) => t.id === teamId)?.name ?? "This team";
  }

  // ───────────────────────── messages ─────────────────────────

  private async handle(
    ws: WebSocket,
    att: Attachment,
    msg: Exclude<ClientMessage, Hello>,
    now: number,
  ): Promise<void> {
    switch (msg.type) {
      case "join":
        return this.join(ws, att, msg.teamName, now);
      case "reclaim":
        return this.requestReclaim(ws, att, msg.teamId, now);
      case "resolveReclaim":
        return this.resolveReclaim(ws, msg.requestId, msg.approve, now);
      case "release":
        return this.release(ws, att, now);
      case "start":
      case "playAgain":
      case "skipTurn":
      case "nextRound":
      case "resetLobby":
        this.apply({ type: msg.type }, now, { from: ws });
        return;
      case "removeTeam":
        this.apply({ type: "removeTeam", teamId: msg.teamId }, now, {
          from: ws,
          removedText: "The host removed your team.",
        });
        return;
      case "updateSettings":
        this.apply({ type: "updateSettings", settings: definedSettings(msg.settings) }, now, {
          from: ws,
        });
        return;
      case "consonant":
      case "vowel":
      case "solve":
      case "spin":
      case "buyVowelStart":
      case "hint":
      case "solveStart":
      case "cancel":
      case "pass": {
        if (!att.teamId) {
          this.queue(ws, { type: "toast", text: "Join a team first." });
          return;
        }
        const teamId = att.teamId;
        const event: GameEvent =
          msg.type === "consonant" || msg.type === "vowel"
            ? { type: msg.type, teamId, letter: msg.letter }
            : msg.type === "solve"
              ? { type: "solve", teamId, guess: msg.guess }
              : { type: msg.type, teamId };
        this.apply(event, now, { from: ws });
        return;
      }
    }
  }

  private async join(ws: WebSocket, att: Attachment, teamName: string, now: number): Promise<void> {
    if (att.teamId) {
      this.queue(ws, { type: "toast", text: "This device already has a team." });
      return;
    }
    if (!this.attemptLimiter.take(att.ip, now)) {
      this.queue(ws, {
        type: "error",
        code: "rateLimited",
        message: "Too many attempts. Wait a minute.",
      });
      return;
    }
    // Hash first: nothing below awaits, so the state can't change underneath.
    const token = generateToken();
    const tokenHash = await hashToken(token);
    const { game, meta } = this;
    if (!game || !meta) return;
    const before = { game, meta: { ...meta, teamTokens: { ...meta.teamTokens } } };
    const reply = this.apply({ type: "addTeam", name: teamName }, now, { from: ws });
    if (reply?.type !== "teamAdded" || !this.meta) return;
    this.meta.teamTokens[reply.teamId] = tokenHash;
    this.dirty = true;
    // Store the team before this socket gets it: if the write fails, it can simply join again.
    try {
      this.commit();
    } catch (cause) {
      this.game = before.game;
      this.meta = before.meta;
      this.dirty = false;
      this.fx = [];
      throw cause;
    }
    if (att.reclaim) this.toHosts({ type: "reclaimCleared", requestId: att.reclaim.requestId });
    const current = attachments.get(ws);
    if (current) attachments.set(ws, { ...current, teamId: reply.teamId, reclaim: null });
    this.queue(ws, { type: "you", teamId: reply.teamId, token });
  }

  private reclaimRequest(reclaim: { requestId: string; teamId: string }): ServerMessage {
    return {
      type: "reclaimRequest",
      requestId: reclaim.requestId,
      teamId: reclaim.teamId,
      teamName: this.teamName(reclaim.teamId),
    };
  }

  private toHosts(message: ServerMessage): void {
    for (const { ws, att } of this.openSockets()) if (att.role === "host") this.queue(ws, message);
  }

  private requestReclaim(ws: WebSocket, att: Attachment, teamId: string, now: number): void {
    if (att.teamId) {
      const text =
        att.teamId === teamId ? "This device already has that team." : "Leave your team first.";
      this.queue(ws, { type: "toast", text });
      return;
    }
    if (!this.game?.teams.some((t) => t.id === teamId)) {
      this.queue(ws, { type: "toast", text: "Unknown team." });
      return;
    }
    if (!this.attemptLimiter.take(att.ip, now)) {
      this.queue(ws, {
        type: "error",
        code: "rateLimited",
        message: "Too many attempts. Wait a minute.",
      });
      return;
    }
    if (att.reclaim) this.toHosts({ type: "reclaimCleared", requestId: att.reclaim.requestId });
    const reclaim = { requestId: generateId(), teamId };
    attachments.set(ws, { ...att, reclaim });
    // No reply to the asker: its screen already says so, and takes any toast as the answer.
    this.toHosts(this.reclaimRequest(reclaim));
  }

  private async resolveReclaim(
    host: WebSocket,
    requestId: string,
    approve: boolean,
    now: number,
  ): Promise<void> {
    const token = approve ? generateToken() : null;
    const tokenHash = token === null ? null : await hashToken(token);
    const asker = this.openSockets().find((s) => s.att.reclaim?.requestId === requestId);
    if (!asker?.att.reclaim || !this.meta) {
      this.queue(host, { type: "reclaimCleared", requestId });
      return;
    }
    const { teamId } = asker.att.reclaim;
    const exists = this.game?.teams.some((t) => t.id === teamId) ?? false;
    if (!token || !tokenHash || !exists) {
      this.toHosts({ type: "reclaimCleared", requestId });
      attachments.set(asker.ws, { ...asker.att, reclaim: null });
      const text = exists ? "The host said no." : "That team is gone.";
      this.queue(asker.ws, { type: "toast", text });
      return;
    }
    // The new token replaces the old one, so the old device can't come back with it. Store it
    // before any socket changes hands: if the write fails, the old phone keeps the team.
    const { meta } = this;
    this.meta = {
      ...meta,
      lastActiveAt: now,
      teamTokens: { ...meta.teamTokens, [teamId]: tokenHash },
    };
    try {
      this.commit();
    } catch (cause) {
      this.meta = meta;
      throw cause;
    }
    this.toHosts({ type: "reclaimCleared", requestId });
    const name = this.teamName(teamId);
    for (const other of this.openSockets(asker.ws)) {
      if (other.att.teamId === teamId) this.replace(other.ws, `Another phone took over ${name}.`);
    }
    attachments.set(asker.ws, { ...asker.att, teamId, reclaim: null });
    // Sent now: the token is stored, and a later failed write must not lose it.
    this.send(asker.ws, { type: "you", teamId, token });
    this.syncConnections(now);
  }

  // ───────────────────────── engine ─────────────────────────

  /**
   * Run one engine event. Changes are kept in memory and written once by flush().
   * Returns the engine's reply (also sent to `from` when it is a toast).
   */
  private apply(
    event: GameEvent,
    now: number,
    options: { from?: WebSocket; byPerson?: boolean; removedText?: string } = {},
  ): ReturnType<typeof step>["reply"] {
    if (!this.game || !this.meta) return null;
    const result = step(this.game, event, { now, rng: secureRandom, deck: workerDeck() });
    if (result.changed) {
      this.game = result.state;
      this.dirty = true;
      if (options.byPerson ?? true) this.meta.lastActiveAt = now;
    }
    this.fx.push(...result.fx);
    if (result.reply?.type === "toast" && options.from) {
      this.queue(options.from, { type: "toast", text: result.reply.text });
    }
    this.reconcileTeams(options.removedText);
    return result.reply;
  }

  /**
   * The device lets go of its team. In the lobby the team disappears; mid-game it keeps its slot,
   * score and token, and just goes offline (plan 5.7).
   */
  private release(ws: WebSocket, att: Attachment, now: number): void {
    const teamId = att.teamId;
    if (!teamId) return;
    for (const other of this.openSockets()) {
      if (other.att.teamId !== teamId) continue;
      attachments.set(other.ws, { ...other.att, teamId: null });
      this.queue(other.ws, { type: "you", teamId: null });
    }
    this.apply({ type: "leaveTeam", teamId }, now, { from: ws });
  }

  /** Forget tokens, sockets and reclaim requests of teams the engine no longer has. */
  private reconcileTeams(removedText?: string): void {
    if (!this.game || !this.meta) return;
    const ids = new Set(this.game.teams.map((t) => t.id));
    for (const teamId of Object.keys(this.meta.teamTokens)) {
      if (!ids.has(teamId)) {
        delete this.meta.teamTokens[teamId];
        this.dirty = true;
      }
    }
    for (const { ws, att } of this.openSockets()) {
      const lostTeam = att.teamId !== null && !ids.has(att.teamId);
      const lostReclaim = att.reclaim !== null && !ids.has(att.reclaim.teamId);
      if (!lostTeam && !lostReclaim) continue;
      attachments.set(ws, {
        ...att,
        teamId: lostTeam ? null : att.teamId,
        reclaim: lostReclaim ? null : att.reclaim,
      });
      if (lostTeam) {
        this.queue(ws, { type: "you", teamId: null });
        if (removedText) this.queue(ws, { type: "toast", text: removedText });
      }
      if (att.reclaim && lostReclaim) {
        this.toHosts({ type: "reclaimCleared", requestId: att.reclaim.requestId });
      }
    }
  }

  /** Tell the engine which teams have an open socket. */
  private syncConnections(now: number, except?: WebSocket): void {
    if (!this.game) return;
    const online = new Set<string>();
    for (const { att } of this.openSockets(except)) if (att.teamId) online.add(att.teamId);
    for (const team of this.game.teams) {
      const connected = online.has(team.id);
      if (team.connected !== connected) {
        const type = connected ? "connected" : "disconnected";
        // Coming back counts as activity; dropping off doesn't keep a room alive.
        this.apply({ type, teamId: team.id }, now, { byPerson: connected });
      }
    }
  }

  /** Count games starting and finishing, as the engine's effects announce them. */
  private countGames(fx: readonly Fx[]): void {
    for (const f of fx) {
      if (f.type === "newRound" && f.round === 1) {
        count(this.env, "game_started", { teams: this.game?.gameTeamIds.length ?? 0 });
      } else if (f.type === "gameOver") {
        count(this.env, "game_finished", { teams: f.teams, rounds: f.rounds });
      }
    }
  }

  // ───────────────────────── sockets ─────────────────────────

  private openSockets(except?: WebSocket): { ws: WebSocket; att: Attachment }[] {
    const out: { ws: WebSocket; att: Attachment }[] = [];
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except || ws.readyState !== WebSocket.OPEN) continue;
      const att = attachments.get(ws);
      if (att) out.push({ ws, att });
    }
    return out;
  }

  /**
   * Close sockets that stopped answering (half-open: a phone asleep or out of range) and those
   * that never said hello, then bring team connection flags up to date.
   */
  private sweep(now: number): void {
    for (const { ws, att } of this.openSockets()) {
      if (att.role === "pending") {
        if (now - att.connectedAt > HELLO_TIMEOUT_MS)
          this.close(ws, CLOSE.unauthorized, "No hello.");
        continue;
      }
      const ping = this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0;
      const seen = Math.max(att.connectedAt, ping, this.lastSeen.get(ws) ?? 0);
      if (now - seen > STALE_SOCKET_MS) this.close(ws, CLOSE.stale, "No heartbeat.");
    }
    this.syncConnections(now);
  }

  /** Close the longest-waiting silent sockets, leaving room for one more. */
  private makeRoomForPending(): void {
    const pending = this.openSockets()
      .filter(({ att }) => att.role === "pending")
      .toSorted((a, b) => a.att.connectedAt - b.att.connectedAt);
    const excess = Math.max(0, pending.length - MAX_PENDING_SOCKETS + 1);
    for (const { ws } of pending.slice(0, excess)) {
      this.close(ws, CLOSE.rateLimited, "Too many connections waiting.");
    }
  }

  /** A newer device took this one's place: tell it, then close it. */
  private replace(ws: WebSocket, text: string): void {
    const att = attachments.get(ws);
    if (att) attachments.set(ws, { ...att, teamId: null, reclaim: null });
    this.send(ws, { type: "toast", text });
    this.close(ws, CLOSE.replaced, "Replaced by another device.");
  }

  private reject(ws: WebSocket, code: ErrorCode, message: string, closeCode: number): void {
    this.send(ws, { type: "error", code, message });
    this.close(ws, closeCode, message);
  }

  private close(ws: WebSocket, code: number, reason: string): void {
    try {
      ws.close(code, reason);
    } catch {
      // Already closed.
    }
  }

  private async afterClose(ws: WebSocket, att: Attachment, now: number): Promise<void> {
    if (!this.meta || !this.game) return;
    if (att.reclaim) this.toHosts({ type: "reclaimCleared", requestId: att.reclaim.requestId });
    this.syncConnections(now, ws);
    await this.flush(now);
  }

  // ───────────────────────── events out ─────────────────────────

  private queue(ws: WebSocket, message: ServerMessage): void {
    this.outbox.push({ ws, message });
  }

  private send(ws: WebSocket, message: ServerMessage | string): void {
    try {
      ws.send(typeof message === "string" ? message : JSON.stringify(message));
    } catch {
      // The socket closed meanwhile; its close handler cleans up.
    }
  }

  /**
   * Write what changed (one row), then send: direct replies, state, effects. Then make sure the
   * alarm covers the next game timer and the room's expiry.
   */
  private async flush(now: number): Promise<void> {
    const { dirty, unsent, fx, outbox, wantsState } = this;
    this.dirty = false;
    this.unsent = false;
    this.fx = [];
    this.outbox = [];
    this.wantsState = new Set();
    if (!this.meta || !this.game) return;
    if (dirty) this.persist();
    // After the write, so an event whose write failed and is retried isn't counted twice.
    this.countGames(fx);

    for (const { ws, message } of outbox) this.send(ws, message);

    const audience = this.openSockets().filter(({ att }) => att.role !== "pending");
    const targets = dirty || unsent ? audience : audience.filter(({ ws }) => wantsState.has(ws));
    if (targets.length) {
      const state = JSON.stringify({ type: "state", state: toPublicState(this.game, now) });
      for (const { ws } of targets) this.send(ws, state);
    }
    if (fx.length) {
      const frames = fx.map((f) => JSON.stringify({ type: "fx", fx: f }));
      for (const { ws } of audience) for (const frame of frames) this.send(ws, frame);
    }

    await this.alarms.ensure(earliest(this.game.deadline?.at, this.expiresAt(this.meta)));
  }
}

function notFound(): { error: "notFound"; message: string } {
  return { error: "notFound", message: "No game with that code." };
}
