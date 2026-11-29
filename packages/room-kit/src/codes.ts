// Short room codes that people read off a screen and type on a phone.

export interface RoomCodeFormat {
  /** Characters to draw from. Leave out look-alikes such as 0/O and 1/I/L. */
  alphabet: string;
  length: number;
}

/**
 * A random code. Uses rejection sampling so every character is equally likely,
 * whatever the alphabet size.
 */
export function generateRoomCode({ alphabet, length }: RoomCodeFormat): string {
  const size = alphabet.length;
  if (size < 2 || size > 256) throw new RangeError("alphabet must have 2 to 256 characters");
  // Largest multiple of `size` that fits in a byte; bytes at or above it are redrawn.
  const limit = 256 - (256 % size);
  let code = "";
  while (code.length < length) {
    for (const byte of crypto.getRandomValues(new Uint8Array(length * 2))) {
      if (byte >= limit) continue;
      code += alphabet[byte % size];
      if (code.length === length) break;
    }
  }
  return code;
}

export class RoomCodeExhaustedError extends Error {
  constructor(attempts: number) {
    super(`no free room code after ${attempts} attempts`);
    this.name = "RoomCodeExhaustedError";
  }
}

/**
 * Draw codes until `claim` accepts one (it returns false when the code is taken).
 * Returns the claimed code and whatever `claim` produced for it.
 */
export async function claimRoomCode<T>(
  format: RoomCodeFormat,
  claim: (code: string) => Promise<T | false>,
  { attempts = 5 }: { attempts?: number } = {},
): Promise<{ code: string; value: T }> {
  for (let i = 0; i < attempts; i++) {
    const code = generateRoomCode(format);
    const value = await claim(code);
    if (value !== false) return { code, value };
  }
  throw new RoomCodeExhaustedError(attempts);
}
