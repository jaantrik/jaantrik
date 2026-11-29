import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "../../components/Logo.tsx";
import { GAME_NAME, GAME_URL } from "../site.ts";
import "../content.css";

export const metadata: Metadata = {
  title: "Privacy",
  description: `${GAME_NAME} uses nicknames only: no accounts, no email, no tracking cookies, and every room is deleted after the party.`,
  alternates: { canonical: `${GAME_URL}privacy/` },
};

const REPO_URL = "https://github.com/jaantrik/jaantrik";
const ISSUES_URL = `${REPO_URL}/issues`;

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
        <h1>Privacy</h1>
        <p className="content-lede">
          The short version: we don&apos;t want your data. You play with a nickname, and once the
          party is over, the room disappears.
        </p>
        <p className="content-meta">Last updated: 29 November 2026</p>
      </header>

      <section className="pop-card content-section" aria-labelledby="collect-title">
        <h2 id="collect-title">What we don&apos;t collect</h2>
        <ul>
          <li>No accounts, no sign-up, no email address.</li>
          <li>No tracking cookies and no advertising.</li>
          <li>
            The only thing you tell us is a team nickname, and it can be anything you like. Please
            don&apos;t use anything you&apos;d mind a room full of friends seeing.
          </li>
        </ul>
      </section>

      <section className="pop-card content-section" aria-labelledby="game-title">
        <h2 id="game-title">What happens during a game</h2>
        <ul>
          <li>
            To run a game, our server keeps the room: team nicknames, scores, the letters you guess
            and a random token for each phone so it can rejoin if it drops off.
          </li>
          <li>
            Nicknames, guesses and tokens are <strong>not written to any log</strong>.
          </li>
          <li>
            A room and everything in it is deleted after <strong>2 hours without activity</strong>,
            and after <strong>12 hours at most</strong>, however long the party goes on.
          </li>
        </ul>
      </section>

      <section className="pop-card content-section" aria-labelledby="wifi-title">
        <h2 id="wifi-title">The Wi-Fi QR code</h2>
        <p>
          If the host chooses to show a QR code for your Wi-Fi, that code is made right there in the
          host&apos;s browser. The Wi-Fi name and password are{" "}
          <strong>never sent to our server</strong>.
        </p>
      </section>

      <section className="pop-card content-section" aria-labelledby="browser-title">
        <h2 id="browser-title">What stays in your browser</h2>
        <p>
          A few game preferences are kept in your browser&apos;s local storage, on your own device
          only: whether sound is on or off, and which team your phone belongs to (so a reload puts
          you straight back in the game). Clearing your browser&apos;s site data removes them.
        </p>
      </section>

      <section className="pop-card content-section" aria-labelledby="analytics-title">
        <h2 id="analytics-title">Analytics</h2>
        <p>
          We use Cloudflare Web Analytics to count page visits. It doesn&apos;t use cookies and
          doesn&apos;t follow you around the web. It never receives room codes or tokens.
        </p>
      </section>

      <section className="pop-card content-section" aria-labelledby="open-title">
        <h2 id="open-title">Open source</h2>
        <p>
          You don&apos;t have to take our word for any of this: the full source code is public at{" "}
          <a href={REPO_URL}>github.com/jaantrik/jaantrik</a>.
        </p>
      </section>

      <section className="pop-card content-section" aria-labelledby="contact-title">
        <h2 id="contact-title">Questions?</h2>
        <p>
          Open an issue on <a href={ISSUES_URL}>GitHub</a> and we&apos;ll get back to you.
        </p>
      </section>

      <footer className="content-footer">
        <Link href="/" className="pop-btn pop-yellow">
          ← Back home
        </Link>
        <Link href="/how-to-play/" className="pop-btn">
          How to play
        </Link>
      </footer>
    </main>
  );
}
