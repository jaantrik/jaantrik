// Sound engine: plays the MP3s in public/sounds through Web Audio (low latency, overlapping
// ticks) and falls back to a tiny built-in synthesizer if a file fails to load.
//
// Browsers block audio until the page gets a click, tap or keypress: call unlock() from any
// user gesture. If the browser already allows autoplay (e.g. a kiosk flag), tryAutoUnlock()
// succeeds right away.
//
// Nothing here touches `window` at import time, so the module is safe to import while
// pages are prerendered.

declare global {
  interface Window {
    /** Older Safari. */
    webkitAudioContext?: typeof AudioContext;
  }
  namespace NodeJS {
    interface ProcessEnv {
      /** Inlined by Next at build time (see next.config.ts). */
      NEXT_PUBLIC_BASE_PATH?: string;
    }
  }
}

const FILES = [
  "tick",
  "spin",
  "landed",
  "ding",
  "wrong",
  "loseTurn",
  "bankrupt",
  "freeSpin",
  "hint",
  "turn",
  "countdown",
  "roundStart",
  "solve",
  "victory",
] as const;
type SoundName = (typeof FILES)[number];

const TICK_THROTTLE_MS = 35;
const AUTO_UNLOCK_WAIT_MS = 300;
const MASTER_GAIN = 0.9;

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let enabled = false;
/** Bumped by every mute, so a slower auto-unlock can't switch sound back on. */
let muteCount = 0;
let loading: Promise<void> | null = null;
const buffers = new Map<SoundName, AudioBuffer>();

function soundUrl(name: SoundName): string {
  return `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/sounds/${name}.mp3`;
}

function ensure(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const AC = window.AudioContext ?? window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = MASTER_GAIN;
    master.connect(ctx.destination);
  }
  return ctx;
}

/** Fetch and decode every MP3 (works before audio is unlocked). */
export function preload(): Promise<void> | null {
  const c = ensure();
  if (!c || loading) return loading;
  loading = Promise.all(
    FILES.map(async (name) => {
      try {
        const res = await fetch(soundUrl(name));
        if (!res.ok) return;
        buffers.set(name, await c.decodeAudioData(await res.arrayBuffer()));
      } catch {
        // The synth fallback covers this sound.
      }
    }),
  ).then(() => undefined);
  return loading;
}

/** Must run inside a click/tap/keydown handler (unless autoplay is allowed). */
export function unlock(): void {
  const c = ensure();
  if (c && c.state !== "running") c.resume().catch(() => undefined);
  enabled = true;
  if (master) master.gain.value = MASTER_GAIN;
  preload()?.catch(() => undefined);
}

/** True if the browser already allows audio without a gesture (e.g. a kiosk flag). */
export async function tryAutoUnlock(): Promise<boolean> {
  const c = ensure();
  if (!c) return false;
  const mutesBefore = muteCount;
  if (c.state !== "running") {
    try {
      await Promise.race([
        c.resume(),
        new Promise<void>((resolve) => {
          setTimeout(resolve, AUTO_UNLOCK_WAIT_MS);
        }),
      ]);
    } catch {
      // Still blocked: a user gesture will unlock it later.
    }
  }
  // Re-read: `resume()` may have changed the state while we waited.
  if (isRunning(c) && muteCount === mutesBefore) {
    enabled = true;
    if (master) master.gain.value = MASTER_GAIN;
    return true;
  }
  return false;
}

function isRunning(c: AudioContext): boolean {
  return c.state === "running";
}

export function setEnabled(on: boolean): void {
  if (on) {
    unlock();
    return;
  }
  enabled = false;
  muteCount++;
  // Silence sounds already playing or scheduled, not just new ones.
  if (master) master.gain.value = 0;
}

export function isEnabled(): boolean {
  return enabled && ctx !== null && isRunning(ctx);
}

interface PlayOptions {
  rate?: number;
  vol?: number;
  delay?: number;
}

