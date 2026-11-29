// ──────────────────────────────────────────────────────────────────────────────
//  DEV-ONLY MOCK ROOM SERVER. Not part of the production build or deploy.
//
//  A small Node stand-in for the real room (Cloudflare Worker + Durable Object) so
//  the host screen and phones can be built and tested before that server exists.
//  It speaks the same wire protocol (src/protocol/messages.ts) and runs the real
//  engine with the public sample deck. Everything lives in memory.
//
//  Deliberately missing: Turnstile verification (any token is accepted), origin
//  checks, rate limits, persistence and room expiry.
//
//  Usage: pnpm mock-server [--port 8787] [--speed 1]
//    --speed N divides every game timer (spin, pauses, turn clock) by N.
// ──────────────────────────────────────────────────────────────────────────────

import { randomBytes, randomInt } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { parseArgs } from "node:util";
import type * as v from "valibot";
import { WebSocketServer, type WebSocket } from "ws";
import { sampleDeck } from "../src/content/puzzles.ts";
import { createGame, step, toPublicState } from "../src/engine/index.ts";
import type { GameEvent, GameState, Puzzle } from "../src/engine/types.ts";
import type { HostSettings } from "../src/protocol/types.ts";
import {
  CLOSE,
  type HostSettingsUpdate,
  MAX_CLIENT_FRAME,
  parseClientMessage,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  type ClientMessage,
  type ServerMessage,
} from "../src/protocol/messages.ts";

const { values: args } = parseArgs({
  options: {
    port: { type: "string", default: process.env["MOCK_PORT"] ?? "8787" },
    speed: { type: "string", default: process.env["MOCK_SPEED"] ?? "1" },
  },
});
const PORT = Number(args.port);
const SPEED = Math.max(1, Number(args.speed) || 1);
const API = "/games/wheel-of-nothing/api/rooms";
const DECK: readonly Puzzle[] = sampleDeck();

interface Peer {
  ws: WebSocket;
  role: "host" | "player" | null;
  teamId: string | null;
}

interface Room {
  code: string;
  hostToken: string;
  game: GameState;
  peers: Set<Peer>;
  /** teamId → the token of the device that controls it. */
  teamTokens: Map<string, string>;
  reclaims: Map<string, { teamId: string; peer: Peer }>;
  timer: NodeJS.Timeout | null;
  /** Test hook: timers don't fire while frozen (holds a screen for layout checks). */
  frozen: boolean;
}

const rooms = new Map<string, Room>();
const token = () => randomBytes(24).toString("base64url");

function newCode(): string {
  for (;;) {
    let code = "";
    for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
      code += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)];
    }
    if (!rooms.has(code)) return code;
  }
}

function sendTo(peer: Peer, message: ServerMessage): void {
  if (peer.ws.readyState === peer.ws.OPEN) peer.ws.send(JSON.stringify(message));
}

function broadcast(room: Room, message: ServerMessage): void {
  for (const p of room.peers) if (p.role) sendTo(p, message);
}

function sendState(room: Room, only?: Peer): void {
  const message: ServerMessage = { type: "state", state: toPublicState(room.game, Date.now()) };
  if (only) sendTo(only, message);
  else broadcast(room, message);
}

/** Run one engine event, then publish state and effects and re-arm the timer. */
function apply(room: Room, event: GameEvent): ReturnType<typeof step> {
  const result = step(room.game, event, { now: Date.now(), rng: Math.random, deck: DECK });
  room.game = result.state;
  forgetMissingTeams(room);
  if (result.changed) sendState(room);
  for (const fx of result.fx) broadcast(room, { type: "fx", fx });
  armTimer(room);
  return result;
}

function armTimer(room: Room): void {
  if (room.timer) clearTimeout(room.timer);
  room.timer = null;
  const d = room.game.deadline;
  if (!d || room.frozen) return;
  room.timer = setTimeout(() => apply(room, { type: "alarm" }), Math.max(0, d.at - Date.now()));
}

