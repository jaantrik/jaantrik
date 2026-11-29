// Light shape check for frames from the room. The server is trusted, so this only guards
// against garbage (proxies, a future protocol version) rather than validating every field.

import { HEARTBEAT_PONG, type ServerMessage } from "../protocol/messages.ts";

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

const str = (v: unknown): v is string => typeof v === "string";
const strOrNull = (v: unknown): v is string | null => v === null || typeof v === "string";

function isServerMessage(m: Record<string, unknown>): m is ServerMessage & Record<string, unknown> {
  switch (m["type"]) {
    case "welcome":
      return (m["role"] === "host" || m["role"] === "player") && str(m["code"]);
    case "state":
      return isRecord(m["state"]) && str(m["state"]["phase"]) && Array.isArray(m["state"]["teams"]);
    case "fx":
      return isRecord(m["fx"]) && str(m["fx"]["type"]);
    case "you":
      return strOrNull(m["teamId"]) && (m["token"] === undefined || str(m["token"]));
    case "toast":
      return str(m["text"]);
    case "reclaimRequest":
      return str(m["requestId"]) && str(m["teamId"]) && str(m["teamName"]);
    case "reclaimCleared":
      return str(m["requestId"]);
    case "error":
      return str(m["code"]) && str(m["message"]);
    default:
      return false;
  }
}

/** Parse one text frame; null for heartbeats, malformed JSON and unknown messages. */
export function parseServerMessage(raw: string): ServerMessage | null {
  if (raw === HEARTBEAT_PONG) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  return isRecord(data) && isServerMessage(data) ? data : null;
}
