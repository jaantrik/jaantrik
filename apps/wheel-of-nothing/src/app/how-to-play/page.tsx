import type { Metadata } from "next";
import Link from "next/link";
import { Analytics } from "../../components/Analytics.tsx";
import { Logo } from "../../components/Logo.tsx";
import { MAX_TEAMS, WHEEL_SEGMENTS } from "../../engine/constants.ts";
import { CLOCK_PRESETS, DEFAULT_SETTINGS, HOST_SETTING_LIMITS } from "../../engine/settings.ts";
import { GAME_NAME, GAME_URL } from "../site.ts";
import "../content.css";

export const metadata: Metadata = {
  title: "How to play",
  description: `The full rules of ${GAME_NAME}: set up a big screen and phones, spin the wheel, guess letters, buy vowels, solve the puzzle and win absolutely nothing.`,
  alternates: { canonical: `${GAME_URL}how-to-play/` },
};

// Every number on this page comes from the engine, so the rules can't drift from the game.
const S = DEFAULT_SETTINGS;
const L = HOST_SETTING_LIMITS;

const points = (n: number): string => n.toLocaleString("en-US");
const seconds = (ms: number): string => `${Math.round(ms / 1000)} seconds`;

const values = WHEEL_SEGMENTS.filter((s) => typeof s === "number");
const lowest = Math.min(...values);
const highest = Math.max(...values);
const valueSlices = [...new Set(values)].toSorted((a, b) => a - b);
const countOf = (name: string): number => WHEEL_SEGMENTS.filter((s) => s === name).length;
const slices = (n: number): string => (n === 1 ? "1 slice" : `${n} slices`);
const example = valueSlices[Math.floor(valueSlices.length / 2)] ?? highest;

const capChoices = L.maxConsonantsPerTurn.map((n) => (n === 0 ? "no limit" : String(n)));
const clockLine = (ms: { turnTimeLimitMs: number; solveTimeLimitMs: number }): string =>
  `${seconds(ms.turnTimeLimitMs)} per decision, ${seconds(ms.solveTimeLimitMs)} to type an answer`;

const range = ({ min, max }: { min: number; max: number }): string =>
  `${points(min)}–${points(max)}`;
const rangeStep = (r: { min: number; max: number; step: number }): string =>
  `${range(r)}, in steps of ${r.step}`;

const SECTIONS = [
  ["setup", "Setting up"],
  ["turn", "Taking a turn"],
  ["wheel", "The wheel"],
  ["solving", "Solving"],
  ["fair-play", "Fair play"],
  ["tie-breaker", "Tie-breaker"],
  ["settings", "Host settings"],
] as const;