/** Detach devices whose team no longer exists (removed by the host, freed by a lobby reset). */
function forgetMissingTeams(room: Room): void {
  const alive = new Set(room.game.teams.map((t) => t.id));
  for (const id of room.teamTokens.keys()) if (!alive.has(id)) room.teamTokens.delete(id);
  for (const p of room.peers) {
    if (p.teamId && !alive.has(p.teamId)) {
      p.teamId = null;
      sendTo(p, { type: "you", teamId: null });
      sendTo(p, { type: "toast", text: "Your team was removed. Join again with a name." });
    }
  }
}

function peersOnTeam(room: Room, teamId: string, except?: Peer): Peer[] {
  return [...room.peers].filter((p) => p.teamId === teamId && p !== except);
}

/** Point a device at a team, closing any other device that held it (it gets "replaced"). */
function attach(room: Room, peer: Peer, teamId: string): void {
  for (const other of peersOnTeam(room, teamId, peer)) {
    other.teamId = null;
    other.ws.close(CLOSE.replaced, "Another device took over this team");
  }
  peer.teamId = teamId;
  apply(room, { type: "connected", teamId });
}

function teamName(room: Room, teamId: string): string {
  return room.game.teams.find((t) => t.id === teamId)?.name ?? "that team";
}

// ── messages ──

function onHello(room: Room, peer: Peer, m: Extract<ClientMessage, { type: "hello" }>): void {
  if (m.role === "host") {
    if (m.token !== room.hostToken) {
      peer.ws.close(CLOSE.unauthorized, "Not the host");
      return;
    }
    for (const other of room.peers) {
      if (other !== peer && other.role === "host") {
        other.role = null;
        other.ws.close(CLOSE.replaced, "The host screen was opened somewhere else");
      }
    }
    peer.role = "host";
    sendTo(peer, { type: "welcome", role: "host", code: room.code, teamId: null });
    sendState(room, peer);
    for (const [requestId, r] of room.reclaims) {
      sendTo(peer, {
        type: "reclaimRequest",
        requestId,
        teamId: r.teamId,
        teamName: teamName(room, r.teamId),
      });
    }
    return;
  }
  peer.role = "player";
  const teamId =
    m.token === undefined
      ? null
      : ([...room.teamTokens].find(([, t]) => t === m.token)?.[0] ?? null);
  sendTo(peer, { type: "welcome", role: "player", code: room.code, teamId });
  sendTo(peer, { type: "you", teamId });
  sendState(room, peer);
  if (teamId) attach(room, peer, teamId);
}

function onMessage(room: Room, peer: Peer, m: ClientMessage): void {
  if (m.type === "hello") return; // only the first one counts
  if (!peer.role) return;

  const hostOnly = [
    "start",
    "playAgain",
    "skipTurn",
    "nextRound",
    "resetLobby",
    "removeTeam",
    "updateSettings",
    "resolveReclaim",
  ];
  if (hostOnly.includes(m.type) && peer.role !== "host") {
    sendTo(peer, { type: "error", code: "unauthorized", message: "Only the host can do that." });
    return;
  }

  switch (m.type) {
    case "start":
    case "playAgain":
    case "skipTurn":
    case "nextRound":
    case "resetLobby":
      apply(room, { type: m.type });
      return;
    case "removeTeam":
      apply(room, { type: "removeTeam", teamId: m.teamId });
      return;
    case "updateSettings":
      apply(room, { type: "updateSettings", settings: settingsUpdate(m.settings) });
      return;
    case "resolveReclaim":
      resolveReclaim(room, m.requestId, m.approve);
      return;

    case "join": {
      if (peer.teamId) {
        sendTo(peer, { type: "toast", text: "This phone already has a team." });
        return;
      }
      const r = apply(room, { type: "addTeam", name: m.teamName });
      if (r.reply?.type === "teamAdded") {
        const t = token();
        room.teamTokens.set(r.reply.teamId, t);
        peer.teamId = r.reply.teamId;
        withdrawReclaims(room, peer);
        sendTo(peer, { type: "you", teamId: r.reply.teamId, token: t });
      } else if (r.reply?.type === "toast") {
        sendTo(peer, { type: "toast", text: r.reply.text });
      }
      return;
    }
    case "reclaim": {
      if (!room.game.teams.some((t) => t.id === m.teamId)) {
        sendTo(peer, { type: "toast", text: "That team is gone." });
        return;
      }
      const hosts = [...room.peers].filter((p) => p.role === "host");
      if (!hosts.length) {
        sendTo(peer, { type: "toast", text: "The host screen isn't connected right now." });
        return;
      }
      const requestId = randomBytes(6).toString("hex");
      room.reclaims.set(requestId, { teamId: m.teamId, peer });
      for (const h of hosts) {
        sendTo(h, {
          type: "reclaimRequest",
          requestId,
          teamId: m.teamId,
          teamName: teamName(room, m.teamId),
        });
      }
      return;
    }
    case "release": {
      const teamId = peer.teamId;
      if (!teamId) return;
      peer.teamId = null;
      apply(room, { type: "leaveTeam", teamId });
      if (!room.game.teams.some((t) => t.id === teamId)) room.teamTokens.delete(teamId);
      sendTo(peer, { type: "you", teamId: null });
      return;
    }

    default: {
      // Game actions: only for the team this device controls.
      const teamId = peer.teamId;
      if (!teamId) return;
      apply(room, { ...m, teamId });
    }
  }
}

