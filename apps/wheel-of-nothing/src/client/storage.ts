// localStorage under namespaced keys: every app on jaantrik.dev shares one origin.
// Storage can be missing or throw (private mode, blocked site data, quota), so every
// access is wrapped, and what can't be saved is kept in memory until the page closes.

const PREFIX = "jaantrik.wheel-of-nothing";

export const storageKeys = {
  host: (code: string) => `${PREFIX}.host.${code}`,
  team: (code: string) => `${PREFIX}.team.${code}`,
  sound: `${PREFIX}.sound`,
  wifi: `${PREFIX}.wifi`,
  tagline: `${PREFIX}.tagline`,
} as const;

function store(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** Changes storage refused, kept for this visit. null marks a removal. */
const unsaved = new Map<string, string | null>();

export function readItem(key: string): string | null {
  const pending = unsaved.get(key);
  if (pending !== undefined) return pending;
  try {
    return store()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function change(key: string, value: string | null): void {
  try {
    const storage = store();
    if (storage) {
      if (value === null) storage.removeItem(key);
      else storage.setItem(key, value);
      unsaved.delete(key);
      return;
    }
  } catch {
    // Remembered below instead.
  }
  unsaved.set(key, value);
}

export function writeItem(key: string, value: string): void {
  change(key, value);
}

export function removeItem(key: string): void {
  change(key, null);
}

/** Parse JSON from storage, or null if missing or malformed. */
export function readJson(key: string): unknown {
  const raw = readItem(key);
  if (raw === null) return null;
  try {
    const value: unknown = JSON.parse(raw);
    return value;
  } catch {
    return null;
  }
}

// ── typed records ──

export interface TeamClaim {
  teamId: string;
  token: string;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function loadHostToken(code: string): string | null {
  return readItem(storageKeys.host(code));
}

export function saveHostToken(code: string, token: string): void {
  writeItem(storageKeys.host(code), token);
}

export function loadTeamClaim(code: string): TeamClaim | null {
  const v = readJson(storageKeys.team(code));
  if (!isRecord(v)) return null;
  const { teamId, token } = v;
  return typeof teamId === "string" && typeof token === "string" ? { teamId, token } : null;
}

export function saveTeamClaim(code: string, claim: TeamClaim | null): void {
  if (claim) writeItem(storageKeys.team(code), JSON.stringify(claim));
  else removeItem(storageKeys.team(code));
}

/** Sound is on unless the host turned it off. */
export function loadSoundPref(): boolean {
  return readItem(storageKeys.sound) !== "off";
}

export function saveSoundPref(on: boolean): void {
  writeItem(storageKeys.sound, on ? "on" : "off");
}

export type WifiSecurity = "WPA" | "WEP" | "nopass";

export interface WifiDetails {
  ssid: string;
  password: string;
  security: WifiSecurity;
}

/** Only stored when the host opts in with "Remember on this device". Never sent anywhere. */
export function loadWifi(): WifiDetails | null {
  const v = readJson(storageKeys.wifi);
  if (!isRecord(v)) return null;
  const { ssid, password, security } = v;
  if (typeof ssid !== "string" || typeof password !== "string") return null;
  if (security !== "WPA" && security !== "WEP" && security !== "nopass") return null;
  return { ssid, password, security };
}

export function saveWifi(details: WifiDetails | null): void {
  if (details) writeItem(storageKeys.wifi, JSON.stringify(details));
  else removeItem(storageKeys.wifi);
}
