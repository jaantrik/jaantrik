"use client";

// Optional "Join our Wi-Fi" QR (owner decision D1). The details stay in this browser: no
// request carries them, they are never logged or put in a URL, and they are only saved
// when the host ticks "Remember on this device". The password is hidden by default
// because the whole room can see this screen.

import { QRCodeSVG } from "qrcode.react";
import { useEffect, useId, useState, type FormEvent } from "react";
import { loadWifi, saveWifi, type WifiDetails, type WifiSecurity } from "../../client/storage.ts";
import { MOMENT_LINES } from "../../content/taglines.ts";
import { wifiQrPayload } from "../../lib/wifi.ts";

type Mode = "collapsed" | "editing" | "showing";

interface WifiCardProps {
  /** Tells the lobby whether the Wi-Fi step is on screen (it numbers the steps). */
  onShownChange: (shown: boolean) => void;
}

export function WifiCard({ onShownChange }: WifiCardProps) {
  const [mode, setMode] = useState<Mode>("collapsed");
  const [details, setDetails] = useState<WifiDetails>({ ssid: "", password: "", security: "WPA" });
  const [remember, setRemember] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const id = useId();

  useEffect(() => {
    const saved = loadWifi();
    if (saved) {
      setDetails(saved);
      setRemember(true);
      setMode("showing");
    }
  }, []);

  useEffect(() => {
    onShownChange(mode !== "collapsed");
  }, [mode, onShownChange]);

  const submit = (e: FormEvent) => {
    e.preventDefault(); // never submitted anywhere
    const clean = { ...details, ssid: details.ssid.trim() };
    if (!clean.ssid) return;
    setDetails(clean);
    saveWifi(remember ? clean : null);
    setShowPassword(false);
    setMode("showing");
  };

  const remove = () => {
    saveWifi(null);
    setRemember(false);
    setDetails({ ssid: "", password: "", security: "WPA" });
    setMode("collapsed");
  };

  if (mode === "collapsed") {
    return (
      <button type="button" className="wifi-add" onClick={() => setMode("editing")}>
        + Add Wi-Fi QR <span className="wifi-add-note">(optional)</span>
      </button>
    );
  }

  return (
    <section className="qr-card wifi-card pop-card" aria-labelledby={`${id}-title`} data-card>
      <div className="qr-step" aria-hidden="true">
        1
      </div>
      <h2 id={`${id}-title`}>
        <span className="visually-hidden">Step 1: </span>Join our Wi-Fi{" "}
        <span className="qr-optional">(optional)</span>
      </h2>

      {mode === "editing" ? (
        <form className="wifi-form" onSubmit={submit} autoComplete="off">
          <label htmlFor={`${id}-ssid`}>Network name</label>
          <input
            id={`${id}-ssid`}
            value={details.ssid}
            maxLength={64}
            autoComplete="off"
            spellCheck={false}
            required
            onChange={(e) => setDetails({ ...details, ssid: e.target.value })}
          />
          <label htmlFor={`${id}-security`}>Security</label>
          <select
            id={`${id}-security`}
            value={details.security}
            onChange={(e) => {
              const v = e.target.value;
              const security: WifiSecurity = v === "WEP" || v === "nopass" ? v : "WPA";
              setDetails({ ...details, security });
            }}
          >
            <option value="WPA">WPA / WPA2 / WPA3</option>
            <option value="WEP">WEP</option>
            <option value="nopass">None (open network)</option>
          </select>
          {details.security !== "nopass" && (
            <>
              <label htmlFor={`${id}-password`}>Password</label>
              <div className="wifi-password">
                <input
                  id={`${id}-password`}
                  type={showPassword ? "text" : "password"}
                  value={details.password}
                  maxLength={64}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(e) => setDetails({ ...details, password: e.target.value })}
                />
                <button
                  type="button"
                  className="mini-btn"
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword((v) => !v)}
                >
                  {showPassword ? "Hide password" : "Show password"}
                </button>
              </div>
            </>
          )}
          <label className="wifi-remember">
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
            />
            Remember on this device
          </label>
          <p className="wifi-privacy">Stays in this browser. Never sent to the game server.</p>
          <div className="wifi-actions">
            <button type="submit" className="mini-btn mini-go" disabled={!details.ssid.trim()}>
              Show QR
            </button>
            <button type="button" className="mini-btn" onClick={remove}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <>
          <div className="qr-box">
            <QRCodeSVG
              value={wifiQrPayload(details)}
              size={240}
              level="M"
              title={`Wi-Fi QR code for ${details.ssid}`}
            />
          </div>
          <div className="qr-meta">
            <div>
              <b>Network:</b> {details.ssid}
            </div>
            {details.security !== "nopass" && (
              <div className="wifi-pass-line">
                <b>Password:</b>{" "}
                <span data-testid="wifi-password">
                  {showPassword ? details.password : "••••••••"}
                </span>{" "}
                <button
                  type="button"
                  className="mini-btn"
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword((v) => !v)}
                >
                  {showPassword ? "Hide" : "Show password"}
                </button>
              </div>
            )}
          </div>
          <p className="wifi-tagline">{MOMENT_LINES.wifi}</p>
          <div className="wifi-actions">
            <button type="button" className="mini-btn" onClick={() => setMode("editing")}>
              Edit
            </button>
            <button type="button" className="mini-btn" onClick={remove}>
              {remember ? "Forget" : "Remove"}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
