"use client";

import { useState } from "react";
import { TAGLINES } from "../../content/taglines.ts";

/** Shows one tagline; a button deals the next (no auto-rotation, so nothing moves on its own). */
export function TaglineRotator() {
  const [index, setIndex] = useState(0);
  const tagline = TAGLINES[index] ?? "";

  return (
    <div className="lp-tagline">
      <p className="lp-tagline-text" aria-live="polite">
        {tagline}
      </p>
      <button
        type="button"
        className="lp-tagline-btn"
        onClick={() => setIndex((i) => (i + 1) % TAGLINES.length)}
      >
        Another tagline, please
      </button>
    </div>
  );
}
