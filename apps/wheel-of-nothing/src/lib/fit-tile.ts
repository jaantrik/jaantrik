// How big the puzzle board can draw its tiles.

export interface Size {
  w: number;
  h: number;
}

/** Largest tile (px) whose word-wrapped layout fits `box`. */
export function fitTile(lengths: readonly number[], box: Size, maxSize: number): number {
  const minSize = maxSize * 0.3;
  for (let s = maxSize; s > minSize; s -= maxSize * 0.02) {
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
  // A very long word shrinks further rather than being clipped.
  const longest = Math.max(1, ...lengths);
  return Math.min(minSize, box.w / (longest * 1.1 - 0.1));
}
