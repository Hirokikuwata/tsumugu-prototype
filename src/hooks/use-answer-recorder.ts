"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { TARGET_SAMPLE_RATE, buildVoiceClip } from "@/lib/family/audio";
import { MIC_CONSTRAINTS, decodeToSamples } from "./use-recorder";

/** Enough material once this much (trimmed) speech is collected; recording then stops. */
const ENOUGH_SEC = 30;
/** A take quieter than this while speech was recognised means the mic was not shared. */
const SILENT_RMS = 0.002;

/**
 * Records each interview answer alongside speech recognition, so the answers can
 * become the voice sample. Recording is best effort: when the browser cannot share
 * the microphone (the take comes back silent or fails), it turns itself off and the
 * separate voice step is used instead.
 */
export function useAnswerRecorder(enabled: boolean) {
  const [collectedSec, setCollectedSec] = useState(0);
  const [failed, setFailed] = useState(false);
  const segmentsRef = useRef<Float32Array[]>([]);
  const recRef = useRef<{ rec: MediaRecorder; stream: MediaStream; take: { heardSpeech: boolean; keep: boolean } } | null>(null);
  const active = enabled && !failed && collectedSec < ENOUGH_SEC;
  // Set while getUserMedia is pending, so a stop that comes first cancels the take.
  const startingRef = useRef<{ cancelled: boolean } | null>(null);
  const activeRef = useRef(active);
  activeRef.current = active;

  const start = useCallback(async () => {
    if (!activeRef.current || recRef.current || startingRef.current || typeof MediaRecorder === "undefined") return;
    const starting = { cancelled: false };
    startingRef.current = starting;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: MIC_CONSTRAINTS });
      startingRef.current = null;
      if (starting.cancelled) return stream.getTracks().forEach((t) => t.stop());
      const rec = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      const take = { heardSpeech: false, keep: true };
      rec.ondataavailable = (e) => e.data.size > 0 && chunks.push(e.data);
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        if (!take.keep) return;
        void decodeToSamples(new Blob(chunks, { type: rec.mimeType }))
          .then((samples) => {
            let sum = 0;
            for (const x of samples) sum += x * x;
            const rms = samples.length ? Math.sqrt(sum / samples.length) : 0;
            // Words were recognised but the take is silent: this browser does not share the mic.
            if (take.heardSpeech && rms < SILENT_RMS) return setFailed(true);
            segmentsRef.current.push(samples);
            setCollectedSec(buildVoiceClip(segmentsRef.current, TARGET_SAMPLE_RATE).length / TARGET_SAMPLE_RATE);
          })
          .catch(() => setFailed(true));
      };
      recRef.current = { rec, stream, take };
      rec.start();
    } catch {
      startingRef.current = null;
      setFailed(true);
    }
  }, []);

  const finish = useCallback((keep: boolean, heardSpeech: boolean) => {
    if (startingRef.current) startingRef.current.cancelled = true;
    const cur = recRef.current;
    recRef.current = null;
    if (!cur) return;
    cur.take.keep = keep;
    cur.take.heardSpeech = heardSpeech;
    if (cur.rec.state === "recording") cur.rec.stop();
    else cur.stream.getTracks().forEach((t) => t.stop());
  }, []);

  /** Keep the take. `heardSpeech`: recognition produced text (used to detect a silent mic). */
  const stop = useCallback((heardSpeech: boolean) => finish(true, heardSpeech), [finish]);
  /** Throw away the current take (e.g. the answer was skipped). */
  const discard = useCallback(() => finish(false, false), [finish]);

  const clip = useCallback((): Float32Array => buildVoiceClip(segmentsRef.current, TARGET_SAMPLE_RATE), []);

  const reset = useCallback(() => {
    segmentsRef.current = [];
    setCollectedSec(0);
  }, []);

  useEffect(
    () => () => {
      if (startingRef.current) startingRef.current.cancelled = true;
      const cur = recRef.current;
      if (!cur) return;
      cur.take.keep = false;
      if (cur.rec.state === "recording") cur.rec.stop();
      cur.stream.getTracks().forEach((t) => t.stop());
    },
    [],
  );

  return { active, failed, collectedSec, start, stop, discard, clip, reset };
}
