// Helpers for hibernatable WebSockets. A socket's identity (who it is, which team) lives in its
// attachment, which survives hibernation; in-memory maps do not.

/** The part of a Workers WebSocket that holds an attachment. */
export interface AttachableSocket {
  serializeAttachment(value: unknown): void;
  deserializeAttachment(): unknown;
}

/** Typed access to socket attachments, checked on the way out. */
export interface AttachmentAccessor<T> {
  /** The attachment, or null if there is none or it doesn't have the expected shape. */
  get(socket: AttachableSocket): T | null;
  set(socket: AttachableSocket, value: T): void;
  /** Apply `change` to the current attachment and store the result. No-op without one. */
  update(socket: AttachableSocket, change: (current: T) => T): T | null;
}

/** Runtime limit on a serialized attachment. */
export const MAX_ATTACHMENT_BYTES = 2048;

export function attachmentAccessor<T>(
  isValid: (value: unknown) => value is T,
): AttachmentAccessor<T> {
  const get = (socket: AttachableSocket): T | null => {
    const value = socket.deserializeAttachment();
    return isValid(value) ? value : null;
  };
  const set = (socket: AttachableSocket, value: T): void => {
    socket.serializeAttachment(value);
  };
  return {
    get,
    set,
    update(socket, change) {
      const current = get(socket);
      if (current === null) return null;
      const next = change(current);
      set(socket, next);
      return next;
    },
  };
}

const encoder = new TextEncoder();

/**
 * A client frame as text, or null if it is binary or larger than `maxBytes` (UTF-8).
 * Check the size before parsing, so oversized frames cost nothing.
 */
export function textFrame(message: string | ArrayBuffer, maxBytes: number): string | null {
  if (typeof message !== "string") return null;
  // Each UTF-16 unit is at most 3 UTF-8 bytes, so most frames skip the encode.
  if (message.length * 3 <= maxBytes) return message;
  if (message.length > maxBytes) return null;
  return encoder.encode(message).length <= maxBytes ? message : null;
}
