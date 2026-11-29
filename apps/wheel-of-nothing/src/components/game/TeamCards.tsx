import type { PublicState } from "../../protocol/types.ts";

/** Score cards for the teams in this game. */
export function TeamCards({ state }: { state: PublicState }) {
  const shown = state.teams.filter((t) => state.gameTeamIds.includes(t.id));
  return (
    <ul className="team-row" aria-label="Scores">
      {shown.map((t) => {
        const active = t.id === state.currentTeamId;
        const next = !active && t.id === state.nextTeamId;
        const out = !state.activeTeamIds.includes(t.id); // sitting out a tie-breaker
        return (
          <li
            key={t.id}
            className={`team-card pop-card${active ? " is-active" : ""}${out ? " is-out" : ""}`}
            style={{ "--team": t.color }}
            data-card
            aria-current={active ? "true" : undefined}
          >
            <div className="team-card-head">
              <span className="team-name">{t.name}</span>
              <span className="team-badges">
                {t.shields > 0 && (
                  <span
                    className="badge-shield"
                    title="Free Spin shield"
                    aria-label={`${t.shields} Free Spin shield${t.shields > 1 ? "s" : ""}`}
                  >
                    🛡️{t.shields > 1 ? `×${t.shields}` : ""}
                  </span>
                )}
                {!t.connected && (
                  <span className="badge-offline" title="Phone offline" aria-label="Phone offline">
                    📵
                  </span>
                )}
              </span>
            </div>
            <div className="team-scores">
              <div>
                <div className="score-label">Round</div>
                <div className="score-val">{t.roundBank.toLocaleString()}</div>
              </div>
              <div className="align-end">
                <div className="score-label">Total</div>
                <div className="score-val score-total">{t.total.toLocaleString()}</div>
              </div>
            </div>
            {active && <div className="turn-flag">▼ UP NOW</div>}
            {next && <div className="turn-flag next-flag">NEXT UP</div>}
            {out && <span className="visually-hidden">(sitting out the tie-breaker)</span>}
          </li>
        );
      })}
    </ul>
  );
}
