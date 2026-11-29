import type { Standing } from "../../protocol/types.ts";

const TIERS: Record<number, { cls: string; label: string; medal: string }> = {
  1: { cls: "tier-gold", label: "1st", medal: "🥇" },
  2: { cls: "tier-silver", label: "2nd", medal: "🥈" },
  3: { cls: "tier-bronze", label: "3rd", medal: "🥉" },
};

export function medalFor(place: number | undefined): string {
  return place === undefined ? "🎈" : (TIERS[place]?.medal ?? "🎈");
}

/** Final standings: 2nd–1st–3rd on blocks, everyone else as chips. */
export function Podium({ standings }: { standings: Standing[] }) {
  if (!standings.length) return null;
  const top = standings.slice(0, 3);
  const rest = standings.slice(3);
  const visual = [top[1], top[0], top[2]].filter((s): s is Standing => s !== undefined);

  return (
    <div className="podium-wrap" data-card>
      <ol className="podium" aria-label="Podium">
        {visual.map((s) => {
          const tier = TIERS[s.place] ?? { cls: "", label: `#${s.place}`, medal: "" };
          return (
            <li
              key={s.id}
              className={`podium-col ${tier.cls}`}
              style={{ "--team": s.color }}
              aria-label={`${tier.label} place: ${s.name}, ${s.total.toLocaleString()} points`}
            >
              {s.place === 1 && (
                <div className="crown" aria-hidden="true">
                  👑
                </div>
              )}
              <div className="podium-name pop-card">{s.name}</div>
              <div className="podium-score">{s.total.toLocaleString()} pts</div>
              <div className="podium-block" aria-hidden="true">
                <span className="podium-medal">{tier.medal}</span>
                <span className="podium-place">{tier.label}</span>
              </div>
            </li>
          );
        })}
      </ol>
      {rest.length > 0 && (
        <ol className="podium-rest" aria-label="Other places">
          {rest.map((s) => (
            <li key={s.id} className="rest-chip pop-card" style={{ "--team": s.color }}>
              <span className="rest-place">#{s.place}</span>
              <span className="rest-name">{s.name}</span>
              <span className="rest-score">{s.total.toLocaleString()}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
