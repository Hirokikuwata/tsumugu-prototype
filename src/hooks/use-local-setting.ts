"use client";

import { useCallback, useEffect, useState } from "react";

/** Boolean preference persisted in localStorage (client-only). */
export function useLocalSetting(key: string, initial: boolean): [boolean, (v: boolean) => void] {
  const [value, setValue] = useState(initial);
  useEffect(() => {
    const stored = window.localStorage.getItem(key);
    if (stored !== null) setValue(stored === "true");
  }, [key]);
  const update = useCallback(
    (v: boolean) => {
      setValue(v);
      window.localStorage.setItem(key, String(v));
    },
    [key],
  );
  return [value, update];
}

export const VOICE_INPUT_KEY = "tsumugu.voiceInput";
export const AUTO_SPEAK_KEY = "tsumugu.autoSpeak";
export const AUTO_SEND_KEY = "tsumugu.autoSend";
