import type { PublicState } from "../../protocol/types.ts";

type LiveSettings = PublicState["settings"];

export function clockText(s: LiveSettings): string {
  if (s.turnTimeLimitMs <= 0) return "No turn clock";
  return `⏰ ${s.turnTimeLimitMs / 1000} s per move, ${s.solveTimeLimitMs / 1000} s to solve`;
}

export function capText(s: LiveSettings): string {
  return s.maxConsonantsPerTurn > 0
    ? `🎯 Up to ${s.maxConsonantsPerTurn} correct consonants per turn`
    : "🎯 Unlimited consonants per turn";
}

/** How to play, with the live settings (they change in the lobby). */
export function HowToStrip({ settings: s }: { settings: LiveSettings }) {
  const steps: [icon: string, title: string, body: string][] = [
    [
      "🎡",
      "Spin & pick a consonant",
      "Earn the wheel value for every time it appears. Keep going while you hit!",
    ],
    ["🅰️", `Buy a vowel (-${s.vowelCost})`, "Spend from your round bank to reveal a vowel."],
    ["💡", `Hint (-${s.hintCost})`, "Once per round, puts a clue up on the big screen."],
    [
      "🧠",
      "Solve it",
      `Bank your round points (at least ${s.minSolveBonus}). A wrong answer passes the turn.`,
    ],
  ];
  return (
    <section className="howto" aria-label="How to play">
      {steps.map(([icon, title, body]) => (
        <div className="howto-step pop-card" key={title} data-card>
          <div className="howto-icon" aria-hidden="true">
            {icon}
          </div>
          <div>
            <div className="howto-title">{title}</div>
            <div className="howto-body">{body}</div>
          </div>
        </div>
      ))}
      <p className="howto-rules">
        <span>💸 BANKRUPT wipes your round bank</span>
        <span>⛔ LOSE A TURN</span>
        <span>🛡️ FREE SPIN saves you once</span>
        <span>{capText(s)}</span>
        <span>{clockText(s)}</span>
        {s.trailingTeamStarts && <span>🐢 Lowest score starts each round</span>}
      </p>
    </section>
  );
}
