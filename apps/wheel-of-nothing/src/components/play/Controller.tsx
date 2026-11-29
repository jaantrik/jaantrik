"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { CONSONANTS, MAX_GUESS, VOWELS } from "../../engine/constants.ts";
import type { ClientMessage } from "../../protocol/messages.ts";
import type { Banner, PublicState, PublicTeam } from "../../protocol/types.ts";
import { Board } from "../game/Board.tsx";
import { Countdown } from "../game/Countdown.tsx";
import { medalFor } from "../game/Podium.tsx";
import { capText, clockText } from "../../lib/rules-text.ts";

type Send = (m: ClientMessage) => boolean;

interface ControllerProps {
  state: PublicState;
  banner: Banner;
  me: PublicTeam;
  send: Send;
}

function Header({ me, state }: { me: PublicTeam; state: PublicState }) {
  const playing = state.phase !== "LOBBY" && state.phase !== "GAME_OVER" && me.inGame;
  return (
    <header className="me-card pop-card" style={{ "--team": me.color }}>
      <div className="me-top">
        <h1 className="me-name">{me.name}</h1>
        {me.shields > 0 && (
          <span className="badge-shield">
            🛡️ Free Spin{me.shields > 1 ? ` ×${me.shields}` : ""}
          </span>
        )}
      </div>
      <div className="me-scores">
        <div>
          <div className="score-label">Round bank</div>
          <div className="score-val">{me.roundBank.toLocaleString()}</div>
        </div>
        <div className="align-end">
          <div className="score-label">Total</div>
          <div className="score-val">{me.total.toLocaleString()}</div>
        </div>
      </div>
      {playing && (
        <div className="me-round">
          {state.isTieBreaker ? "⚡ Tie-breaker" : `Round ${state.round}/${state.totalRounds}`}
          {state.board ? ` · ${state.board.category}` : ""}
        </div>
      )}
    </header>
  );
}

function MiniBoard({ state }: { state: PublicState }) {
  if (!state.board) return null;
  return (
    <div className="mini-board pop-card">
      <Board words={state.board.words} lastLetter={state.lastLetter} compact />
      {state.board.hint && <p className="mini-hint">💡 {state.board.hint}</p>}
    </div>
  );
}

