"use client";

// Sound is on by default and the choice is remembered. Browsers only allow audio after a
// click or keypress, so until then the host sees a prompt and the first gesture anywhere
// switches sound on.

import { useCallback, useEffect, useRef, useState } from "react";
import { loadSoundPref, saveSoundPref } from "../../client/storage.ts";
import * as sfx from "../../lib/sound.ts";

export interface HostSound {
  /** Audible right now. */
  soundOn: boolean;
  /** The host wants sound but the browser is still waiting for a gesture. */
  needsGesture: boolean;
  toggle: () => void;
}

export function useHostSound(): HostSound {
  const [soundOn, setSoundOnState] = useState(false);
  const [wantSound, setWantSound] = useState(true);
  const onRef = useRef(false);
  const setSoundOn = useCallback((on: boolean) => {
    onRef.current = on;
    setSoundOnState(on);
  }, []);

  useEffect(() => {
    const pref = loadSoundPref();
    setWantSound(pref);
    void sfx.preload()?.catch(() => undefined);
    if (pref) {
      void sfx.tryAutoUnlock().then((ok) => {
        if (ok) setSoundOn(true);
      });
    }
    const onGesture = (e: Event) => {
      const target = e.target;
      if (target instanceof Element && target.closest(".sound-btn")) return;
      if (!loadSoundPref() || sfx.isEnabled()) return;
      sfx.unlock();
      setSoundOn(true);
      sfx.playTurn();
    };
    window.addEventListener("pointerdown", onGesture);
    window.addEventListener("keydown", onGesture);
    return () => {
      window.removeEventListener("pointerdown", onGesture);
      window.removeEventListener("keydown", onGesture);
    };
  }, [setSoundOn]);

  const toggle = useCallback(() => {
    const next = !onRef.current;
    sfx.setEnabled(next);
    saveSoundPref(next);
    setWantSound(next);
    setSoundOn(next);
    if (next) sfx.playTurn();
  }, [setSoundOn]);

  return { soundOn, needsGesture: wantSound && !soundOn, toggle };
}
