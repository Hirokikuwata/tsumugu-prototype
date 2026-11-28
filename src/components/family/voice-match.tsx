"use client";

import { useEffect, useState } from "react";
import { Check, Mic } from "lucide-react";
import { Button } from "@/components/ui/button";
import { VOICE_SAMPLE_TEXT } from "@/config/family/consent";
import { decodeToSamples } from "@/hooks/use-recorder";
import { TARGET_SAMPLE_RATE } from "@/lib/family/audio";
import { extractVoiceFeatures } from "@/lib/family/voice-features";
import { postJson, type MemberView } from "./api";
import { RecorderCard } from "./recorder-card";

interface Candidate {
  name: string;
  trait: string;
  sampleUrl: string;
}

export const MATCH_MIN_SEC = 6;

/**
 * Match mode: measure the recording here in the browser, send only the numbers, and
 * let the family member listen to the three closest prebuilt voices and pick one.
 */
export function VoiceMatch({ member, samples, onChosen }: { member: MemberView; samples: Float32Array; onChosen: (m: MemberView) => void }) {
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    // Let the "measuring" text paint before the (synchronous) analysis runs.
    const t = setTimeout(() => {
      const features = extractVoiceFeatures(samples, TARGET_SAMPLE_RATE);
      if (!features) {
        setError("声をうまく測れませんでした。もう少し長く、はっきり話した録音でお試しください。");
        return;
      }
      postJson<{ candidates: Candidate[] }>(`/api/family/members/${member.id}/voice/match`, { features })
        .then((r) => !cancelled && setCandidates(r.candidates))
        .catch((e: unknown) => !cancelled && setError(e instanceof Error ? e.message : "うまくいきませんでした。"));
    }, 50);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [member.id, samples]);

  const choose = async (name: string): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      onChosen((await postJson<{ member: MemberView }>(`/api/family/members/${member.id}/voice/choose`, { name })).member);
    } catch (e) {
      setError(e instanceof Error ? e.message : "うまくいきませんでした。");
    } finally {
      setBusy(false);
    }
  };

  const chosen = member.voice?.name ?? null;

  return (
    <div className="flex flex-col gap-3 rounded-xl border-2 border-primary/30 p-4">
      <p className="font-bold">キャラクターの声を選ぶ</p>
      <p className="text-sm text-muted-foreground">
        あなたの声の高さや話し方に近い声を3つ選びました。あなたの声そのものではありません。聞いてみて、いちばん「らしい」声を選んでください。録音は送っていません（声の高さなどの数値だけを使いました）。
      </p>
      {error && <p role="alert" className="font-semibold text-destructive">{error}</p>}
      {!candidates && !error && <p className="text-muted-foreground">声を比べています…</p>}
      {candidates?.map((c, i) => (
        <div key={c.name} className="flex flex-col gap-2 rounded-xl bg-muted p-3">
          <p className="font-semibold">
            {i + 1}. {c.trait}声 <span className="text-sm font-normal text-muted-foreground">（{c.name}）</span>
          </p>
          {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
          <audio controls preload="none" src={c.sampleUrl} className="w-full" />
          <Button variant={chosen === c.name ? "default" : "outline"} onClick={() => void choose(c.name)} disabled={busy}>
            {chosen === c.name ? <Check aria-hidden="true" /> : null}
            {chosen === c.name ? "この声に決めました" : "この声にする"}
          </Button>
        </div>
      ))}
    </div>
  );
}

/** The separate voice step in match mode: read a short text, then pick a voice. */
export function VoiceMatchStep({ member, onChosen, busy }: { member: MemberView; onChosen: (m: MemberView) => void; busy: boolean }) {
  const [samples, setSamples] = useState<Float32Array | null>(null);
  return (
    <section className="flex flex-col gap-4">
      {!samples ? (
        <RecorderCard
          title="声を聞かせてください（10秒ほど）"
          instructions="次の文を読んだあと、続けて「最近あったこと」を少し話してください。録音はこの端末の中だけで使い、送りません。"
          script={VOICE_SAMPLE_TEXT}
          minSec={MATCH_MIN_SEC}
          maxSec={30}
          busy={busy}
          submitLabel="この録音で声を探す"
          onSubmit={async (wav) => setSamples(await decodeToSamples(wav))}
        />
      ) : (
        <>
          <VoiceMatch member={member} samples={samples} onChosen={onChosen} />
          <Button variant="ghost" onClick={() => setSamples(null)} disabled={busy}>
            <Mic aria-hidden="true" />
            録り直す
          </Button>
        </>
      )}
    </section>
  );
}
