import type { Metadata } from "next";
import Link from "next/link";
import { Analytics } from "../components/Analytics.tsx";
import { Logo } from "../components/Logo.tsx";
import { SpinToy } from "../components/landing/SpinToy.tsx";
import { TaglineRotator } from "../components/landing/TaglineRotator.tsx";
import { WheelArt, WheelPointer } from "../components/landing/WheelArt.tsx";
import { TAGLINES } from "../content/taglines.ts";
import { MAX_TEAMS, WHEEL_SEGMENTS } from "../engine/constants.ts";
import { CLOCK_PRESETS, DEFAULT_SETTINGS, HOST_SETTING_LIMITS } from "../engine/settings.ts";
import { GAME_DESCRIPTION, GAME_NAME, GAME_PATH, GAME_URL, SITE_URL } from "./site.ts";
import "./landing.css";

export const metadata: Metadata = {
  title: { absolute: `${GAME_NAME}: the free party word game where you win nothing` },
  description: GAME_DESCRIPTION,
};

const REPO_URL = "https://github.com/jaantrik/jaantrik";

// The links to the game screens are plain <a> on purpose: they load a fresh page, which leaves
// this page's analytics script behind. A <Link> would carry it into the game.

const values = WHEEL_SEGMENTS.filter((s): s is number => typeof s === "number");
const MIN_VALUE = Math.min(...values);
const MAX_VALUE = Math.max(...values);
const BANKRUPTS = WHEEL_SEGMENTS.filter((s) => s === "BANKRUPT").length;
const ROUNDS = HOST_SETTING_LIMITS.totalRounds;
const S = DEFAULT_SETTINGS;
const relaxedSec = CLOCK_PRESETS.relaxed.turnTimeLimitMs / 1000;
const normalSec = CLOCK_PRESETS.normal.turnTimeLimitMs / 1000;

const jsonLd = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: GAME_NAME,
  url: GAME_URL,
  description: GAME_DESCRIPTION,
  applicationCategory: "GameApplication",
  operatingSystem: "Any (runs in a web browser)",
  browserRequirements: "Requires a modern web browser",
  isAccessibleForFree: true,
  license: "https://www.gnu.org/licenses/agpl-3.0.html",
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  publisher: { "@type": "Organization", name: "Jaantrik", url: SITE_URL },
};

const steps = [
  {
    title: "Open it on the big screen",
    body: "The host opens the game on a TV, laptop or tablet. That screen becomes the wheel, the board and the drama.",
    color: "pop-coral",
  },
  {
    title: "Everyone grabs a phone",
    body: "Scan the QR code or type the room code, then pick a team nickname. Your phone is now the controller.",
    color: "pop-yellow",
  },
  {
    title: "Spin, guess, gloat",
    body: "Spin the wheel, call letters, solve the puzzle. The winner gets a podium, confetti and absolutely nothing else.",
    color: "pop-mint",
  },
];

const features = [
  {
    icon: "📱",
    title: "No app, no accounts",
    body: "Phones join from the browser. Nobody downloads anything or remembers a password.",
  },
  {
    icon: "👯",
    title: `1 to ${MAX_TEAMS} teams`,
    body: "Couples, families, flatmates, rival departments. Every team picks a nickname.",
  },
  {
    icon: "🎚️",
    title: `${ROUNDS.min} to ${ROUNDS.max} rounds`,
    body: `Default is ${S.totalRounds}: long enough for a comeback, short enough to stay friends.`,
  },
  {
    icon: "📶",
    title: "Wi-Fi QR in the lobby",
    body: "Optional: guests scan to join your Wi-Fi instead of burning mobile data. The details never leave your browser.",
  },
  {
    icon: "🎉",
    title: "Sounds, confetti, podium",
    body: "Every BANKRUPT gets the groan it deserves. Every win gets an over-the-top celebration.",
  },
  {
    icon: "🎙️",
    title: "It hosts itself",
    body: "Banners say whose turn it is and what to do next, with countdowns. Nobody has to be the rules person.",
  },
  {
    icon: "🔒",
    title: "Private by design",
    body: "Nicknames only. No tracking cookies. Rooms are deleted once they go idle.",
  },
  {
    icon: "💛",
    title: "Free and open source",
    body: "AGPL licensed and part of Jaantrik.dev. No ads, no upsells, no premium wheel.",
  },
];

