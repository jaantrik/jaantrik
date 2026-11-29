// Rate limits at three levels:
// - per IP across the Worker: Cloudflare's Rate Limiting binding (counters per location),
// - per IP inside one room: a fixed-window counter in the Durable Object's memory,
// - per socket: a token bucket, also in memory.
// In-memory counters reset when an object hibernates or is evicted. That only happens when a
// room is quiet, so it never helps someone who is flooding it.

/** The part of Cloudflare's `RateLimit` binding this kit uses. */
export interface RateLimitBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

/**
 * Check a Rate Limiting binding. A missing binding allows the request (local tools without it);
 * a failing one also allows it, so an outage of the limiter doesn't take the game down.
 */
export async function allowByBinding(
  binding: RateLimitBinding | undefined,
  key: string,
): Promise<boolean> {
  if (!binding) return true;
  try {
    const { success } = await binding.limit({ key });
    return success;
  } catch {
    return true;
  }
}

/** Counts events per key in fixed windows. Bounded: the oldest keys are dropped past `maxKeys`. */
export class WindowLimiter {
  private readonly windows = new Map<string, { start: number; count: number }>();
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly maxKeys: number;

  constructor(options: { limit: number; windowMs: number; maxKeys?: number }) {
    this.limit = options.limit;
    this.windowMs = options.windowMs;
    this.maxKeys = options.maxKeys ?? 1000;
  }

  /** Record one event for `key`; false if that goes over the limit. */
  take(key: string, now: number): boolean {
    let w = this.windows.get(key);
    if (!w || now - w.start >= this.windowMs) {
      this.windows.delete(key);
      w = { start: now, count: 0 };
      this.windows.set(key, w);
      if (this.windows.size > this.maxKeys) {
        const oldest = this.windows.keys().next();
        if (!oldest.done) this.windows.delete(oldest.value);
      }
    }
    w.count++;
    return w.count <= this.limit;
  }
}

/** A burst of `capacity`, refilled at `perSecond`. */
export class TokenBucket {
  private tokens: number;
  private updatedAt: number;
  private readonly capacity: number;
  private readonly perSecond: number;

  constructor(options: { capacity: number; perSecond: number; now: number }) {
    this.capacity = options.capacity;
    this.perSecond = options.perSecond;
    this.tokens = options.capacity;
    this.updatedAt = options.now;
  }

  /** Spend one token; false if the bucket is empty. */
  take(now: number): boolean {
    const elapsed = Math.max(0, now - this.updatedAt) / 1000;
    this.tokens = Math.min(this.capacity, this.tokens + elapsed * this.perSecond);
    this.updatedAt = now;
    if (this.tokens < 1) return false;
    this.tokens--;
    return true;
  }
}

/**
 * One token bucket per socket. Keyed weakly, so buckets go away with their sockets, and start
 * fresh after hibernation (when the runtime hands out new socket objects).
 */
export class SocketRateLimiter<S extends object> {
  private readonly buckets = new WeakMap<S, TokenBucket>();
  private readonly capacity: number;
  private readonly perSecond: number;

  constructor(options: { capacity: number; perSecond: number }) {
    this.capacity = options.capacity;
    this.perSecond = options.perSecond;
  }

  take(socket: S, now: number): boolean {
    let bucket = this.buckets.get(socket);
    if (!bucket) {
      bucket = new TokenBucket({ capacity: this.capacity, perSecond: this.perSecond, now });
      this.buckets.set(socket, bucket);
    }
    return bucket.take(now);
  }
}
