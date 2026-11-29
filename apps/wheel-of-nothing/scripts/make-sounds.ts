// Synthesizes Wheel of Nothing's original sound effects and encodes them to MP3.
//   pnpm sounds                       (writes public/sounds/*.mp3)
//   pnpm sounds --out /some/dir       (writes somewhere else)
// Needs `lame` or `ffmpeg` (brew install lame). Replace any file with your own MP3 of the
// same name if you like.

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";

const SR = 44100;
const app = join(import.meta.dirname, "..");

const { values: args } = parseArgs({ options: { out: { type: "string" } } });
const OUT = args.out ? resolve(process.cwd(), args.out) : join(app, "public", "sounds");

const midi = (n: number): number => 440 * Math.pow(2, (n - 69) / 12);
const buf = (sec: number): Float32Array => new Float32Array(Math.ceil(sec * SR));
const at = (a: Float32Array, i: number): number => a[i] ?? 0;
const add = (a: Float32Array, i: number, v: number): void => {
  a[i] = at(a, i) + v;
};

// ───────────── oscillators & envelopes ─────────────

type WaveType = "sine" | "triangle" | "square" | "brass" | "saw";

function wave(type: WaveType, ph: number): number {
  const x = ph % 1;
  switch (type) {
    case "sine":
      return Math.sin(2 * Math.PI * x);
    case "triangle":
      return 1 - 4 * Math.abs(x - 0.5);
    case "square":
      return Math.tanh(3 * Math.sin(2 * Math.PI * x));
    case "brass": {
      let s = 0;
      for (let k = 1; k <= 10; k++) s += Math.sin(2 * Math.PI * k * x) / Math.pow(k, 1.25);
      return s * 0.55;
    }
    case "saw":
      break;
  }
  let s = 0;
  for (let k = 1; k <= 14; k++) s += Math.sin(2 * Math.PI * k * x) / k;
  return s * 0.6;
}

interface ToneOptions {
  f: number;
  f2?: number;
  start?: number;
  dur: number;
  vol?: number;
  type?: WaveType;
  attack?: number;
  /** 'exp' = plucked, 'hold' = sustained with a short release. */
  env?: "exp" | "hold";
  decay?: number;
  vibrato?: number;
  vibRate?: number;
}

function tone(out: Float32Array, o: ToneOptions): void {
  const { f, f2 = f, start = 0, dur, vol = 0.3, type = "sine", attack = 0.005 } = o;
  const { env = "exp", decay = 5, vibrato = 0, vibRate = 5.5 } = o;
  const s0 = Math.floor(start * SR);
  const n = Math.floor(dur * SR);
  let ph = 0;
  for (let i = 0; i < n && s0 + i < out.length; i++) {
    const t = i / SR;
    const p = i / n;
    let freq = f * Math.pow(f2 / f, p);
    if (vibrato) freq *= 1 + vibrato * Math.sin(2 * Math.PI * vibRate * t) * Math.min(1, t * 4);
    ph += freq / SR;
    const a = Math.min(1, t / attack);
    const e = env === "exp" ? Math.exp(-decay * p) : Math.min(1, (1 - p) * 12);
    add(out, s0 + i, wave(type, ph) * vol * a * e);
  }
}

const BELL_PARTIALS: readonly (readonly [ratio: number, amp: number, decay: number])[] = [
  [1, 1, 4],
  [2.0, 0.45, 6],
  [2.76, 0.3, 8],
  [5.4, 0.16, 12],
  [8.93, 0.08, 16],
];

/** Inharmonic bell / glockenspiel. */
function bell(
  out: Float32Array,
  { f, start = 0, dur = 1.4, vol = 0.3 }: { f: number; start?: number; dur?: number; vol?: number },
): void {
  for (const [ratio, amp, decay] of BELL_PARTIALS) {
    tone(out, { f: f * ratio, start, dur, vol: vol * amp, decay, attack: 0.002 });
  }
}

// Deterministic noise so every run produces the same files.
let seed = 12345;
function rnd(): number {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return (seed / 0x7fffffff) * 2 - 1;
}

interface NoiseOptions {
  start?: number;
  dur: number;
  vol?: number;
  lpFrom?: number;
  lpTo?: number;
  hpFrom?: number;
  hpTo?: number;
  decay?: number;
  env?: "exp" | "bell";
  attack?: number;
}