const fairPlay = [
  {
    title: `${S.maxConsonantsPerTurn} correct consonants, max`,
    body: "Then you solve, buy a vowel or pass. No team clears the board while everyone else watches.",
  },
  {
    title: "Lowest score starts",
    body: "The team at the bottom opens the next round. Comebacks are a feature.",
  },
  {
    title: "Optional turn clock",
    body: `Off, Relaxed (${relaxedSec} s) or Normal (${normalSec} s). Ends the "hmm, let me think" filibuster.`,
  },
  {
    title: "Sudden-death tie-breaker",
    body: "Level on points at the end? A sudden-death decider settles it. Nobody shares a trophy of nothing.",
  },
];

const perfectFor = [
  { title: "Date nights", body: "Two players, one couch, zero mercy.", color: "pop-coral" },
  {
    title: "Family gatherings",
    body: "Grandma versus the group chat. Finally, a fair fight.",
    color: "pop-yellow",
  },
  {
    title: "Office parties",
    body: "Team building, except the team is trying to bankrupt you.",
    color: "pop-mint",
  },
  {
    title: "Long-distance calls",
    body: "Share the big screen on a video call; everyone plays from their own phone.",
    color: "pop-lavender",
  },
];

const faqs = [
  {
    q: "What do I actually win?",
    a: "Nothing. It is in the name. You do get points, a podium, confetti and the right to bring it up for months.",
  },
  {
    q: "Is it really free?",
    a: "Yes. No ads, no in-app purchases, no premium tier. The code is open source under the AGPL.",
  },
  {
    q: "Do players need to install anything?",
    a: "No. Players open a web page on their phone by scanning a QR code or typing a short room code. No app, no account.",
  },
  {
    q: "What do I need to host?",
    a: "One screen everyone can see (a TV, laptop or tablet) with a modern browser, and an internet connection for every phone.",
  },
  {
    q: "How many people can play?",
    a: `Up to ${MAX_TEAMS} teams, and a team can be one person or a whole sofa sharing one phone.`,
  },
  {
    q: "Can we play over a video call?",
    a: "Yes. The host shares the big screen on the call, and everyone joins with their own phone using the room code.",
  },
  {
    q: "What do you collect about us?",
    a: "Team nicknames for the length of a game. No accounts, no tracking cookies, and rooms are deleted after they go idle.",
  },
  {
    q: "When can we play?",
    a: "Soon. The game is in early preview: the host and player screens are still being built. Star the repo to follow along.",
  },
];