function resolveReclaim(room: Room, requestId: string, approve: boolean): void {
  const r = room.reclaims.get(requestId);
  if (!r) return;
  room.reclaims.delete(requestId);
  broadcast(room, { type: "reclaimCleared", requestId });
  if (!approve) {
    sendTo(r.peer, { type: "toast", text: "The host didn't approve that." });
    return;
  }
  if (!room.game.teams.some((t) => t.id === r.teamId) || !room.peers.has(r.peer)) return;
  const t = token();
  room.teamTokens.set(r.teamId, t);
  sendTo(r.peer, { type: "you", teamId: r.teamId, token: t });
  attach(room, r.peer, r.teamId);
}

/** Drop absent fields (the engine's settings type has no `undefined` values). */
function settingsUpdate(u: v.InferOutput<typeof HostSettingsUpdate>): Partial<HostSettings> {
  const out: Partial<HostSettings> = {};
  if (u.clock !== undefined) out.clock = u.clock;
  if (u.maxConsonantsPerTurn !== undefined) out.maxConsonantsPerTurn = u.maxConsonantsPerTurn;
  if (u.trailingTeamStarts !== undefined) out.trailingTeamStarts = u.trailingTeamStarts;
  if (u.totalRounds !== undefined) out.totalRounds = u.totalRounds;
  if (u.vowelCost !== undefined) out.vowelCost = u.vowelCost;
  if (u.hintCost !== undefined) out.hintCost = u.hintCost;
  if (u.minSolveBonus !== undefined) out.minSolveBonus = u.minSolveBonus;
  return out;
}

/** Drop a device's pending takeover requests: it left, or joined a team of its own. */
function withdrawReclaims(room: Room, peer: Peer): void {
  for (const [id, r] of room.reclaims) {
    if (r.peer === peer) {
      room.reclaims.delete(id);
      broadcast(room, { type: "reclaimCleared", requestId: id });
    }
  }
}

function onClose(room: Room, peer: Peer): void {
  room.peers.delete(peer);
  withdrawReclaims(room, peer);
  const teamId = peer.teamId;
  if (teamId && peersOnTeam(room, teamId).length === 0)
    apply(room, { type: "disconnected", teamId });
}

// ── HTTP + upgrade ──

function cors(res: ServerResponse): void {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "content-type");
}

