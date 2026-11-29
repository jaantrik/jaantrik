// Drives the Worker from inside the Workers runtime: HTTP requests through the default export,
// and WebSocket clients that record every frame they receive.

import { env, exports } from "cloudflare:workers";
import type {
  ClientMessage,
  CreateRoomResponse,
  ServerMessage,
} from "../../src/protocol/messages.ts";
import type { PublicState } from "../../src/protocol/types.ts";
import { GOOD_TURNSTILE_TOKEN, TEST_ORIGIN } from "./constants.ts";

export const BASE = "https://wheel.test/games/wheel-of-nothing/api";

let ipCounter = 0;
/** A fresh client IP, so per-IP limits from one test don't spill into another. */
export function freshIp(): string {
  ipCounter++;
  return `198.51.${Math.floor(ipCounter / 250)}.${ipCounter % 250}`;
}

export interface CreateOptions {
  ip?: string;
  origin?: string | null;
  body?: unknown;
  speed?: number;
}

export function postRoom(options: CreateOptions = {}): Promise<Response> {
  const headers = new Headers({ "Content-Type": "application/json" });
  const origin = options.origin === undefined ? TEST_ORIGIN : options.origin;
  if (origin !== null) headers.set("Origin", origin);
  headers.set("CF-Connecting-IP", options.ip ?? freshIp());
  const body = options.body ?? {
    turnstileToken: GOOD_TURNSTILE_TOKEN,
    ...(options.speed === undefined ? {} : { speed: options.speed }),
  };
  return exports.default.fetch(`${BASE}/rooms`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

function isCreateRoomResponse(value: unknown): value is CreateRoomResponse {
  return (
    typeof value === "object" &&
    value !== null &&
    "code" in value &&
    typeof value.code === "string" &&
    "hostToken" in value &&
    typeof value.hostToken === "string"
  );
}

export async function createRoom(options: CreateOptions = {}): Promise<CreateRoomResponse> {
  const res = await postRoom(options);
  const body: unknown = await res.json();
  if (res.status !== 201 || !isCreateRoomResponse(body)) {
    throw new Error(`create room failed: ${res.status} ${JSON.stringify(body)}`);
  }
  return body;
}

export function roomStub(code: string) {
  return env.ROOMS.getByName(code);
}

export function openSocket(
  code: string,
  options: { ip?: string; origin?: string | null } = {},
): Promise<Response> {
  const headers = new Headers({ Upgrade: "websocket" });
  const origin = options.origin === undefined ? TEST_ORIGIN : options.origin;
  if (origin !== null) headers.set("Origin", origin);
  headers.set("CF-Connecting-IP", options.ip ?? freshIp());
  return exports.default.fetch(`${BASE}/rooms/${code}/ws`, { headers });
}

function isServerMessage(value: unknown): value is ServerMessage {
  return (
    typeof value === "object" && value !== null && "type" in value && typeof value.type === "string"
  );
}

type Of<T extends ServerMessage["type"]> = Extract<ServerMessage, { type: T }>;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class Client {
  /** Every text frame received, as sent. */
  readonly frames: string[] = [];
  readonly messages: ServerMessage[] = [];
  closed: { code: number; reason: string } | null = null;
  private listeners = new Set<() => void>();

  private constructor(readonly ws: WebSocket) {
    ws.addEventListener("message", (event) => {
      if (typeof event.data !== "string") return;
      this.frames.push(event.data);
      if (event.data === "pong") return this.notify();
      const data: unknown = JSON.parse(event.data);
      if (isServerMessage(data)) this.messages.push(data);
      this.notify();
    });
    ws.addEventListener("close", (event) => {
      this.closed = { code: event.code, reason: event.reason };
      this.notify();
    });
  }

  static async open(code: string, options: { ip?: string; origin?: string | null } = {}) {
    const res = await openSocket(code, options);
    const ws = res.webSocket;
    if (!ws) throw new Error(`no WebSocket: ${res.status} ${await res.text()}`);
    ws.accept();
    return new Client(ws);
  }

  static async host(code: string, token: string): Promise<Client> {
    const client = await Client.open(code);
    client.send({ type: "hello", v: 1, role: "host", token });
    await client.next("welcome");
    await client.waitForState(() => true);
    return client;
  }

  static async player(code: string, token?: string): Promise<Client> {
    const client = await Client.open(code);
    client.send({ type: "hello", v: 1, role: "player", ...(token ? { token } : {}) });
    await client.next("welcome");
    await client.waitForState(() => true);
    return client;
  }

  /** Join with a team name; resolves with the team id and token from `you`. */
  async join(teamName: string): Promise<{ teamId: string; token: string }> {
    const mark = this.mark();
    this.send({ type: "join", teamName });
    const you = await this.next("you", (m) => m.teamId !== null, mark);
    if (!you.teamId || !you.token) throw new Error("join failed");
    return { teamId: you.teamId, token: you.token };
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }

  send(message: ClientMessage | string): void {
    this.ws.send(typeof message === "string" ? message : JSON.stringify(message));
  }

  /** Position in the message log, for waiting on messages that arrive after it. */
  mark(): number {
    return this.messages.length;
  }

  get state(): PublicState | null {
    for (let i = this.messages.length - 1; i >= 0; i--) {
      const m = this.messages[i];
      if (m?.type === "state") return m.state;
    }
    return null;
  }

  /** Resolve once `check` passes, re-checking on every frame; fail after `timeoutMs`. */
  private until<T>(check: () => T | undefined, what: string, timeoutMs: number): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const done = (value: T) => {
        clearTimeout(timer);
        this.listeners.delete(listener);
        resolve(value);
      };
      const listener = () => {
        const value = check();
        if (value !== undefined) done(value);
      };
      const timer = setTimeout(() => {
        this.listeners.delete(listener);
        reject(new Error(`timed out waiting for ${what}`));
      }, timeoutMs);
      this.listeners.add(listener);
      listener();
    });
  }

  next<T extends ServerMessage["type"]>(
    type: T,
    match: (m: Of<T>) => boolean = () => true,
    since = 0,
    timeoutMs = 3000,
  ): Promise<Of<T>> {
    const isType = (m: ServerMessage): m is Of<T> => m.type === type;
    const find = (): Of<T> | undefined =>
      this.messages
        .slice(since)
        .filter(isType)
        .find((m) => match(m));
    return this.until(find, `"${type}"`, timeoutMs);
  }

  waitForState(match: (s: PublicState) => boolean, timeoutMs = 3000): Promise<PublicState> {
    return this.until(
      () => {
        const s = this.state;
        return s && match(s) ? s : undefined;
      },
      "state",
      timeoutMs,
    );
  }

  waitForPong(timeoutMs = 3000): Promise<true> {
    return this.until(() => this.frames.includes("pong") || undefined, '"pong"', timeoutMs);
  }

  waitForClose(timeoutMs = 3000): Promise<{ code: number; reason: string }> {
    return this.until(() => this.closed ?? undefined, "close", timeoutMs);
  }

  close(): void {
    try {
      this.ws.close(1000, "bye");
    } catch {
      // Already closed.
    }
  }
}

export { sleep };
