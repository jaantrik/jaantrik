import { describe, expect, it } from "vitest";
import {
  BACKOFF_MAX_MS,
  RATE_LIMITED_DELAY_MS,
  RoomConnection,
  SILENCE_LIMIT_MS,
  backoffDelay,
  type ConnectionStatus,
  type ProbeResult,
  type SocketHandlers,
  type SocketLike,
} from "../../src/client/connection.ts";
import {
  CLOSE,
  PING_INTERVAL_MS,
  PROTOCOL_VERSION,
  STALE_SOCKET_MS,
  type ServerMessage,
} from "../../src/protocol/messages.ts";

// ── fakes ──

class FakeClock {
  now = 0;
  private seq = 0;
  private timers = new Map<number, { at: number; fn: () => void; every: number | null }>();

  setTimeout = (fn: () => void, ms: number) => this.add(fn, ms, null);
  setInterval = (fn: () => void, ms: number) => this.add(fn, ms, ms);

  private add(fn: () => void, ms: number, every: number | null) {
    const id = ++this.seq;
    this.timers.set(id, { at: this.now + ms, fn, every });
    return () => {
      this.timers.delete(id);
    };
  }

  get pending(): number {
    return this.timers.size;
  }

  /** Move time forward, firing timers in order. */
  advance(ms: number): void {
    const end = this.now + ms;
    for (;;) {
      let next: [number, { at: number; fn: () => void; every: number | null }] | null = null;
      for (const entry of this.timers) if (!next || entry[1].at < next[1].at) next = entry;
      if (!next || next[1].at > end) break;
      const [id, t] = next;
      this.now = t.at;
      if (t.every === null) this.timers.delete(id);
      else t.at += t.every;
      t.fn();
    }
    this.now = end;
  }
}

class FakeSocket implements SocketLike {
  readyState = 0;
  sent: string[] = [];
  closedWith: number | undefined | null = null;
  constructor(
    readonly url: string,
    private readonly on: SocketHandlers,
  ) {}
  send(data: string): void {
    if (this.readyState !== 1) throw new Error("not open");
    this.sent.push(data);
  }
  close(code?: number): void {
    this.closedWith = code;
    this.readyState = 3;
  }
  // server side
  open(): void {
    this.readyState = 1;
    this.on.open();
  }
  receive(message: ServerMessage | string): void {
    this.on.message(typeof message === "string" ? message : JSON.stringify(message));
  }
  drop(code = 1006): void {
    this.readyState = 3;
    this.on.close(code);
  }
}

function setup(opts: { probe?: () => Promise<ProbeResult>; token?: string } = {}) {
  const clock = new FakeClock();
  const sockets: FakeSocket[] = [];
  const statuses: ConnectionStatus[] = [];
  const messages: ServerMessage[] = [];
  let token = opts.token;
  const conn = new RoomConnection({
    url: "ws://room.test/ws",
    hello: () =>
      token === undefined
        ? { type: "hello", v: PROTOCOL_VERSION, role: "player" }
        : { type: "hello", v: PROTOCOL_VERSION, role: "player", token },
    onMessage: (m) => messages.push(m),
    onStatus: (s) => statuses.push(s),
    deps: {
      createSocket: (url, on) => {
        const ws = new FakeSocket(url, on);
        sockets.push(ws);
        return ws;
      },
      setTimeout: clock.setTimeout,
      setInterval: clock.setInterval,
      now: () => clock.now,
      random: () => 0.5,
      probe: opts.probe ?? null,
    },
  });
  const last = (): FakeSocket => {
    const ws = sockets.at(-1);
    if (!ws) throw new Error("no socket");
    return ws;
  };
  return {
    clock,
    sockets,
    statuses,
    messages,
    conn,
    last,
    setToken: (t: string) => {
      token = t;
    },
  };
}

const welcome: ServerMessage = { type: "welcome", role: "player", code: "ABC234", teamId: null };
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

// ── tests ──