/** Screen selection, in the order of plan 8.3. */
export function Controller({ state, banner, me, send }: ControllerProps) {
  const s = state.settings;

  if (state.phase === "LOBBY") {
    return (
      <main className="play-pad">
        <Header me={me} state={state} />
        <div className="info-card pop-card centered">
          <div className="big-emoji" aria-hidden="true">
            🎉
          </div>
          <h2>You&apos;re in!</h2>
          <p>Watch the big screen. The host will start the game soon.</p>
        </div>
        <section className="info-card pop-card phone-howto" aria-labelledby="howto-title">
          <h2 id="howto-title">How a turn works</h2>
          <p>
            🎡 <b>Spin</b>, then tap a consonant. Points = wheel value × how many times it appears.
            Hit = go again.
          </p>
          <p>
            🅰️ <b>Buy a vowel</b> for {s.vowelCost} from your round bank.
          </p>
          <p>
            💡 <b>Hint</b> costs {s.hintCost}, once per round.
          </p>
          <p>
            🧠 <b>Solve</b> to bank your points (min {s.minSolveBonus}).
          </p>
          <p className="small">
            {capText(s)} · {clockText(s)}
            {s.trailingTeamStarts ? " · 🐢 Lowest score starts each round" : ""}
          </p>
          <p className="small">Your phone buzzes and tells you when it&apos;s your turn.</p>
        </section>
        <button type="button" className="link-btn" onClick={() => send({ type: "release" })}>
          Wrong team? Switch
        </button>
      </main>
    );
  }

  if (!me.inGame) {
    return (
      <main className="play-pad">
        <Header me={me} state={state} />
        <div className="info-card pop-card centered">
          This game started before you joined. You&apos;ll be in the next one!
        </div>
        <MiniBoard state={state} />
      </main>
    );
  }

  if (state.phase === "GAME_OVER") {
    const mine = state.standings?.find((x) => x.id === me.id);
    return (
      <main className="play-pad">
        <Header me={me} state={state} />
        <div className="info-card pop-card centered">
          <div className="big-emoji" aria-hidden="true">
            {mine?.place === 1 ? "🏆" : medalFor(mine?.place)}
          </div>
          <h2>{mine ? `You finished #${mine.place}` : "Game over!"}</h2>
          {mine && <p>{mine.total.toLocaleString()} points</p>}
          <p className="small">{banner.text}</p>
        </div>
      </main>
    );
  }

  if (state.phase === "ROUND_OVER") {
    const r = state.roundResult;
    const won = r?.teamId === me.id;
    return (
      <main className="play-pad">
        <Header me={me} state={state} />
        <div className={`info-card pop-card centered${won ? " is-win" : ""}`}>
          <div className="big-emoji" aria-hidden="true">
            {won ? "🎉" : "👏"}
          </div>
          <h2>{won && r ? `You solved it! +${r.payout.toLocaleString()}` : banner.text}</h2>
          {r && <p className="phrase">{r.phrase}</p>}
          <Countdown timer={state.countdown} variant="phone" />
        </div>
      </main>
    );
  }

  if (!state.activeTeamIds.includes(me.id)) {
    return (
      <main className="play-pad">
        <Header me={me} state={state} />
        <div className="info-card pop-card centered">
          Sudden-death tie-breaker in progress. Grab some popcorn 🍿
        </div>
        <MiniBoard state={state} />
      </main>
    );
  }

  const myTurn = state.currentTeamId === me.id;
  const current = state.teams.find((t) => t.id === state.currentTeamId);
  const solving = myTurn && state.phase === "SOLVING" && !state.locked;

  return (
    <main className="play-pad">
      <Header me={me} state={state} />
      <div className={`status-card tone-${banner.tone}${myTurn ? " is-mine" : ""}`}>
        {myTurn ? (
          <div className="your-turn">IT&apos;S YOUR TURN!</div>
        ) : (
          current && <div className="now-playing">Now playing: {current.name}</div>
        )}
        <div aria-live="polite">{banner.text}</div>
        <Countdown timer={state.countdown} variant="phone" />
        <Countdown timer={state.turnClock} variant="phone" clock />
      </div>
      {!myTurn && state.nextTeamId === me.id && (
        <div className="next-chip" role="status">
          👀 You&apos;re up next — get ready!
        </div>
      )}
      {myTurn && !state.locked && <TurnPanel state={state} me={me} send={send} />}
      {/* B5: the board stays visible during every pause, including after a wrong solve. */}
      {!solving && <MiniBoard state={state} />}
    </main>
  );
}

function ActButton({
  className,
  label,
  note,
  disabled,
  onClick,
}: {
  className: string;
  label: string;
  note?: string | undefined;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className={`act-btn ${className}`} disabled={disabled} onClick={onClick}>
      <span>{label}</span>
      {note && <small>{note}</small>}
    </button>
  );
}

