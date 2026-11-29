// A Durable Object has a single alarm. Rooms use it for whichever comes first: the game's
// next timer or the room's expiry.
//
// Every setAlarm() is billed as a row written, so the scheduler only ever moves the alarm
// earlier. If the alarm turns out to be early (the timer moved or went away), the handler finds
// nothing due and plans again. That costs at most the write that moving it later would have.

/** The part of DurableObjectStorage the scheduler needs. */
export interface AlarmStorage {
  getAlarm(): Promise<number | null>;
  setAlarm(scheduledTime: number): Promise<void>;
  deleteAlarm(): Promise<void>;
}

/** The earliest of the given times, ignoring null and undefined; null if there are none. */
export function earliest(...times: (number | null | undefined)[]): number | null {
  let best: number | null = null;
  for (const t of times) if (typeof t === "number" && (best === null || t < best)) best = t;
  return best;
}

/** True if an alarm at `scheduled` must be replaced to fire by `wanted`. */
export function needsEarlierAlarm(scheduled: number | null, wanted: number | null): boolean {
  return wanted !== null && (scheduled === null || wanted < scheduled);
}

export class AlarmScheduler {
  /** undefined until read from storage. */
  private scheduled: number | null | undefined = undefined;
  /** setAlarm/deleteAlarm calls made, for write budgets. */
  writes = 0;

  constructor(private readonly storage: AlarmStorage) {}

  /**
   * Call first thing in alarm(). The alarm that fired is usually gone, but a retried or manual
   * invocation may leave one pending, so the next ensure() reads storage again (a read, not a
   * write) instead of assuming.
   */
  fired(): void {
    this.scheduled = undefined;
  }

  /** Make sure the alarm fires no later than `at` (null: nothing to wait for). */
  async ensure(at: number | null): Promise<void> {
    if (at === null) return;
    if (this.scheduled === undefined) this.scheduled = await this.storage.getAlarm();
    if (!needsEarlierAlarm(this.scheduled, at)) return;
    await this.storage.setAlarm(at);
    this.scheduled = at;
    this.writes++;
  }

  async clear(): Promise<void> {
    if (this.scheduled === null) return;
    await this.storage.deleteAlarm();
    this.scheduled = null;
    this.writes++;
  }
}