describe("RoomConnection", () => {
  it("sends hello as the very first frame", () => {
    const t = setup();
    t.conn.start();
    expect(t.conn.send({ type: "spin" })).toBe(false); // not open yet: nothing is sent
    t.last().open();
    expect(t.conn.send({ type: "spin" })).toBe(true);
    const frames = t.last().sent.map((f): unknown => JSON.parse(f));
    expect(frames).toEqual([
      { type: "hello", v: PROTOCOL_VERSION, role: "player" },
      { type: "spin" },
    ]);
    expect(t.statuses).toEqual(["open"]);
  });

  it("builds hello at every connect, so a new token is used after reconnecting", () => {
    const t = setup();
    t.conn.start();
    t.last().open();
    t.setToken("a-token-that-is-long-enough");
    t.last().drop();
    t.clock.advance(BACKOFF_MAX_MS);
    t.last().open();
    expect(JSON.parse(t.last().sent[0] ?? "")).toMatchObject({
      type: "hello",
      token: "a-token-that-is-long-enough",
    });
  });

  it("passes server messages through and ignores pong and garbage", () => {
    const t = setup();
    t.conn.start();
    t.last().open();
    t.last().receive("pong");
    t.last().receive("{not json");
    t.last().receive(JSON.stringify({ type: "nope" }));
    t.last().receive(welcome);
    t.last().receive({ type: "toast", text: "hi" });
    expect(t.messages).toEqual([welcome, { type: "toast", text: "hi" }]);
  });

  it("reconnects with growing backoff and resets it after a welcome", () => {
    const t = setup();
    t.conn.start();
    t.last().drop();
    expect(t.conn.currentStatus).toBe("connecting");
    t.clock.advance(backoffDelay(0, () => 0.5) - 1);
    expect(t.sockets).toHaveLength(1);
    t.clock.advance(1);
    expect(t.sockets).toHaveLength(2);
    t.last().drop();
    t.clock.advance(backoffDelay(1, () => 0.5));
    expect(t.sockets).toHaveLength(3);
    t.last().open();
    t.last().receive(welcome);
    t.last().drop();
    expect(t.statuses.at(-1)).toBe("reconnecting");
    t.clock.advance(backoffDelay(0, () => 0.5));
    expect(t.sockets).toHaveLength(4);
  });

  it("caps the backoff", () => {
    expect(backoffDelay(20, () => 0.5)).toBe(BACKOFF_MAX_MS);
    expect(backoffDelay(0, () => 0)).toBeLessThan(backoffDelay(0, () => 0.99));
  });

  it("wake() reconnects immediately instead of waiting out the backoff", () => {
    const t = setup();
    t.conn.start();
    for (let i = 0; i < 5; i++) {
      t.last().drop();
      t.clock.advance(BACKOFF_MAX_MS);
    }
    t.last().drop();
    const before = t.sockets.length;
    t.conn.wake();
    expect(t.sockets).toHaveLength(before + 1);
    expect(t.clock.pending).toBe(0); // the pending retry was cancelled
  });

  it("closes a socket that is still connecting before replacing it", () => {
    const t = setup();
    t.conn.start();
    const first = t.last();
    t.conn.wake();
    expect(t.sockets).toHaveLength(2);
    expect(first.closedWith).not.toBeNull();
    first.drop(); // its late close event leaves the replacement alone
    t.last().open();
    expect(t.conn.currentStatus).toBe("open");
  });

  it("pings often enough that the room keeps the socket", () => {
    const t = setup();
    t.conn.start();
    t.last().open();
    t.clock.advance(PING_INTERVAL_MS);
    t.last().receive("pong");
    t.clock.advance(PING_INTERVAL_MS);
    expect(t.last().sent.filter((f) => f === "ping")).toHaveLength(2);
    expect(PING_INTERVAL_MS).toBeLessThan(STALE_SOCKET_MS / 2);
  });

  it("replaces a silent (half-open) socket", () => {
    const t = setup();
    t.conn.start();
    const first = t.last();
    first.open();
    t.clock.advance(SILENCE_LIMIT_MS + PING_INTERVAL_MS);
    expect(first.closedWith).not.toBeNull();
    t.clock.advance(BACKOFF_MAX_MS);
    expect(t.sockets.length).toBeGreaterThan(1);
  });

  it.each([
    [CLOSE.roomEnded, "ended"],
    [CLOSE.unauthorized, "unauthorized"],
    [CLOSE.replaced, "replaced"],
  ] as const)("close code %i stops retrying with status %s", (code, status) => {
    const t = setup();
    t.conn.start();
    t.last().open();
    t.last().drop(code);
    expect(t.statuses.at(-1)).toBe(status);
    t.clock.advance(60_000);
    expect(t.sockets).toHaveLength(1);
    t.conn.wake(); // waking doesn't override a terminal close
    expect(t.sockets).toHaveLength(1);
  });

  it("restart() leaves a terminal state (e.g. take this seat back)", () => {
    const t = setup();
    t.conn.start();
    t.last().open();
    t.last().drop(CLOSE.replaced);
    t.conn.restart();
    expect(t.sockets).toHaveLength(2);
    t.last().open();
    expect(t.statuses.at(-1)).toBe("open");
  });

  it("waits longer after a rate-limit close", () => {
    const t = setup();
    t.conn.start();
    t.last().open();
    t.last().drop(CLOSE.rateLimited);
    t.clock.advance(RATE_LIMITED_DELAY_MS - 1);
    expect(t.sockets).toHaveLength(1);
    t.clock.advance(1);
    expect(t.sockets).toHaveLength(2);
  });

  it("retries after a bad-message close", () => {
    const t = setup();
    t.conn.start();
    t.last().open();
    t.last().drop(CLOSE.badMessage);
    expect(t.statuses.at(-1)).toBe("reconnecting");
    t.clock.advance(BACKOFF_MAX_MS);
    expect(t.sockets).toHaveLength(2);
  });

  it("reports a missing room when the probe says 404", async () => {
    const t = setup({ probe: () => Promise.resolve("missing") });
    t.conn.start();
    t.last().drop();
    await flush();
    expect(t.statuses.at(-1)).toBe("notFound");
    t.clock.advance(60_000);
    expect(t.sockets).toHaveLength(1);
  });

  it("keeps retrying when the probe can't tell", async () => {
    const t = setup({ probe: () => Promise.resolve("unknown") });
    t.conn.start();
    t.last().drop();
    await flush();
    t.clock.advance(BACKOFF_MAX_MS);
    expect(t.sockets).toHaveLength(2);
  });

  it("ignores events from a socket it already replaced", () => {
    const t = setup();
    t.conn.start();
    const old = t.last();
    old.drop();
    t.conn.wake();
    old.receive({ type: "toast", text: "stale" });
    old.drop(CLOSE.roomEnded);
    expect(t.messages).toEqual([]);
    expect(t.statuses).not.toContain("ended");
  });

  it("stop() closes the socket and never reconnects", () => {
    const t = setup();
    t.conn.start();
    t.last().open();
    t.conn.stop();
    expect(t.last().closedWith).toBe(1000);
    expect(t.statuses.at(-1)).toBe("stopped");
    t.clock.advance(60_000);
    expect(t.sockets).toHaveLength(1);
  });
});