export default function Home() {
  const marquee = [...TAGLINES, ...TAGLINES];

  return (
    <>
      <script
        type="application/ld+json"
        // JSON-LD must be raw text; "<" is escaped so the payload cannot close the tag.
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />

      <header className="lp-topbar lp-wrap">
        <a className="lp-topbar-brand" href={SITE_URL}>
          Jaantrik.dev <span className="lp-muted">/ games</span>
        </a>
        <span className="lp-badge">Early preview</span>
        <nav aria-label="Primary" className="lp-topbar-nav">
          <Link href="/how-to-play/">Rules</Link>
          <a href={REPO_URL}>GitHub</a>
        </nav>
      </header>

      <main className="lp-main">
        {/* ── Hero ── */}
        <section className="lp-hero lp-wrap" aria-label="Wheel of Nothing">
          <div className="lp-hero-copy">
            <Logo size="lg" as="h1" />
            <TaglineRotator />
            <p className="lp-lede">
              The free party word game for one big screen and everyone&apos;s phones. Spin the
              wheel, guess letters, solve the puzzle and win <strong>absolutely nothing</strong>.
            </p>
            <div className="lp-ctas">
              <a href={`${GAME_PATH}/host/`} className="pop-btn pop-coral">
                Host a game
              </a>
              <a href={`${GAME_PATH}/play/`} className="pop-btn">
                Join with a code
              </a>
            </div>
            <ul className="lp-chips" aria-label="At a glance">
              <li>Free forever</li>
              <li>No app to install</li>
              <li>No accounts</li>
              <li>{`1–${MAX_TEAMS} teams`}</li>
            </ul>
          </div>
          <div className="lp-hero-art">
            <span className="lp-sticker" aria-hidden="true">
              Grand prize: nothing!
            </span>
            <SpinToy pointer={<WheelPointer className="lp-pointer" />}>
              <WheelArt className="lp-wheel" />
            </SpinToy>
          </div>
        </section>

        {/* ── Tagline marquee (decorative; the same lines are readable in the hero) ── */}
        <div className="lp-marquee" aria-hidden="true">
          <div className="lp-marquee-track">
            {marquee.map((line, i) => (
              <span key={i} className="lp-marquee-item">
                {line}
                <span className="lp-marquee-star">✸</span>
              </span>
            ))}
          </div>
        </div>

        {/* ── How it works ── */}
        <section className="lp-section lp-wrap" aria-labelledby="how-title">
          <p className="lp-kicker">How it works</p>
          <h2 id="how-title" className="lp-h2">
            Three steps from sofa to showdown
          </h2>
          <ol className="lp-grid lp-grid-3 lp-steps">
            {steps.map((step, i) => (
              <li key={step.title} className="pop-card lp-card">
                <span className={`lp-step-num ${step.color}`} aria-hidden="true">
                  {i + 1}
                </span>
                <h3>{step.title}</h3>
                <p>{step.body}</p>
              </li>
            ))}
          </ol>
          <div className="lp-media">
            <div className="lp-placeholder lp-placeholder-video">
              <span>Demo video coming soon</span>
              <small>Placeholder: 16:9 gameplay trailer</small>
            </div>
            <div className="lp-placeholder">
              <span>Big-screen screenshot</span>
              <small>Placeholder: wheel and board on a TV</small>
            </div>
            <div className="lp-placeholder">
              <span>Phone controller GIF</span>
              <small>Placeholder: spinning from a phone</small>
            </div>
          </div>
        </section>

        {/* ── Rules in 30 seconds ── */}
        <section className="lp-section lp-band" aria-labelledby="rules-title">
          <div className="lp-wrap lp-rules">
            <div>
              <p className="lp-kicker">The rules in 30 seconds</p>
              <h2 id="rules-title" className="lp-h2">
                Spin. Guess. Solve. Repeat until smug.
              </h2>
              <ul className="lp-rule-list">
                <li>
                  <strong>Spin</strong>, then call a consonant. Every time it appears on the board
                  you earn the slice value ({MIN_VALUE} to {MAX_VALUE}).
                </li>
                <li>
                  <strong>Buy a vowel</strong> for {S.vowelCost} points.
                </li>
                <li>
                  <strong>Buy a hint</strong> for {S.hintCost}, once per round.
                </li>
                <li>
                  <strong>Solve</strong> the puzzle to bank your round points, never less than{" "}
                  {S.minSolveBonus}.
                </li>
              </ul>
              <p className="lp-small">
                <Link href="/how-to-play/">Read the full rules</Link>
              </p>
            </div>
            <div className="lp-slices">
              <div className="pop-card lp-slice lp-slice-bankrupt">
                <h3>BANKRUPT</h3>
                <p>{BANKRUPTS} on the wheel. Wipes your bank for the round. Brutal. Hilarious.</p>
              </div>
              <div className="pop-card lp-slice">
                <h3>LOSE A TURN</h3>
                <p>Exactly what it says. Pass the turn, hide your face.</p>
              </div>
              <div className="pop-card lp-slice pop-mint">
                <h3>FREE SPIN</h3>
                <p>A shield that saves you from your next disaster, once.</p>
              </div>
              <div className="pop-card lp-slice pop-yellow">
                <h3>{WHEEL_SEGMENTS.length} slices</h3>
                <p>
                  Every slice is equally likely. The wheel has no favourites, not even the host.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* ── Fair play ── */}
        <section className="lp-section lp-wrap" aria-labelledby="fair-title">
          <p className="lp-kicker">Fair play, built in</p>
          <h2 id="fair-title" className="lp-h2">
            No runaway winners. Fewer sore losers.
          </h2>
          <p className="lp-intro">
            The host tunes all of this in the lobby settings before the first spin.
          </p>
          <ul className="lp-grid lp-grid-4">
            {fairPlay.map((item) => (
              <li key={item.title} className="pop-card lp-card">
                <h3>{item.title}</h3>
                <p>{item.body}</p>
              </li>
            ))}
          </ul>
        </section>

        {/* ── Features ── */}
        <section className="lp-section lp-wrap" aria-labelledby="features-title">
          <p className="lp-kicker">What you get</p>
          <h2 id="features-title" className="lp-h2">
            All the game-show drama. None of the paperwork.
          </h2>
          <ul className="lp-grid lp-grid-4">
            {features.map((f) => (
              <li key={f.title} className="pop-card lp-card">
                <span className="lp-emoji" aria-hidden="true">
                  {f.icon}
                </span>
                <h3>{f.title}</h3>
                <p>{f.body}</p>
              </li>
            ))}
          </ul>
        </section>

        {/* ── Perfect for ── */}
        <section className="lp-section lp-wrap" aria-labelledby="for-title">
          <p className="lp-kicker">Perfect for</p>
          <h2 id="for-title" className="lp-h2">
            Any room with a screen and a competitive streak
          </h2>
          <ul className="lp-grid lp-grid-4">
            {perfectFor.map((p) => (
              <li key={p.title} className={`pop-card lp-card ${p.color}`}>
                <h3>{p.title}</h3>
                <p>{p.body}</p>
              </li>
            ))}
          </ul>
          <div className="lp-placeholder lp-placeholder-wide">
            <span>Player quotes and press go here</span>
            <small>Placeholder: add real quotes after launch. None invented.</small>
          </div>
        </section>

        {/* ── FAQ ── */}
        <section className="lp-section lp-wrap lp-narrow" aria-labelledby="faq-title">
          <p className="lp-kicker">FAQ</p>
          <h2 id="faq-title" className="lp-h2">
            Questions you were about to ask
          </h2>
          <div className="lp-faq">
            {faqs.map((f) => (
              <details key={f.q} className="pop-card">
                <summary>{f.q}</summary>
                <p>{f.a}</p>
              </details>
            ))}
          </div>
        </section>

        {/* ── Final CTA ── */}
        <section className="lp-section lp-wrap" aria-labelledby="cta-title">
          <div className="pop-card lp-final">
            <h2 id="cta-title" className="lp-h2">
              Ready to win nothing?
            </h2>
            <p>Grab a screen, gather your people and spin for glory that cannot be cashed.</p>
            <div className="lp-ctas lp-ctas-center">
              <a href={`${GAME_PATH}/host/`} className="pop-btn pop-coral">
                Host a game
              </a>
              <a href={`${GAME_PATH}/play/`} className="pop-btn">
                Join with a code
              </a>
            </div>
            <p className="lp-small">Early preview: the game screens are still being built.</p>
          </div>
        </section>
        <Analytics />
      </main>

      <footer className="lp-footer">
        <div className="lp-wrap lp-footer-inner">
          <Logo size="sm" as="div" />
          <nav aria-label="Footer">
            <ul className="lp-footer-links">
              <li>
                <Link href="/how-to-play/">How to play</Link>
              </li>
              <li>
                <Link href="/privacy/">Privacy</Link>
              </li>
              <li>
                <a href={REPO_URL}>Source on GitHub</a>
              </li>
              <li>
                <a href={SITE_URL}>Jaantrik.dev</a>
              </li>
            </ul>
          </nav>
          <p className="lp-small">
            Free and open source (AGPL-3.0). No prizes were harmed in the making of this game.
          </p>
        </div>
      </footer>
    </>
  );
}