/** True if handled (played, or muted so no synth should play either); false if the file is missing. */
function playFile(name: SoundName, { rate = 1, vol = 1, delay = 0 }: PlayOptions = {}): boolean {
  if (!enabled || !ctx || !master) return true;
  const b = buffers.get(name);
  if (!b) return false;
  const src = ctx.createBufferSource();
  src.buffer = b;
  src.playbackRate.value = rate;
  const g = ctx.createGain();
  g.gain.value = vol;
  src.connect(g).connect(master);
  src.start(ctx.currentTime + delay);
  return true;
}

// ───────────── synth fallback (only used if an MP3 failed to load) ─────────────

interface ToneOptions {
  freq: number;
  type?: OscillatorType;
  start?: number;
  dur?: number;
  vol?: number;
  slideTo?: number;
}

function tone({
  freq,
  type = "sine",
  start = 0,
  dur = 0.2,
  vol = 0.3,
  slideTo,
}: ToneOptions): void {
  if (!enabled || !ctx || !master) return;
  const t0 = ctx.currentTime + start;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(master);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

function arp(
  notes: readonly number[],
  step: number,
  type: OscillatorType = "triangle",
  vol = 0.2,
  dur = 0.3,
): void {
  notes.forEach((freq, i) => {
    tone({ freq, type, start: i * step, dur, vol });
  });
}

function play(name: SoundName, fallback: () => void, options?: PlayOptions): void {
  if (!playFile(name, options)) fallback();
}

// ───────────── public API ─────────────

let lastTick = 0;

/** Wheel peg click; throttled so a fast wheel doesn't stack hundreds of clicks. */
export function playTick(): void {
  const now = performance.now();
  if (now - lastTick < TICK_THROTTLE_MS) return;
  lastTick = now;
  play("tick", () => tone({ freq: 1800, type: "square", dur: 0.02, vol: 0.05 }), { vol: 0.8 });
}

/** One chime per revealed letter, rising in pitch. */
export function playChime(index = 0, delay = 0): void {
  const rate = 1 + index * 0.06;
  play(
    "ding",
    () => tone({ freq: 880 * rate, type: "triangle", start: delay, dur: 0.5, vol: 0.25 }),
    { rate, delay },
  );
}

export const playSpin = (): void =>
  play("spin", () => tone({ freq: 300, slideTo: 1200, dur: 0.6, vol: 0.1 }));
export const playLanded = (): void => play("landed", () => arp([660, 990], 0.1));
export const playWrong = (): void =>
  play("wrong", () => arp([220, 165], 0.22, "sawtooth", 0.18, 0.4));
export const playBuzz = (): void =>
  play("loseTurn", () => tone({ freq: 120, type: "square", dur: 0.6, vol: 0.18 }));
export const playBankrupt = (): void =>
  play("bankrupt", () => tone({ freq: 300, type: "sawtooth", dur: 1.1, vol: 0.22, slideTo: 60 }));
export const playFreeSpin = (): void => play("freeSpin", () => arp([523, 659, 784, 1046], 0.07));
export const playHint = (): void =>
  play("hint", () => tone({ freq: 740, dur: 0.4, vol: 0.18, slideTo: 1480 }));
export const playTurn = (): void => play("turn", () => arp([587, 880], 0.12, "sine", 0.12, 0.2));
export const playCountdown = (): void =>
  play("countdown", () => tone({ freq: 988, type: "triangle", dur: 0.12, vol: 0.2 }));
export const playRoundStart = (): void =>
  play("roundStart", () => arp([392, 523, 659], 0.1, "square", 0.1));
export const playFanfare = (): void =>
  play("solve", () => arp([523, 659, 784, 1046], 0.15, "square", 0.12, 0.4));
export const playVictory = (): void =>
  play("victory", () => arp([392, 523, 659, 784, 1046], 0.18, "square", 0.12, 0.6));
