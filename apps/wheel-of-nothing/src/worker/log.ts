// Failures that would otherwise pass silently, written to Workers Logs. Uncaught exceptions are
// logged by the runtime already. Never add a room code, token, nickname, guess or IP address.

export type ErrorEvent =
  | "turnstile_unavailable"
  | "room_codes_exhausted"
  | "room_unreadable"
  | "socket_error"
  | "stats_write_failed";

/** `reason` must be a fixed code or an error's class name, never a message or user input. */
export function logError(event: ErrorEvent, reason?: string): void {
  console.error({ event, reason });
}

export function errorName(cause: unknown): string {
  return cause instanceof Error ? cause.name : typeof cause;
}
