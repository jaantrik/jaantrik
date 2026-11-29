// The optional "Join our Wi-Fi" QR (owner decision D1). Built entirely in the host's
// browser: the details are never sent to the server, logged or put in a URL.

import type { WifiDetails } from "../client/storage.ts";

/** Escape the characters the Wi-Fi QR format reserves: \ ; , : " */
export function escapeWifi(value: string): string {
  return value.replace(/([\\;,:"])/g, "\\$1");
}

/** The `WIFI:` payload phones understand, e.g. `WIFI:T:WPA;S:Home;P:secret;;`. */
export function wifiQrPayload({ ssid, password, security }: WifiDetails): string {
  const pass = security === "nopass" ? "" : `P:${escapeWifi(password)};`;
  return `WIFI:T:${security};S:${escapeWifi(ssid)};${pass};`;
}
