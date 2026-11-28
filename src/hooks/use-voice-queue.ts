"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createMouthSignal, volumeFromSamples, type WritableMouthSignal } from "@/lib/mouth-signal";

interface Item {
  seq: number;
  text: string;
  data: ArrayBuffer | null;
}

function base64ToBuffer(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

/**
 * Plays synthesized sentence clips strictly in order (cascade TTS). A clip without
 * audio is spoken with the browser voice instead. Exposes a mouth signal that follows
 * the output volume; only the avatar subscribes to it, so the screen holding this
 * hook does not re-render on every animation frame.
 */
export function useVoiceQueue(opts: { onClipStart?: (seq: number) => void; fallbackSpeak: (text: string, done: () => void) => void }) {
  const [playing, setPlaying] = useState(false);
  const mouthRef = useRef<WritableMouthSignal | null>(null);
  mouthRef.current ??= createMouthSignal();
  const mouth = mouthRef.current;
  const ctxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const queueRef = useRef<Item[]>([]);
  const busyRef = useRef(false);
  const sourceRef = useRef<AudioBufferSourceNode | null>(null);
  const generation = useRef(0);
  const optsRef = useRef(opts);
  optsRef.current = opts;

  const ensureContext = useCallback((): AudioContext => {
    if (!ctxRef.current) {
      const ctx = new AudioContext();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.connect(ctx.destination);
      ctxRef.current = ctx;
      analyserRef.current = analyser;
    }
    void ctxRef.current.resume();
    return ctxRef.current;
  }, []);

  const playNext = useCallback(async (): Promise<void> => {
    if (busyRef.current) return;
    const item = queueRef.current.shift();
    if (!item) {
      setPlaying(false);
      return;
    }
    busyRef.current = true;
    setPlaying(true);
    const gen = generation.current;
    const done = (): void => {
      if (gen !== generation.current) return;
      busyRef.current = false;
      void playNext();
    };
    optsRef.current.onClipStart?.(item.seq);
    if (!item.data) {
      optsRef.current.fallbackSpeak(item.text, done);
      return;
    }
    try {
      const ctx = ensureContext();
      const buffer = await ctx.decodeAudioData(item.data.slice(0));
      if (gen !== generation.current) return;
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(analyserRef.current!);
      src.onended = done;
      sourceRef.current = src;
      src.start();
    } catch {
      if (gen === generation.current) optsRef.current.fallbackSpeak(item.text, done);
    }
  }, [ensureContext]);

  const enqueue = useCallback(
    (seq: number, text: string, data: string | ArrayBuffer | null) => {
      queueRef.current.push({ seq, text, data: typeof data === "string" ? base64ToBuffer(data) : data });
      void playNext();
    },
    [playNext],
  );

  const stop = useCallback(() => {
    generation.current++;
    queueRef.current = [];
    busyRef.current = false;
    try {
      sourceRef.current?.stop();
    } catch {
      // already stopped
    }
    sourceRef.current = null;
    setPlaying(false);
    mouth.set(0);
  }, [mouth]);

  // Mouth follows the output volume while playing.
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const data = new Uint8Array(512);
    const tick = (): void => {
      const a = analyserRef.current;
      if (a) {
        a.getByteTimeDomainData(data);
        mouth.set(volumeFromSamples(data));
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      mouth.set(0);
    };
  }, [playing, mouth]);

  useEffect(() => () => {
    stop();
    void ctxRef.current?.close();
  }, [stop]);

  return { playing, mouth, enqueue, stop, unlock: ensureContext };
}