/** Filtered noise; the low/high-pass cutoffs can sweep from *From to *To. */
function noise(out: Float32Array, o: NoiseOptions): void {
  const { start = 0, dur, vol = 0.3, lpFrom = 18000, lpTo = lpFrom } = o;
  const { hpFrom = 20, hpTo = hpFrom, decay = 5, env = "exp", attack = 0.002 } = o;
  const s0 = Math.floor(start * SR);
  const n = Math.floor(dur * SR);
  let lp = 0;
  let hpPrev = 0;
  let hpOut = 0;
  for (let i = 0; i < n && s0 + i < out.length; i++) {
    const p = i / n;
    const t = i / SR;
    const lpc = lpFrom * Math.pow(lpTo / lpFrom, p);
    const hpc = hpFrom * Math.pow(hpTo / hpFrom, p);
    const aL = 1 - Math.exp((-2 * Math.PI * lpc) / SR);
    const aH = Math.exp((-2 * Math.PI * hpc) / SR);
    lp += aL * (rnd() - lp);
    hpOut = aH * (hpOut + lp - hpPrev);
    hpPrev = lp;
    const e = env === "exp" ? Math.exp(-decay * p) : Math.sin(Math.PI * p);
    add(out, s0 + i, hpOut * vol * Math.min(1, t / attack) * e);
  }
}

function kick(out: Float32Array, start: number, vol = 0.6): void {
  tone(out, { f: 160, f2: 45, start, dur: 0.22, vol, decay: 6 });
}
function snare(out: Float32Array, start: number, vol = 0.35): void {
  noise(out, { start, dur: 0.18, vol, hpFrom: 1500, decay: 7 });
  tone(out, { f: 220, f2: 180, start, dur: 0.08, vol: vol * 0.5, decay: 8 });
}
function cymbal(out: Float32Array, start: number, vol = 0.18, dur = 1.6): void {
  noise(out, { start, dur, vol, hpFrom: 6000, decay: 4 });
}

const COMBS: readonly (readonly [ms: number, feedback: number])[] = [
  [29.7, 0.72],
  [37.1, 0.7],
  [41.1, 0.68],
  [43.7, 0.66],
];

/** Simple mono room reverb (parallel feedback combs). */
function reverb(out: Float32Array, mix = 0.18): void {
  const wet = new Float32Array(out.length);
  for (const [ms, fb] of COMBS) {
    const d = Math.floor((ms / 1000) * SR);
    const line = new Float32Array(out.length);
    for (let i = 0; i < out.length; i++) {
      line[i] = at(out, i) + (i >= d ? at(line, i - d) * fb : 0);
      add(wet, i, at(line, i) * 0.25);
    }
  }
  for (let i = 0; i < out.length; i++) out[i] = at(out, i) * (1 - mix) + at(wet, i) * mix;
}

/** One-pole low-pass over the whole buffer (warms up brassy sounds). */
function warm(out: Float32Array, cutoff = 3000): void {
  const a = 1 - Math.exp((-2 * Math.PI * cutoff) / SR);
  let y = 0;
  for (let i = 0; i < out.length; i++) {
    y += a * (at(out, i) - y);
    out[i] = y;
  }
}

/** Normalize to `peak` and fade out the last 30 ms. */
function finish(out: Float32Array, peak = 0.89): Float32Array {
  let max = 0;
  for (const v of out) max = Math.max(max, Math.abs(v));
  const g = max ? peak / max : 1;
  const fade = Math.min(out.length, Math.floor(0.03 * SR));
  for (let i = 0; i < out.length; i++) {
    let v = at(out, i) * g;
    const fromEnd = out.length - i;
    if (fromEnd < fade) v *= fromEnd / fade;
    out[i] = v;
  }
  return out;
}

