// How big the puzzle board can draw its tiles.

export interface Size {
  w: number;
  h: number;
}

/**
 * Largest tile (px) whose word-wrapped layout fits `box`. A very long phrase gets tiles as
 * small as it takes: small letters are better than clipped ones.
 */
export function fitTile(lengths: readonly number[], box: Size, maxSize: number): number {
  const step = maxSize * 0.02;
  for (let s = maxSize; s > step; s -= step) {
    const wordW = (len: number) => len * s + (len - 1) * s * 0.1;
    const gap = s * 0.75;
    let rows = 1;
    let line = 0;
    let fits = true;
    for (const len of lengths) {
      const ww = wordW(len);
      if (ww > box.w) {
        fits = false;
        break;
      }
      if (line === 0) line = ww;
      else if (line + gap + ww <= box.w) line += gap + ww;
      else {
        rows++;
        line = ww;
      }
    }
    const height = rows * s * 1.2 + (rows - 1) * s * 0.22;
    if (fits && height <= box.h) return s;
  }
  return step;
}
