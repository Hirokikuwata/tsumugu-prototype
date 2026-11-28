"use client";

import { useCallback, useEffect, useRef, useState } from "react";

// Minimal typings for the (non-standard) Web Speech recognition API.
interface RecognitionResultEvent {
  resultIndex: number;
  results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
}
interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start(): void;
  stop(): void;
  onresult: ((e: RecognitionResultEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}
type RecognitionCtor = new () => SpeechRecognitionLike;

function getRecognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** `continuous`: keep listening through pauses until stop() (for long answers). */
export function useSpeechRecognition(onFinalText: (text: string) => void, { continuous = false }: { continuous?: boolean } = {}) {
  // null until checked on the client, so the UI does not flash an "unsupported" notice.
  const [supported, setSupported] = useState<boolean | null>(null);
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);
  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const callbackRef = useRef(onFinalText);
  callbackRef.current = onFinalText;

  useEffect(() => setSupported(getRecognitionCtor() !== null), []);

  const start = useCallback(() => {
    const Ctor = getRecognitionCtor();
    if (!Ctor) return;
    setError(null);
    const rec = new Ctor();
    rec.lang = "ja-JP";
    rec.interimResults = true;
    rec.continuous = continuous;
    rec.onresult = (e) => {
      let finalText = "";
      let interimText = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (!r) continue;
        if (r.isFinal) finalText += r[0].transcript;
        else interimText += r[0].transcript;
      }
      setInterim(interimText);
      if (finalText) callbackRef.current(finalText);
    };
    rec.onerror = (e) => {
      setError(e.error === "not-allowed" ? "マイクの使用が許可されていません。ブラウザの設定を確認してください。" : "音声をうまく聞き取れませんでした。");
    };
    rec.onend = () => {
      setListening(false);
      setInterim("");
    };
    recRef.current = rec;
    rec.start();
    setListening(true);
  }, [continuous]);

  const stop = useCallback(() => recRef.current?.stop(), []);

  useEffect(() => () => recRef.current?.stop(), []);

  return { supported, listening, interim, error, start, stop };
}

export function useSpeechSynthesis() {
  const [supported, setSupported] = useState(false);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const currentRef = useRef<SpeechSynthesisUtterance | null>(null);

  useEffect(() => setSupported(typeof window !== "undefined" && "speechSynthesis" in window), []);

  const speak = useCallback((id: string, text: string, onEnd?: () => void, onError?: () => void) => {
    if (!("speechSynthesis" in window)) return;
    currentRef.current = null;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "ja-JP";
    u.rate = 0.95;
    const voice = window.speechSynthesis.getVoices().find((v) => v.lang.startsWith("ja"));
    if (voice) u.voice = voice;
    // Ignore end events from utterances that were cancelled or replaced.
    u.onend = () => {
      if (currentRef.current !== u) return;
      currentRef.current = null;
      setSpeakingId(null);
      onEnd?.();
    };
    u.onerror = () => {
      if (currentRef.current !== u) return;
      currentRef.current = null;
      setSpeakingId(null);
      onError?.();
    };
    currentRef.current = u;
    setSpeakingId(id);
    window.speechSynthesis.speak(u);
  }, []);

  const cancel = useCallback(() => {
    currentRef.current = null;
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    setSpeakingId(null);
  }, []);

  useEffect(() => () => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
  }, []);

  return { supported, speakingId, speak, cancel };
}