export default function Page() {
  return (
    <main className="page content">
      <header>
        <div className="content-top">
          <Link href="/" aria-label={`${GAME_NAME} home`}>
            <Logo size="sm" as="div" />
          </Link>
          <Link href="/" className="pop-btn content-back">
            ← Home
          </Link>
        </div>
        <h1>How to play</h1>
        <p className="content-lede">
          Teams take turns spinning a wheel, guessing letters and racing to solve a hidden phrase.
          The prize is nothing at all, but the bragging rights are enormous.
        </p>
      </header>

      <nav className="pop-card content-toc" aria-labelledby="toc-title">
        <h2 id="toc-title">On this page</h2>
        <ol>
          {SECTIONS.map(([id, title]) => (
            <li key={id}>
              <a href={`#${id}`}>{title}</a>
            </li>
          ))}
        </ol>
      </nav>

      <section id="setup" className="pop-card content-section" aria-labelledby="setup-title">
        <h2 id="setup-title">Setting up</h2>
        <ul>
          <li>
            <strong>One big screen.</strong> Open {GAME_NAME} on a laptop, TV or projector that
            everyone can see and choose <em>Host a game</em>. This screen shows the wheel, the
            puzzle board and the scores.
          </li>
          <li>
            <strong>Phones are the controllers.</strong> The big screen shows a room code and a QR
            code. Each team scans the QR code (or opens the site and types the code) on one phone.
          </li>
          <li>
            <strong>1 to {MAX_TEAMS} teams.</strong> Each team picks a nickname. A team can be one
            person, a couple or a whole sofa.
          </li>
          <li>
            <strong>Wi-Fi QR (optional).</strong> The host can show a second QR code that joins
            guests to your Wi-Fi, so nobody has to spell out the password.
          </li>
          <li>
            A game lasts {S.totalRounds} rounds by default. Each round is a new puzzle with a
            category shown on the board.
          </li>
        </ul>
      </section>

      <section id="turn" className="pop-card content-section" aria-labelledby="turn-title">
        <h2 id="turn-title">Taking a turn</h2>
        <p>When it&apos;s your team&apos;s turn, your phone lights up. You can do one of these:</p>
        <h3>Spin and call a consonant</h3>
        <p>
          Spin the wheel, then pick a consonant. If it&apos;s in the puzzle, you earn{" "}
          <strong>the slice value × the number of times the letter appears</strong>, added to your
          round bank, and you keep going. Landing on {points(example)} and calling a letter that
          appears twice earns {points(example * 2)}. If the letter isn&apos;t there, the turn passes
          to the next team (unless a <a href="#wheel">shield</a> saves you).
        </p>
        <h3>Buy a vowel</h3>
        <p>
          Pay {points(S.vowelCost)} from your round bank to reveal a vowel (A, E, I, O or U). If the
          vowel isn&apos;t in the puzzle, the points are still spent and the turn passes (unless a
          shield saves you).
        </p>
        <h3>Buy the hint</h3>
        <p>
          Stuck? Pay {points(S.hintCost)} from your round bank to reveal a hint on the big screen.
          The hint can be bought once per round, and once it&apos;s out, everyone gets to read it.
        </p>
        <h3>Solve</h3>
        <p>
          Think you know it? Type the whole answer on your phone. See <a href="#solving">Solving</a>{" "}
          for what you win.
        </p>
        <h3>Pass</h3>
        <p>Not feeling lucky? Hand the turn to the next team.</p>
      </section>

      <section id="wheel" className="pop-card content-section" aria-labelledby="wheel-title">
        <h2 id="wheel-title">The wheel</h2>
        <p>
          The wheel has {WHEEL_SEGMENTS.length} slices, and every slice is equally likely. Most are
          point values from {points(lowest)} to {points(highest)}:
        </p>
        <ul className="content-chips" aria-label="Point values on the wheel">
          {valueSlices.map((v) => (
            <li key={v}>{points(v)}</li>
          ))}
        </ul>
        <p>The rest are special:</p>
        <ul>
          <li>
            <strong>BANKRUPT</strong> ({slices(countOf("BANKRUPT"))}): your round bank drops to 0
            and the turn passes. Points already in your game total are safe.
          </li>
          <li>
            <strong>LOSE A TURN</strong> ({slices(countOf("LOSE A TURN"))}): the turn passes to the
            next team. Your round bank is untouched.
          </li>
          <li>
            <strong>FREE SPIN</strong> ({slices(countOf("FREE SPIN"))}): you earn a{" "}
            <strong>shield</strong> and spin again. A shield saves you once from BANKRUPT, LOSE A
            TURN or a letter that isn&apos;t in the puzzle: you keep your turn (and your bank)
            instead. Shields are used up automatically and carry over from round to round.
          </li>
        </ul>
      </section>

      <section id="solving" className="pop-card content-section" aria-labelledby="solving-title">
        <h2 id="solving-title">Solving</h2>
        <ul>
          <li>
            A correct answer wins the round. You bank{" "}
            <strong>your round bank or {points(S.minSolveBonus)}, whichever is higher</strong>, into
            your game total. Solving early with an empty bank still pays.
          </li>
          <li>Everyone else&apos;s round bank goes back to 0. Only the solver keeps anything.</li>
          <li>A wrong answer passes the turn. Shields don&apos;t cover a wrong answer.</li>
          <li>
            Answers ignore upper and lower case and punctuation, so <kbd>dont stop</kbd> matches
            DON&apos;T STOP. Spaces between words do matter: <kbd>ICECREAM</kbd> won&apos;t match
            ICE CREAM.
          </li>
          <li>
            After the last round, the team with the highest total wins. Their prize: absolutely
            nothing.
          </li>
        </ul>
      </section>

      <section
        id="fair-play"
        className="pop-card content-section"
        aria-labelledby="fair-play-title"
      >
        <h2 id="fair-play-title">Fair play</h2>
        <p>A few rules keep one lucky team from running away with the game.</p>
        <h3>Spin limit</h3>
        <p>
          {S.maxConsonantsPerTurn === 0
            ? "There's no limit by default. If the host sets one, then after that many correct consonants in a single turn "
            : `After ${S.maxConsonantsPerTurn} correct consonants in a single turn, `}
          you can&apos;t spin again, so you solve, buy a vowel or pass. Buying a vowel doesn&apos;t
          count towards the limit, and the count starts again on your next turn.
        </p>
        <h3>Lowest score starts</h3>
        <p>
          Round 1 goes in the order teams joined. From round 2 on, the team with the lowest total
          starts the round (ties for last take it in turns), so trailing teams get the first shot at
          the new puzzle. The host can switch this off.
        </p>
        <h3>Turn clock</h3>
        <p>
          A clock stops anyone from stalling. When it runs out, the turn passes. It waits if every
          team in play is offline. The host picks one of three presets:
        </p>
        <ul>
          <li>
            <strong>Off</strong>: no clock at all.
          </li>
          <li>
            <strong>Relaxed</strong>: {clockLine(CLOCK_PRESETS.relaxed)}.
          </li>
          <li>
            <strong>Normal</strong>: {clockLine(CLOCK_PRESETS.normal)}.
          </li>
        </ul>
        <h3>Offline phones</h3>
        <p>
          If a team&apos;s phone has been offline for more than {seconds(S.autoSkipOfflineAfterMs)},
          that team is skipped when the turn passes. They rejoin the rotation as soon as the phone
          reconnects.
        </p>
      </section>

      <section
        id="tie-breaker"
        className="pop-card content-section"
        aria-labelledby="tie-breaker-title"
      >
        <h2 id="tie-breaker-title">Tie-breaker</h2>
        <p>
          If two or more teams are tied for first after the last round, they play one extra{" "}
          <strong>sudden-death</strong> round. Only the tied teams take part, and the first team to
          solve the puzzle wins the game.
        </p>
      </section>

      <section id="settings" className="pop-card content-section" aria-labelledby="settings-title">
        <h2 id="settings-title">Host settings</h2>
        <p>
          The host can tweak the game in the lobby or between games. Settings are locked while a
          game is running, so nobody can move the goalposts mid-round.
        </p>
        <div className="content-table-wrap">
          <table className="content-table">
            <caption className="visually-hidden">Host settings, defaults and choices</caption>
            <thead>
              <tr>
                <th scope="col">Setting</th>
                <th scope="col">Default</th>
                <th scope="col">Choices</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">Turn clock</th>
                <td>{S.clock === "off" ? "Off" : S.clock === "relaxed" ? "Relaxed" : "Normal"}</td>
                <td>Off, Relaxed or Normal</td>
              </tr>
              <tr>
                <th scope="row">Spin limit (correct consonants per turn)</th>
                <td>{S.maxConsonantsPerTurn === 0 ? "No limit" : S.maxConsonantsPerTurn}</td>
                <td>{capChoices.join(", ")}</td>
              </tr>
              <tr>
                <th scope="row">Lowest score starts each round</th>
                <td>{S.trailingTeamStarts ? "On" : "Off"}</td>
                <td>On or off</td>
              </tr>
              <tr>
                <th scope="row">Rounds</th>
                <td>{S.totalRounds}</td>
                <td>{range(L.totalRounds)}</td>
              </tr>
              <tr>
                <th scope="row">Vowel cost</th>
                <td>{points(S.vowelCost)}</td>
                <td>{rangeStep(L.vowelCost)}</td>
              </tr>
              <tr>
                <th scope="row">Hint cost</th>
                <td>{points(S.hintCost)}</td>
                <td>{rangeStep(L.hintCost)}</td>
              </tr>
              <tr>
                <th scope="row">Minimum solve bonus</th>
                <td>{points(S.minSolveBonus)}</td>
                <td>{rangeStep(L.minSolveBonus)}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p>
          The rules above describe the default settings. If your host changed them, the big screen
          and your phone always show the current values.
        </p>
      </section>

      <footer className="content-footer">
        <Link href="/" className="pop-btn pop-yellow">
          ← Back home
        </Link>
        <Link href="/privacy/" className="pop-btn">
          Privacy
        </Link>
      </footer>
      <Analytics />
    </main>
  );
}
