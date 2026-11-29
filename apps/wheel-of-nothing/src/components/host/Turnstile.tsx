"use client";

// Cloudflare Turnstile, rendered explicitly. This script is the only external resource the
// game loads. The token proves a person is creating the room; the server verifies it.

import { useEffect, useRef, useState } from "react";

const SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

interface TurnstileOptions {
  sitekey: string;
  callback: (token: string) => void;
  "error-callback"?: () => void;
  "expired-callback"?: () => void;
  theme?: "light" | "dark" | "auto";
  action?: string;
}

interface TurnstileApi {
  render: (el: HTMLElement, options: TurnstileOptions) => string | undefined;
  reset: (widgetId?: string) => void;
  remove: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let loading: Promise<TurnstileApi> | null = null;

function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_URL;
    script.async = true;
    script.addEventListener("load", () => {
      if (window.turnstile) resolve(window.turnstile);
      else reject(new Error("Turnstile did not load"));
    });
    script.addEventListener("error", () => {
      loading = null;
      script.remove();
      reject(new Error("Turnstile did not load"));
    });
    document.head.append(script);
  });
  return loading;
}

interface TurnstileProps {
  siteKey: string;
  onToken: (token: string | null) => void;
  /** Bump to get a fresh token (tokens are single-use). */
  resetKey: number;
}

export function Turnstile({ siteKey, onToken, resetKey }: TurnstileProps) {
  const ref = useRef<HTMLDivElement>(null);
  const onTokenRef = useRef(onToken);
  onTokenRef.current = onToken;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let widgetId: string | undefined;
    let api: TurnstileApi | null = null;
    let cancelled = false;
    loadTurnstile()
      .then((t) => {
        if (cancelled || !ref.current) return;
        api = t;
        widgetId = t.render(ref.current, {
          sitekey: siteKey,
          action: "create-room",
          theme: "light",
          callback: (token) => onTokenRef.current(token),
          "expired-callback": () => onTokenRef.current(null),
          "error-callback": () => onTokenRef.current(null),
        });
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      if (api && widgetId) api.remove(widgetId);
    };
  }, [siteKey, resetKey]);

  return (
    <div className="turnstile">
      <div ref={ref} />
      {failed && (
        <p className="form-error" role="alert">
          The human check couldn&apos;t load. Check your connection and reload the page.
        </p>
      )}
    </div>
  );
}