function json(res: ServerResponse, status: number, body: unknown): void {
  cors(res);
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

function roomFromPath(url: string | undefined): { code: string; room: Room | undefined } | null {
  const match = /^\/games\/wheel-of-nothing\/api\/rooms\/([A-Z0-9]+)\/ws\/?(?:\?.*)?$/.exec(
    url ?? "",
  );
  if (!match?.[1]) return null;
  return { code: match[1], room: rooms.get(match[1]) };
}

async function readBody(req: IncomingMessage): Promise<string> {
  let body = "";
  for await (const chunk of req) {
    body += String(chunk);
    if (body.length > 4096) break;
  }
  return body;
}

const server = createServer((req, res) => {
  void (async () => {
    if (req.method === "OPTIONS") {
      cors(res);
      res.writeHead(204).end();
      return;
    }
    if (req.method === "POST" && (req.url === API || req.url === `${API}/`)) {
      await readBody(req); // Turnstile token ignored: this is the mock.
      const code = newCode();
      const room: Room = {
        code,
        hostToken: token(),
        game: createGame({ speed: SPEED }),
        peers: new Set(),
        teamTokens: new Map(),
        reclaims: new Map(),
        timer: null,
        frozen: false,
      };
      rooms.set(code, room);
      console.log(`[mock] room ${code} created`);
      json(res, 201, { code, hostToken: room.hostToken });
      return;
    }
    if (req.method === "GET" && req.url === "/__mock/health") {
      json(res, 200, { ok: true });
      return;
    }
    // Test helpers: hold or release a room's timers (e.g. keep the round-over screen up).
    const hold = /^\/__mock\/rooms\/([A-Z0-9]+)\/(freeze|unfreeze)$/.exec(req.url ?? "");
    if (req.method === "POST" && hold?.[1]) {
      const room = rooms.get(hold[1]);
      if (room) {
        room.frozen = hold[2] === "freeze";
        armTimer(room);
      }
      json(res, room ? 200 : 404, { ok: !!room });
      return;
    }
    // Dev helper: end a room as if it expired (exercises the "game has ended" screen).
    const end = /^\/__mock\/rooms\/([A-Z0-9]+)\/end$/.exec(req.url ?? "");
    if (req.method === "POST" && end?.[1]) {
      const room = rooms.get(end[1]);
      if (room) {
        rooms.delete(room.code);
        if (room.timer) clearTimeout(room.timer);
        for (const p of room.peers) p.ws.close(CLOSE.roomEnded, "Room ended");
      }
      json(res, room ? 200 : 404, { ok: !!room });
      return;
    }
    const target = roomFromPath(req.url);
    if (target) {
      json(res, target.room ? 426 : 404, { error: target.room ? "upgrade required" : "not found" });
      return;
    }
    json(res, 404, { error: "not found" });
  })();
});

const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_CLIENT_FRAME });

server.on("upgrade", (req, socket, head) => {
  const target = roomFromPath(req.url);
  const room = target?.room;
  if (!room) {
    socket.end("HTTP/1.1 404 Not Found\r\n\r\n");
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    const peer: Peer = { ws, role: null, teamId: null };
    room.peers.add(peer);
    ws.on("message", (data, isBinary) => {
      const raw = !isBinary && Buffer.isBuffer(data) ? data.toString("utf8") : "";
      if (raw === "ping") {
        ws.send("pong");
        return;
      }
      const m = parseClientMessage(raw);
      if (!m) {
        ws.close(CLOSE.badMessage, "Bad message");
        return;
      }
      if (!peer.role && m.type !== "hello") {
        ws.close(CLOSE.badMessage, "Say hello first");
        return;
      }
      if (!peer.role && m.type === "hello") onHello(room, peer, m);
      else onMessage(room, peer, m);
    });
    // An oversized frame is reported as an error before the socket closes; unhandled, it
    // would end the process. Cleanup happens on "close".
    ws.on("error", (error) => console.warn(`[mock] socket error: ${error.message}`));
    ws.on("close", () => onClose(room, peer));
  });
});

server.listen(PORT, () => {
  console.log(`[mock] DEV-ONLY room server on http://localhost:${PORT}${API} (speed ×${SPEED})`);
});