function writeWav(file: string, data: Float32Array): void {
  const b = Buffer.alloc(44 + data.length * 2);
  b.write("RIFF", 0);
  b.writeUInt32LE(36 + data.length * 2, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(SR, 24);
  b.writeUInt32LE(SR * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(data.length * 2, 40);
  data.forEach((v, i) => {
    b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2);
  });
  writeFileSync(file, b);
}

// ───────────── the sounds ─────────────

type Note = readonly [note: number, start: number, dur: number];

const SOUNDS: Readonly<Record<string, () => Float32Array>> = {
  // Wheel peg click: played once per peg while the wheel turns.
  tick() {
    const o = buf(0.06);
    noise(o, { dur: 0.025, vol: 0.8, hpFrom: 1800, decay: 9 });
    tone(o, { f: 2300, dur: 0.02, vol: 0.35, type: "triangle", decay: 9 });
    return finish(o, 0.7);
  },

  // Whoosh when someone spins.
  spin() {
    const o = buf(1.0);
    noise(o, { dur: 0.95, vol: 0.6, lpFrom: 500, lpTo: 4500, hpFrom: 200, hpTo: 900, env: "bell" });
    reverb(o, 0.15);
    return finish(o, 0.6);
  },

  // Pointer stops on a value.
  landed() {
    const o = buf(1.1);
    bell(o, { f: midi(79), vol: 0.35 });
    bell(o, { f: midi(84), start: 0.1, vol: 0.4 });
    reverb(o, 0.15);
    return finish(o, 0.75);
  },

  // Each revealed letter.
  ding() {
    const o = buf(1.5);
    bell(o, { f: midi(88), vol: 0.4 });
    tone(o, { f: midi(100), dur: 0.6, vol: 0.05, decay: 8 });
    reverb(o, 0.2);
    return finish(o, 0.8);
  },

  // Letter not in the puzzle / wrong solve.
  wrong() {
    const o = buf(0.9);
    tone(o, { f: 155, dur: 0.24, vol: 0.4, type: "square", env: "hold", attack: 0.01 });
    tone(o, {
      f: 116,
      start: 0.26,
      dur: 0.55,
      vol: 0.4,
      type: "square",
      env: "hold",
      attack: 0.01,
      vibrato: 0.02,
    });
    warm(o, 2200);
    return finish(o, 0.32); // buzzers are dense: keep them level with the bells
  },

  // Lose a turn: stuttering buzzer.
  loseTurn() {
    const o = buf(1.2);
    for (const s of [0, 0.17, 0.34]) {
      tone(o, {
        f: 130,
        start: s,
        dur: 0.12,
        vol: 0.4,
        type: "square",
        env: "hold",
        attack: 0.005,
      });
    }
    tone(o, { f: 98, start: 0.52, dur: 0.6, vol: 0.45, type: "square", env: "hold", attack: 0.01 });
    warm(o, 2000);
    return finish(o, 0.32);
  },

  // Bankrupt: sad descending horn.
  bankrupt() {
    const o = buf(2.6);
    const notes: readonly Note[] = [
      [55, 0, 0.38],
      [54, 0.42, 0.38],
      [53, 0.84, 0.38],
      [52, 1.26, 1.15],
    ];
    for (const [n, s, d] of notes) {
      tone(o, {
        f: midi(n),
        start: s,
        dur: d,
        vol: 0.4,
        type: "brass",
        env: "hold",
        attack: 0.04,
        vibrato: d > 1 ? 0.025 : 0.004,
        vibRate: 6,
      });
    }
    warm(o, 1400);
    reverb(o, 0.15);
    return finish(o, 0.45);
  },

  // Free spin earned / shield used: sparkle up.
  freeSpin() {
    const o = buf(1.6);
    [72, 76, 79, 84, 88, 91].forEach((n, i) => {
      bell(o, { f: midi(n), start: i * 0.065, vol: 0.28, dur: 1.1 });
    });
    noise(o, { start: 0.05, dur: 0.6, vol: 0.12, hpFrom: 5000, hpTo: 9000, env: "bell" });
    reverb(o, 0.25);
    return finish(o, 0.8);
  },

  // Hint revealed: magic swoosh.
  hint() {
    const o = buf(1.4);
    tone(o, { f: 500, f2: 1500, dur: 0.5, vol: 0.18, type: "triangle", env: "hold", attack: 0.02 });
    bell(o, { f: midi(91), start: 0.45, vol: 0.3 });
    bell(o, { f: midi(96), start: 0.55, vol: 0.25 });
    reverb(o, 0.3);
    return finish(o, 0.75);
  },

  // Turn passes to a new team.
  turn() {
    const o = buf(0.9);
    const notes: readonly (readonly [note: number, start: number])[] = [
      [76, 0],
      [81, 0.11],
      [88, 0.22],
    ];
    for (const [n, s] of notes) {
      tone(o, {
        f: midi(n),
        start: s,
        dur: n === 88 ? 0.5 : 0.18,
        vol: 0.3,
        type: "triangle",
        decay: 4,
      });
    }
    reverb(o, 0.2);
    return finish(o, 0.65);
  },

  // Countdown beep (last 3 seconds of any timer).
  countdown() {
    const o = buf(0.2);
    tone(o, { f: 988, dur: 0.12, vol: 0.4, type: "triangle", decay: 6 });
    return finish(o, 0.55);
  },

  // New round sting.
  roundStart() {
    const o = buf(1.3);
    kick(o, 0);
    kick(o, 0.24);
    tone(o, { f: midi(67), dur: 0.11, vol: 0.3, type: "brass", env: "hold", attack: 0.02 });
    tone(o, {
      f: midi(72),
      start: 0.12,
      dur: 0.11,
      vol: 0.3,
      type: "brass",
      env: "hold",
      attack: 0.02,
    });
    for (const n of [76, 79, 84]) {
      tone(o, {
        f: midi(n),
        start: 0.24,
        dur: 0.6,
        vol: 0.22,
        type: "brass",
        env: "hold",
        attack: 0.03,
      });
    }
    cymbal(o, 0.24, 0.12, 0.9);
    warm(o, 4000);
    reverb(o, 0.18);
    return finish(o, 0.85);
  },

  // Puzzle solved fanfare.
  solve() {
    const o = buf(3.0);
    const lead: readonly Note[] = [
      [72, 0, 0.13],
      [76, 0.13, 0.13],
      [79, 0.26, 0.13],
      [84, 0.39, 0.5],
    ];
    for (const [n, s, d] of lead) {
      tone(o, {
        f: midi(n),
        start: s,
        dur: d,
        vol: 0.32,
        type: "brass",
        env: "hold",
        attack: 0.02,
      });
    }
    for (const s of [0, 0.13, 0.26, 0.39]) snare(o, s, 0.2);
    for (const n of [60, 64, 67, 72, 76]) {
      tone(o, {
        f: midi(n),
        start: 0.95,
        dur: 1.5,
        vol: 0.18,
        type: "brass",
        env: "hold",
        attack: 0.05,
        vibrato: 0.004,
      });
    }
    kick(o, 0.95, 0.7);
    cymbal(o, 0.95, 0.2, 1.9);
    [88, 91, 96].forEach((n, i) => {
      bell(o, { f: midi(n), start: 1.0 + i * 0.08, vol: 0.15 });
    });
    warm(o, 4500);
    reverb(o, 0.22);
    return finish(o, 0.9);
  },

  // Final winner fanfare.
  victory() {
    const o = buf(5.2);
    const B = (n: number, s: number, d: number, v = 0.3): void => {
      tone(o, {
        f: midi(n),
        start: s,
        dur: d,
        vol: v,
        type: "brass",
        env: "hold",
        attack: 0.025,
        vibrato: d > 0.8 ? 0.005 : 0,
      });
    };
    const lead: readonly Note[] = [
      [67, 0, 0.15],
      [72, 0.15, 0.15],
      [76, 0.3, 0.15],
      [79, 0.45, 0.3],
      [76, 0.78, 0.15],
      [79, 0.93, 0.9],
    ];
    for (const [n, s, d] of lead) B(n, s, d);
    // F major, G major, then C major.
    const chords: readonly (readonly number[])[] = [
      [65, 69, 72],
      [67, 71, 74],
      [60, 64, 67, 72, 76],
    ];
    chords.forEach((chord, i) => {
      for (const n of chord) B(n, 1.9 + i * 0.55, i === 2 ? 2.4 : 0.5, 0.17);
    });
    B(84, 3.0, 2.0, 0.22);
    for (let i = 0; i < 14; i++) snare(o, 1.9 + i * (1.1 / 14), 0.08 + i * 0.012); // drum roll
    kick(o, 0, 0.5);
    kick(o, 0.93, 0.5);
    kick(o, 3.0, 0.8);
    cymbal(o, 3.0, 0.25, 2.2);
    [84, 88, 91, 96, 100].forEach((n, i) => {
      bell(o, { f: midi(n), start: 3.05 + i * 0.07, vol: 0.12, dur: 1.8 });
    });
    warm(o, 4500);
    reverb(o, 0.25);
    return finish(o, 0.92);
  },
};

// ───────────── encode ─────────────

function encoder(): "lame" | "ffmpeg" | null {
  for (const cmd of ["lame", "ffmpeg"] as const) {
    try {
      execFileSync("which", [cmd], { stdio: "ignore" });
      return cmd;
    } catch {
      // Not installed; try the next one.
    }
  }
  return null;
}

const enc = encoder();
if (!enc) {
  console.error("Needs `lame` or `ffmpeg` to make MP3s. Install one:  brew install lame");
  process.exit(1);
}

const tmp = mkdtempSync(join(tmpdir(), "wheel-of-nothing-sfx-"));
try {
  mkdirSync(OUT, { recursive: true });
  for (const [name, make] of Object.entries(SOUNDS)) {
    const wav = join(tmp, `${name}.wav`);
    const mp3 = join(OUT, `${name}.mp3`);
    writeWav(wav, make());
    if (enc === "lame") execFileSync("lame", ["--quiet", "-V", "2", wav, mp3]);
    else {
      const ffmpegArgs = [
        "-y",
        "-loglevel",
        "error",
        "-i",
        wav,
        "-codec:a",
        "libmp3lame",
        "-q:a",
        "2",
      ];
      execFileSync("ffmpeg", [...ffmpegArgs, mp3]);
    }
    const kb = (statSync(mp3).size / 1024).toFixed(1);
    const shown = relative(process.cwd(), mp3);
    console.log(`✓ ${shown.startsWith("..") ? mp3 : shown}  (${kb} KB)`);
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
