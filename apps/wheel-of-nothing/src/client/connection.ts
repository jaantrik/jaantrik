// One live connection to a room over a native WebSocket.
//
// - The first frame on every socket is `hello` (the server rejects anything else first).
// - Lost connections retry with jittered exponential backoff; wake() retries right away
//   (page visible again, network back online).
// - A "ping" text frame every PING_INTERVAL_MS keeps the team online: the room closes
//   sockets it hasn't heard from, and answers "pong" without waking up. Silence for too
//   long means a half-open socket, so the connection is replaced.
// - Close codes from the room (protocol CLOSE) end the retry loop where retrying can't help.
//
// No React and no DOM globals here: timers and the socket factory are injectable, so the
// unit tests drive it with a fake socket and fake time.

import {
  CLOSE,
  HEARTBEAT_PING,
  PING_INTERVAL_MS,
  type ClientMessage,
  type ServerMessage,
} from "../protocol/messages.ts";
import { parseServerMessage } from "./server-message.ts";

export type ConnectionStatus =
  /** First attempt in progress. */
  | "connecting"
  /** Socket open and `hello` sent. */
  | "open"
  /** Lost the connection; retrying. */
  | "reconnecting"
  /** The room expired or was deleted (close 4000). */
  | "ended"
  /** No room with this code (the endpoint answered 404). */
  | "notFound"
  /** The server rejected our credentials (close 4001). */
  | "unauthorized"
  /** Another device took over this seat (close 4002). */
  | "replaced"
  /** stop() was called. */
  | "stopped";

/** Statuses after which the connection stays down until restart(). */
export const TERMINAL_STATUSES: ReadonlySet<ConnectionStatus> = new Set([
  "ended",
  "notFound",
  "unauthorized",
  "replaced",
  "stopped",
]);

/** The parts of a WebSocket the connection uses. */
export interface SocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

export interface SocketHandlers {
  open: () => void;
  message: (data: unknown) => void;
  close: (code: number) => void;
}

/** What a failed connection attempt revealed about the room. */
export type ProbeResult = "missing" | "unknown";

/** Cancels a scheduled timer. */
export type Cancel = () => void;

export interface ConnectionDeps {
  createSocket: (url: string, on: SocketHandlers) => SocketLike;
  setTimeout: (fn: () => void, ms: number) => Cancel;
  setInterval: (fn: () => void, ms: number) => Cancel;
  now: () => number;
  random: () => number;
  /** Asked after an attempt fails before opening, to tell "no such room" from a network blip. */
  probe: (() => Promise<ProbeResult>) | null;
}

export interface ConnectionOptions {
  url: string;
  /** Built at every (re)connect, so it always carries the latest token. */
  hello: () => ClientMessage;
  onMessage: (message: ServerMessage) => void;
  onStatus: (status: ConnectionStatus) => void;
  deps?: Partial<ConnectionDeps>;
}

/** No frame at all (not even "pong") for this long means the socket is dead. */
export const SILENCE_LIMIT_MS = 25_000;
export const BACKOFF_BASE_MS = 500;
export const BACKOFF_MAX_MS = 10_000;
export const RATE_LIMITED_DELAY_MS = 15_000;

const OPEN = 1;

function browserSocket(url: string, on: SocketHandlers): SocketLike {
  const ws = new WebSocket(url);
  ws.addEventListener("open", () => on.open());
  ws.addEventListener("message", (ev) => on.message(ev.data));
  // An "error" event is always followed by "close", which decides what to do.
  ws.addEventListener("close", (ev) => on.close(ev.code));
  return ws;
}

function browserDeps(): ConnectionDeps {
  return {
    createSocket: browserSocket,
    setTimeout: (fn, ms) => {
      const h = globalThis.setTimeout(fn, ms);
      return () => globalThis.clearTimeout(h);
    },
    setInterval: (fn, ms) => {
      const h = globalThis.setInterval(fn, ms);
      return () => globalThis.clearInterval(h);
    },
    now: () => Date.now(),
    random: () => Math.random(),
    probe: null,
  };
}

/** Delay before retry number `attempt` (0-based): 0.5 s, 1 s, 2 s … capped at 10 s, ±25 %. */
export function backoffDelay(attempt: number, random: () => number): number {
  const base = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** attempt);
  return Math.round(base * (0.75 + random() * 0.5));
}

export class RoomConnection {
  private readonly deps: ConnectionDeps;
  private socket: SocketLike | null = null;
  private opened = false;
  private status: ConnectionStatus = "connecting";
  private attempt = 0;
  private cancelRetryTimer: Cancel | null = null;
  private cancelPingTimer: Cancel | null = null;
  private lastFrameAt = 0;
  private started = false;

  constructor(private readonly options: ConnectionOptions) {
    this.deps = { ...browserDeps(), ...options.deps };
  }

  get currentStatus(): ConnectionStatus {
    return this.status;
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    this.connect();
  }

  /** Close for good (component unmounted). */
  stop(): void {
    this.setStatus("stopped");
    this.teardown();
  }