function TurnPanel({ state, me, send }: { state: PublicState; me: PublicTeam; send: Send }) {
  const s = state.settings;

  if (state.phase === "TURN_IDLE") {
    const cap = s.maxConsonantsPerTurn;
    const capped = state.spinsLeft === 0;
    const canSpin = state.consonantsLeft && !capped;
    const canVowel = state.vowelsLeft && me.roundBank >= s.vowelCost;
    const hintRevealed = state.board?.hintRevealed ?? false;
    const canHint = !hintRevealed && me.roundBank >= s.hintCost;

    const spinNote = !state.consonantsLeft
      ? "No consonants left"
      : capped
        ? "Spin limit reached"
        : undefined;
    const vowelNote = !state.vowelsLeft
      ? "No vowels left"
      : me.roundBank < s.vowelCost
        ? `Need ${s.vowelCost} in bank`
        : `-${s.vowelCost}`;
    const hintNote = hintRevealed
      ? "Already revealed"
      : me.roundBank < s.hintCost
        ? `Need ${s.hintCost} in bank`
        : `-${s.hintCost}`;

    return (
      <section className="action-grid" aria-label="Your move">
        {cap > 0 && state.consonantsLeft && (
          <div className={`spins-left${capped ? " is-out" : ""}`} role="status">
            {capped
              ? `🎯 ${cap} in a row! No more spins this turn.`
              : `🎡 Spins left this turn: ${state.spinsLeft ?? cap} of ${cap}`}
          </div>
        )}
        <ActButton
          className="pop-coral"
          label="🎡 SPIN WHEEL"
          note={spinNote}
          disabled={!canSpin}
          onClick={() => send({ type: "spin" })}
        />
        <ActButton
          className="pop-blue"
          label="🅰️ BUY VOWEL"
          note={vowelNote}
          disabled={!canVowel}
          onClick={() => send({ type: "buyVowelStart" })}
        />
        <ActButton
          className="pop-yellow"
          label="🧠 SOLVE PUZZLE"
          onClick={() => send({ type: "solveStart" })}
        />
        <ActButton
          className="pop-lavender"
          label="💡 REVEAL HINT"
          note={hintNote}
          disabled={!canHint}
          onClick={() => send({ type: "hint" })}
        />
        {!canSpin && (
          <ActButton
            className="act-wide pop-white"
            label="👋 PASS TURN"
            note="keep your round bank"
            onClick={() => send({ type: "pass" })}
          />
        )}
      </section>
    );
  }

  if (state.phase === "WHEEL_SPINNING") {
    return (
      <div className="info-card pop-card centered spin-wait" role="status">
        🎡 Spinning… watch the big screen!
      </div>
    );
  }

  if (state.phase === "GUESS_CONSONANT") {
    return (
      <section aria-labelledby="pick-title">
        <h2 id="pick-title" className="pick-title">
          Pick a consonant · {state.spinValue} pts each
        </h2>
        <div className="letter-grid">
          {CONSONANTS.map((L) => (
            <button
              type="button"
              key={L}
              className="letter-btn"
              disabled={state.guessed.includes(L)}
              aria-label={state.guessed.includes(L) ? `${L}, already called` : L}
              onClick={() => send({ type: "consonant", letter: L })}
            >
              {L}
            </button>
          ))}
        </div>
      </section>
    );
  }

  if (state.phase === "BUY_VOWEL") {
    return (
      <section aria-labelledby="vowel-title">
        <h2 id="vowel-title" className="pick-title">
          Buy a vowel · -{s.vowelCost}
        </h2>
        <div className="letter-grid vowels">
          {VOWELS.map((L) => (
            <button
              type="button"
              key={L}
              className="letter-btn"
              disabled={state.guessed.includes(L)}
              aria-label={state.guessed.includes(L) ? `${L}, already called` : L}
              onClick={() => send({ type: "vowel", letter: L })}
            >
              {L}
            </button>
          ))}
        </div>
        <button type="button" className="link-btn" onClick={() => send({ type: "cancel" })}>
          ← Back
        </button>
      </section>
    );
  }

  if (state.phase === "SOLVING") return <SolveForm state={state} send={send} />;
  return null;
}

function SolveForm({ state, send }: { state: PublicState; send: Send }) {
  const [guess, setGuess] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  // A fresh, focused box every time solving starts.
  useEffect(() => {
    setGuess("");
    const id = setTimeout(() => inputRef.current?.focus(), 50);
    return () => clearTimeout(id);
  }, []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (guess.trim()) send({ type: "solve", guess });
  };

  return (
    <form className="solve-form" onSubmit={submit}>
      <MiniBoard state={state} />
      <label htmlFor="solve-input" className="pick-title">
        Type the full answer
      </label>
      <input
        id="solve-input"
        ref={inputRef}
        className="solve-input"
        value={guess}
        maxLength={MAX_GUESS}
        onChange={(e) => setGuess(e.target.value.toUpperCase())}
        placeholder="TYPE THE FULL ANSWER"
        autoCapitalize="characters"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="send"
      />
      <button type="submit" className="act-btn pop-mint" disabled={!guess.trim()}>
        ✅ SUBMIT ANSWER
      </button>
      <button type="button" className="link-btn" onClick={() => send({ type: "cancel" })}>
        ← Back
      </button>
    </form>
  );
}
