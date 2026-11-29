"use client";

// Lobby settings (owner decision D3). Editable in LOBBY and GAME_OVER only; the server
// validates every change and echoes the result in public state, which this panel shows.

import { useEffect, useId, useRef, useState } from "react";
import { CLOCK_PRESETS, HOST_SETTING_LIMITS } from "../../engine/settings.ts";
import type { ClientMessage } from "../../protocol/messages.ts";
import type { ClockPreset, PublicState } from "../../protocol/types.ts";

type Update = Extract<ClientMessage, { type: "updateSettings" }>["settings"];

const CLOCK_LABELS: Record<ClockPreset, string> = {
  off: "Off",
  relaxed: `Relaxed (${CLOCK_PRESETS.relaxed.turnTimeLimitMs / 1000} s, solve ${CLOCK_PRESETS.relaxed.solveTimeLimitMs / 1000} s)`,
  normal: `Normal (${CLOCK_PRESETS.normal.turnTimeLimitMs / 1000} s, solve ${CLOCK_PRESETS.normal.solveTimeLimitMs / 1000} s)`,
};

type NumberKey = "totalRounds" | "vowelCost" | "hintCost" | "minSolveBonus";

const NUMBER_FIELDS: { key: NumberKey; label: string }[] = [
  { key: "totalRounds", label: "Rounds" },
  { key: "vowelCost", label: "Vowel cost" },
  { key: "hintCost", label: "Hint cost" },
  { key: "minSolveBonus", label: "Minimum solve bonus" },
];

const NUMBER_UPDATES: Record<NumberKey, (value: number) => Update> = {
  totalRounds: (value) => ({ totalRounds: value }),
  vowelCost: (value) => ({ vowelCost: value }),
  hintCost: (value) => ({ hintCost: value }),
  minSolveBonus: (value) => ({ minSolveBonus: value }),
};

function limitsFor(key: NumberKey): { min: number; max: number; step: number } {
  const l = HOST_SETTING_LIMITS[key];
  return { min: l.min, max: l.max, step: "step" in l ? l.step : 1 };
}

function NumberField({
  id,
  label,
  value,
  field,
  onCommit,
  disabled,
}: {
  id: string;
  label: string;
  value: number;
  field: NumberKey;
  onCommit: (v: number) => void;
  disabled: boolean;
}) {
  const { min, max, step } = limitsFor(field);
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = (raw: string) => {
    const n = Number(raw);
    if (Number.isInteger(n) && n >= min && n <= max && n % step === 0 && n !== value) onCommit(n);
    else setDraft(String(value));
  };
  return (
    <div className="setting-row">
      <label htmlFor={id}>{label}</label>
      <div className="stepper">
        <button
          type="button"
          className="mini-btn"
          aria-label={`Decrease ${label}`}
          disabled={disabled || value - step < min}
          onClick={() => onCommit(value - step)}
        >
          −
        </button>
        <input
          id={id}
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          step={step}
          value={draft}
          disabled={disabled}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={(e) => commit(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit(e.currentTarget.value);
          }}
        />
        <button
          type="button"
          className="mini-btn"
          aria-label={`Increase ${label}`}
          disabled={disabled || value + step > max}
          onClick={() => onCommit(value + step)}
        >
          +
        </button>
      </div>
    </div>
  );
}

interface SettingsPanelProps {
  settings: PublicState["settings"];
  editable: boolean;
  onChange: (update: Update) => void;
  onClose: () => void;
}

/** Wrap Tab and Shift+Tab around the dialog, so focus can't reach the page behind it. */
function keepFocusInside(e: KeyboardEvent, dialog: HTMLElement): void {
  const items = [...dialog.querySelectorAll<HTMLElement>("button, input, select")].filter(
    (el) => !el.matches(":disabled"),
  );
  const first = items[0];
  const last = items.at(-1);
  if (!first || !last) return;
  const at = document.activeElement;
  const outside = !(at instanceof Node && dialog.contains(at));
  if (e.shiftKey ? at !== first && !outside : at !== last && !outside) return;
  e.preventDefault();
  (e.shiftKey ? last : first).focus();
}

export function SettingsPanel({ settings, editable, onChange, onClose }: SettingsPanelProps) {
  const id = useId();
  const caps: readonly number[] = HOST_SETTING_LIMITS.maxConsonantsPerTurn;

  const panel = useRef<HTMLElement>(null);
  const done = useRef<HTMLButtonElement>(null);

  // Focus starts on Done and goes back to whatever opened the panel.
  useEffect(() => {
    const opener = document.activeElement;
    done.current?.focus();
    return () => {
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "Tab" && panel.current) keepFocusInside(e, panel.current);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="settings-backdrop" onClick={onClose}>
      <section
        ref={panel}
        className="settings-panel pop-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="settings-head">
          <h2 id={`${id}-title`}>⚙️ Game settings</h2>
          <button ref={done} type="button" className="mini-btn" onClick={onClose}>
            Done
          </button>
        </div>
        {!editable && (
          <p className="settings-locked" role="note">
            🔒 Settings are locked while a game is running.
          </p>
        )}

        <fieldset className="setting-row" disabled={!editable}>
          <legend>Turn clock</legend>
          <div className="segmented">
            {(["off", "relaxed", "normal"] as const).map((preset) => (
              <label key={preset} className={settings.clock === preset ? "is-on" : ""}>
                <input
                  type="radio"
                  name={`${id}-clock`}
                  value={preset}
                  checked={settings.clock === preset}
                  onChange={() => onChange({ clock: preset })}
                />
                {CLOCK_LABELS[preset]}
              </label>
            ))}
          </div>
        </fieldset>

        <div className="setting-row">
          <label htmlFor={`${id}-cap`}>Correct consonants per turn</label>
          <select
            id={`${id}-cap`}
            value={settings.maxConsonantsPerTurn}
            disabled={!editable}
            onChange={(e) => onChange({ maxConsonantsPerTurn: Number(e.target.value) })}
          >
            {caps.map((c) => (
              <option key={c} value={c}>
                {c === 0 ? "Unlimited" : c}
              </option>
            ))}
          </select>
        </div>

        <div className="setting-row">
          <label htmlFor={`${id}-trailing`}>Lowest score starts each round</label>
          <input
            id={`${id}-trailing`}
            type="checkbox"
            className="switch"
            checked={settings.trailingTeamStarts}
            disabled={!editable}
            onChange={(e) => onChange({ trailingTeamStarts: e.target.checked })}
          />
        </div>

        {NUMBER_FIELDS.map((f) => (
          <NumberField
            key={f.key}
            id={`${id}-${f.key}`}
            label={f.label}
            field={f.key}
            value={settings[f.key]}
            disabled={!editable}
            onCommit={(v) => onChange(NUMBER_UPDATES[f.key](v))}
          />
        ))}
      </section>
    </div>
  );
}
