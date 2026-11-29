import { describe, expect, it } from "vitest";
import { AlarmScheduler, earliest, needsEarlierAlarm, type AlarmStorage } from "../src/alarm.ts";

class FakeStorage implements AlarmStorage {
  alarm: number | null = null;
  calls: string[] = [];
  async getAlarm() {
    this.calls.push("get");
    return this.alarm;
  }
  async setAlarm(t: number) {
    this.calls.push(`set ${t}`);
    this.alarm = t;
  }
  async deleteAlarm() {
    this.calls.push("delete");
    this.alarm = null;
  }
}

describe("earliest", () => {
  it("ignores missing values", () => {
    expect(earliest(5, null, 3, undefined)).toBe(3);
    expect(earliest(null, undefined)).toBeNull();
  });
});

describe("needsEarlierAlarm", () => {
  it("only moves alarms earlier", () => {
    expect(needsEarlierAlarm(null, 10)).toBe(true);
    expect(needsEarlierAlarm(20, 10)).toBe(true);
    expect(needsEarlierAlarm(10, 20)).toBe(false);
    expect(needsEarlierAlarm(10, 10)).toBe(false);
    expect(needsEarlierAlarm(10, null)).toBe(false);
  });
});

describe("AlarmScheduler", () => {
  it("reads storage once, then writes only when the alarm must move earlier", async () => {
    const storage = new FakeStorage();
    storage.alarm = 100;
    const scheduler = new AlarmScheduler(storage);
    await scheduler.ensure(200);
    await scheduler.ensure(50);
    await scheduler.ensure(50);
    await scheduler.ensure(null);
    expect(storage.calls).toEqual(["get", "set 50"]);
    expect(scheduler.writes).toBe(1);
  });

  it("plans again after the alarm fires", async () => {
    const storage = new FakeStorage();
    const scheduler = new AlarmScheduler(storage);
    await scheduler.ensure(50);
    storage.alarm = null; // the runtime consumes the alarm as it fires
    scheduler.fired();
    await scheduler.ensure(80);
    expect(storage.calls).toEqual(["get", "set 50", "get", "set 80"]);
  });

  it("writes nothing for a duplicate invocation that left the alarm in place", async () => {
    const storage = new FakeStorage();
    const scheduler = new AlarmScheduler(storage);
    await scheduler.ensure(50);
    scheduler.fired();
    await scheduler.ensure(50);
    expect(storage.calls).toEqual(["get", "set 50", "get"]);
    expect(scheduler.writes).toBe(1);
  });

  it("clears a pending alarm once", async () => {
    const storage = new FakeStorage();
    const scheduler = new AlarmScheduler(storage);
    await scheduler.ensure(50);
    await scheduler.clear();
    await scheduler.clear();
    expect(storage.calls).toEqual(["get", "set 50", "delete"]);
    expect(scheduler.writes).toBe(2);
  });
});