  /** Try again now: the page became visible or the network came back. */
  wake(): void {
    if (!this.started || TERMINAL_STATUSES.has(this.status)) return;
    if (this.socket && this.opened) {
      // An open socket can still be half-dead after sleep: check it's been heard from.
      if (this.deps.now() - this.lastFrameAt > PING_INTERVAL_MS) this.send(HEARTBEAT_PING);
      return;
    }
    this.cancelRetry();
    this.attempt = 0;
    this.connect();
  }

  /** Leave a terminal state and connect again (e.g. "Take back control"). */
  restart(): void {
    this.teardown();
    this.started = true;
    this.attempt = 0;
    this.setStatus("connecting");
    this.connect();
  }

  /** Send a message; false if the socket isn't open (the caller should not assume delivery). */
  send(message: ClientMessage | typeof HEARTBEAT_PING): boolean {
    const ws = this.socket;
    if (!ws || !this.opened || ws.readyState !== OPEN) return false;
    try {
      ws.send(message === HEARTBEAT_PING ? message : JSON.stringify(message));
      return true;
    } catch {
      return false;
    }
  }

  // ── internals ──

  private setStatus(next: ConnectionStatus): void {
    if (this.status === next) return;
    this.status = next;
    this.options.onStatus(next);
  }

  private connect(): void {
    // A socket still connecting would otherwise stay open, holding a slot in the room.
    this.dropSocket();
    let ws: SocketLike | null = null;
    // Events from a socket we've since replaced or dropped are ignored.
    const current = () => ws !== null && ws === this.socket;
    try {
      ws = this.deps.createSocket(this.options.url, {
        open: () => {
          if (current()) this.handleOpen();
        },
        message: (data) => {
          if (current()) this.handleFrame(data);
        },
        close: (code) => {
          if (current()) this.handleClose(code);
        },
      });
    } catch {
      this.scheduleRetry(false);
      return;
    }
    this.socket = ws;
    this.opened = false;
  }

  private handleOpen(): void {
    const ws = this.socket;
    if (!ws) return;
    this.opened = true;
    this.lastFrameAt = this.deps.now();
    try {
      ws.send(JSON.stringify(this.options.hello()));
    } catch {
      return;
    }
    this.setStatus("open");
    this.startPing();
  }

  private handleFrame(data: unknown): void {
    this.lastFrameAt = this.deps.now();
    if (typeof data !== "string") return;
    const message = parseServerMessage(data);
    if (!message) return;
    // A welcome proves the server accepted us: start the backoff over.
    if (message.type === "welcome") this.attempt = 0;
    this.options.onMessage(message);
  }

  private handleClose(code: number): void {
    const wasOpen = this.opened;
    this.detachSocket();
    switch (code) {
      case CLOSE.roomEnded:
        this.setStatus("ended");
        return;
      case CLOSE.unauthorized:
        this.setStatus("unauthorized");
        return;
      case CLOSE.replaced:
        this.setStatus("replaced");
        return;
      case CLOSE.rateLimited:
        this.scheduleRetry(wasOpen, RATE_LIMITED_DELAY_MS);
        return;
      default:
        this.scheduleRetry(wasOpen);
    }
  }

  private scheduleRetry(wasOpen: boolean, minDelay = 0): void {
    if (TERMINAL_STATUSES.has(this.status)) return;
    this.setStatus(this.status === "connecting" && !wasOpen ? "connecting" : "reconnecting");
    const delay = Math.max(minDelay, backoffDelay(this.attempt, this.deps.random));
    this.attempt++;
    const probe = !wasOpen ? this.deps.probe : null;
    if (probe) {
      probe()
        .then((result) => {
          if (result === "missing" && !TERMINAL_STATUSES.has(this.status) && !this.socket) {
            this.cancelRetry();
            this.setStatus("notFound");
          }
        })
        .catch(() => undefined);
    }
    this.cancelRetry();
    this.cancelRetryTimer = this.deps.setTimeout(() => {
      this.cancelRetryTimer = null;
      if (!TERMINAL_STATUSES.has(this.status)) this.connect();
    }, delay);
  }

  private startPing(): void {
    this.stopPing();
    this.cancelPingTimer = this.deps.setInterval(() => {
      if (this.deps.now() - this.lastFrameAt > SILENCE_LIMIT_MS) {
        // Half-open: the network died without a close frame. Replace the socket.
        this.dropSocket();
        this.scheduleRetry(true);
        return;
      }
      this.send(HEARTBEAT_PING);
    }, PING_INTERVAL_MS);
  }

  private stopPing(): void {
    this.cancelPingTimer?.();
    this.cancelPingTimer = null;
  }

  private cancelRetry(): void {
    this.cancelRetryTimer?.();
    this.cancelRetryTimer = null;
  }

  /** Forget the current socket without reacting to its events. */
  private detachSocket(): void {
    this.stopPing();
    this.socket = null;
    this.opened = false;
  }

  private teardown(): void {
    this.cancelRetry();
    this.dropSocket(1000);
  }

  /** Close the current socket, ignoring whatever it reports from now on. */
  private dropSocket(code?: number): void {
    const ws = this.socket;
    this.detachSocket();
    try {
      ws?.close(code);
    } catch {
      // Already closed.
    }
  }
}
