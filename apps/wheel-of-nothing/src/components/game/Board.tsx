"use client";

// Flip-tile puzzle board. It measures its own container (ResizeObserver) and picks the
// largest tile that fits, instead of assuming a 16:9 screen (plan 8.6, source bug B15).
// Words never split across lines.

import { useEffect, useRef, useState } from "react";
import { fitTile, type Size } from "../../lib/fit-tile.ts";

/** Screen-reader text: revealed letters, blanks for hidden ones. */
export function boardText(words: readonly (readonly (string | null)[])[]): string {
  const hidden = words.flat().filter((ch) => ch === null).length;
  const text = words.map((w) => w.map((ch) => ch ?? "blank").join(" ")).join(", next word: ");
  return `Puzzle board, ${words.length} word${words.length === 1 ? "" : "s"}, ${hidden} hidden letter${hidden === 1 ? "" : "s"}: ${text}`;
}

const COMPACT_HEIGHT = 170;

interface BoardProps {
  words: (string | null)[][];
  lastLetter: string | null;
  /** Phone size: smaller tiles and borders. */
  compact?: boolean;
}

export function Board({ words, lastLetter, compact = false }: BoardProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<Size>({ w: 0, h: 0 });

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setBox((prev) =>
        Math.abs(prev.w - r.width) < 1 && Math.abs(prev.h - r.height) < 1
          ? prev
          : { w: r.width, h: r.height },
      );
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // A tile is never wider than ~1/9 of the box (long phrases shrink), nor taller than it fits.
  const maxSize = compact ? 34 : Math.max(12, Math.min(box.w * 0.104, box.h / 1.3, 110));
  // Phones fit into a fixed-height box and then shrink to the tiles they need.
  const fitBox = compact ? { w: box.w, h: COMPACT_HEIGHT } : box;
  const size =
    box.w > 0
      ? fitTile(
          words.map((w) => w.length),
          fitBox,
          maxSize,
        )
      : 0;

  let order = 0;
  return (
    <div className={`board-box${compact ? " is-compact" : ""}`} ref={ref}>
      <div
        className={`board${compact ? " board-compact" : ""}`}
        style={{ "--tile": `${size.toFixed(2)}px` }}
        role="img"
        aria-label={boardText(words)}
        data-testid="board"
      >
        {size > 0 &&
          words.map((word, wi) => (
            <div className="board-word" key={wi}>
              {word.map((ch, ci) => {
                const revealed = ch !== null;
                const delay = revealed && ch === lastLetter ? order++ * 0.28 : 0;
                return (
                  <div className={`tile${revealed ? " is-revealed" : ""}`} key={ci}>
                    <div className="tile-inner" style={{ transitionDelay: `${delay}s` }}>
                      <div className="tile-face tile-front" />
                      <div className="tile-face tile-back">{ch ?? ""}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
      </div>
    </div>
  );
}
