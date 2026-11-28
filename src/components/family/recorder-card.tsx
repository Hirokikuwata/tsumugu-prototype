"use client";

import { Mic, RotateCcw, Square, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useRecorder } from "@/hooks/use-recorder";

interface Props {
  title: string;
  script?: string;
  instructions: string;
  minSec: number;
  maxSec: number;
  busy: boolean;
  onSubmit: (wav: Blob) => Promise<void>;
  /** Button text for using the take (default: send). */
  submitLabel?: string;
}

/** Record → check quality → listen back → send. Problems are shown before upload. */
export function RecorderCard({ title, script, instructions, minSec, maxSec, busy, onSubmit, submitLabel }: Props) {
  const rec = useRecorder({ minSec, maxSec });
  const issues = rec.result?.report.issues ?? [];

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl font-bold">{title}</h2>
      <p className="text-muted-foreground">{instructions}</p>
      {script && (
        <blockquote className="rounded-xl border-2 border-primary/30 bg-accent px-4 py-3 text-lg leading-relaxed font-semibold">
          {script}
        </blockquote>
      )}
      {!rec.supported && <p className="text-destructive">このブラウザでは録音できません。Chrome や Safari の新しい版でお試しください。</p>}
      {rec.error && <p className="text-destructive">{rec.error}</p>}

      {rec.recording ? (
        <Button size="lg" variant="destructive" onClick={rec.stop}>
          <Square aria-hidden="true" />
          録音を止める（{rec.seconds}秒 / 最大{maxSec}秒）
        </Button>
      ) : !rec.result ? (
        <Button size="lg" onClick={() => void rec.start()} disabled={!rec.supported || busy}>
          <Mic aria-hidden="true" />
          録音をはじめる
        </Button>
      ) : null}

      {rec.result && (
        <div className="flex flex-col gap-3 rounded-xl bg-muted p-4">
          <p className="font-semibold">録音できました（{rec.result.report.durationSec.toFixed(1)}秒）。聞き直してから送ってください。</p>
          {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
          <audio controls src={rec.result.url} className="w-full" />
          {issues.length > 0 && (
            <ul className="list-disc pl-5 text-warning-foreground">
              {issues.map((i) => (
                <li key={i}>{i}</li>
              ))}
            </ul>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Button variant="outline" onClick={rec.reset} disabled={busy}>
              <RotateCcw aria-hidden="true" />
              録り直す
            </Button>
            <Button onClick={() => rec.result && void onSubmit(rec.result.wav)} disabled={busy || issues.some((i) => i.includes("短すぎ") || i.includes("長すぎ"))}>
              <Upload aria-hidden="true" />
              {submitLabel ?? (issues.length ? "このまま送る" : "送る")}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
