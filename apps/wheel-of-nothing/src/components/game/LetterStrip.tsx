import type { PublicBoard } from "../../protocol/types.ts";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

/** A–Z with guessed letters marked: hits (mint, ✓) and misses (coral, struck through). */
export function LetterStrip({ guessed, board }: { guessed: string[]; board: PublicBoard | null }) {
  const revealed = new Set(board ? board.words.flat() : []);
  return (
    <ul className="letters-strip" aria-label="Letters called" data-card>
      {ALPHABET.map((L) => {
        const used = guessed.includes(L);
        const hit = used && revealed.has(L);
        const status = used ? (hit ? "in the puzzle" : "not in the puzzle") : "not called yet";
        return (
          <li
            key={L}
            className={`letter-chip${used ? (hit ? " is-hit" : " is-miss") : ""}`}
            aria-label={`${L}, ${status}`}
          >
            {L}
          </li>
        );
      })}
    </ul>
  );
}
