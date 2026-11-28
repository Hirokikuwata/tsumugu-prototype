"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { TARGET_SAMPLE_RATE, analyzeRecording, floatToPcm16, pcm16ToWav, resample, type QualityReport } from "@/lib/family/audio";

/** Decode a MediaRecorder blob to mono samples at TARGET_SAMPLE_RATE. */
export async function decodeToSamples(raw: Blob): Promise<Float32Array> {
  const ctx = new AudioContext();
  try {
    const decoded = await ctx.decodeAudioData(await raw.arrayBuffer());
    const mono = new Float32Array(decoded.length);
    for (let c = 0; c < decoded.numberOfChannels; c++) {
      const data = decoded.getChannelData(c);
      for (let i = 0; i < data.length; i++) mono[i] = (mono[i] ?? 0) + (data[i] ?? 0) / decoded.numberOfChannels;
    }
    return resample(mono, decoded.sampleRate, TARGET_SAMPLE_RATE);
  } finally {
    void ctx.close();
  }
}

export function samplesToWav(samples: Float32Array): Blob {
  return new Blob([pcm16ToWav(floatToPcm16(samples), TARGET_SAMPLE_RATE) as BlobPart], { type: "audio/wav" });
}

export const MIC_CONSTRAINTS: MediaTrackConstraints = { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: true };

interface Recording {
  wav: Blob;
  url: string;
  report: QualityReport;
}

/**
 * Record from the microphone and convert to 24kHz mono 16-bit WAV (the format
 * recommended for voice replication), then run simple quality checks.
 */
export function useRecorder(range: { minSec: number; maxSec: number }) {
  const [recording, setRecording] = useState(false);
  const [result, setResult] = useState<Recording | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const rangeRef = useRef(range);
  rangeRef.current = range;

  const supported = typeof window !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined";

  const start = useCallback(async () => {
    setError(null);
    setResult((r) => {
      if (r) URL.revokeObjectURL(r.url);
      return null;
    });
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: MIC_CONSTRAINTS });
      const rec = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => e.data.size > 0 && chunks.push(e.data);
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (timerRef.current) clearInterval(timerRef.current);
        setRecording(false);
        try {
          const samples = await decodeToSamples(new Blob(chunks, { type: rec.mimeType }));
          const report = analyzeRecording(samples, TARGET_SAMPLE_RATE, rangeRef.current);
          const wav = samplesToWav(samples);
          setResult({ wav, url: URL.createObjectURL(wav), report });
        } catch {
          setError("録音をうまく読み込めませんでした。もう一度お試しください。");
        }
      };
      recorderRef.current = rec;
      rec.start();
      setRecording(true);
      setSeconds(0);
      timerRef.current = setInterval(() => setSeconds((s) => s + 1), 1000);
    } catch {
      setError("マイクを使えませんでした。ブラウザでマイクの使用を許可してください。");
    }
  }, []);

  const stop = useCallback(() => {
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
  }, []);

  const reset = useCallback(() => {
    setResult((r) => {
      if (r) URL.revokeObjectURL(r.url);
      return null;
    });
  }, []);

  useEffect(
    () => () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (recorderRef.current?.state === "recording") recorderRef.current.stop();
    },
    [],
  );

  // Stop automatically at the maximum length.
  useEffect(() => {
    if (recording && seconds >= range.maxSec) stop();
  }, [recording, seconds, range.maxSec, stop]);

  return { supported, recording, seconds, result, error, start, stop, reset };
}
