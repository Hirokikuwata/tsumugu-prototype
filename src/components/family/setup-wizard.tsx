"use client";

import Link from "next/link";
import { useState } from "react";
import { Camera, Check, ChevronRight, SkipForward, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { GEMINI_CONSENT_STATEMENT_JA, VOICE_SAMPLE_TEXT, consentTexts } from "@/config/family/consent";
import { cn } from "@/lib/utils";
import { familyFetch, postJson, uploadFile, type MemberView } from "./api";
import { InterviewStep } from "./interview-step";
import { RecorderCard } from "./recorder-card";
import { ReviewStep } from "./review-step";
import { VoiceMatchStep } from "./voice-match";

// Same order as SETUP_ORDER on the server. The recording and photo steps are only a
// fallback for what the interview could not take.
const STEPS = [
  { key: "consent", label: "説明と同意" },
  { key: "interview", label: "インタビュー" },
  { key: "consent_audio", label: "同意の録音" },
  { key: "voice", label: "声" },
  { key: "photo", label: "写真" },
  { key: "review", label: "確認と公開" },
] as const;

const FALLBACK_STEPS = new Set<string>(["consent_audio", "voice", "photo"]);

export function SetupWizard({ initial }: { initial: MemberView }) {
  const [member, setMember] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const base = `/api/family/members/${member.id}`;

  const run = async (fn: () => Promise<{ member: MemberView }>): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      setMember((await fn()).member);
      window.scrollTo({ top: 0 });
    } catch (e) {
      setError(e instanceof Error ? e.message : "うまくいきませんでした。");
    } finally {
      setBusy(false);
    }
  };

  const current = member.setupStep === "done" ? "review" : member.setupStep;
  // Fallback steps are listed only once they are actually needed (after the interview).
  const visible = STEPS.filter((s) => !FALLBACK_STEPS.has(s.key) || s.key === current);
  const currentIndex = visible.findIndex((s) => s.key === current);

  return (
    <div className="flex flex-col gap-5">
      <ol className="flex flex-wrap gap-1.5" aria-label="セットアップの手順">
        {visible.map((s, i) => (
          <li
            key={s.key}
            aria-current={s.key === current ? "step" : undefined}
            className={cn(
              "flex items-center gap-1 rounded-full px-3 py-1 text-sm font-semibold",
              i < currentIndex ? "bg-accent text-accent-foreground" : s.key === current ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
            )}
          >
            {i < currentIndex && <Check className="size-4" aria-hidden="true" />}
            {i + 1}. {s.label}
          </li>
        ))}
      </ol>

      {error && (
        <p role="alert" className="rounded-xl bg-destructive/10 px-4 py-3 font-semibold text-destructive">
          {error}
        </p>
      )}

      <Card className="p-5">
        {current === "consent" && <ConsentStep mode={member.voiceMode} busy={busy} onSubmit={(body) => run(() => postJson(`${base}/consent`, body))} />}
        {current === "consent_audio" && (
          <RecorderCard
            title="同意文の録音"
            instructions="声をつくるには、ご本人（あなた）が次の文を読み上げた録音が必要です。このあと続けて声を録るので、同じ端末・同じ場所で録音してください。"
            script={GEMINI_CONSENT_STATEMENT_JA}
            minSec={2}
            maxSec={20}
            busy={busy}
            onSubmit={(wav) => run(() => uploadFile(`${base}/files`, "consent_audio", wav, "consent.wav"))}
          />
        )}
        {current === "voice" && member.voiceMode === "match" && <VoiceMatchStep member={member} busy={busy} onChosen={setMember} />}
        {current === "voice" && member.voiceMode !== "match" && (
          <RecorderCard
            title="声の収録（10〜30秒）"
            instructions="次の文を読んだあと、続けて「最近あったこと」を自由に話してください。ふだんの話し方で大丈夫です。"
            script={VOICE_SAMPLE_TEXT}
            minSec={10}
            maxSec={30}
            busy={busy}
            onSubmit={(wav) => run(() => uploadFile(`${base}/files`, "source_audio", wav, "voice.wav"))}
          />
        )}
        {current === "photo" && (
          <PhotoStep
            count={member.files.photos}
            busy={busy}
            onUpload={(file) => run(() => uploadFile(`${base}/files`, "photo", file, "photo"))}
            onClear={() => run(() => familyFetch(`${base}/files`, { method: "DELETE" }))}
            onSkip={() => run(() => postJson(`${base}/skip`, {}))}
          />
        )}
        {current === "interview" && (
          <InterviewStep
            member={member}
            busy={busy}
            onMember={setMember}
            onFinish={() => run(() => postJson(`${base}/interview`, { answers: member.interview, finished: true }))}
          />
        )}
        {(current === "voice" || current === "consent_audio") && (
          <div className="mt-4 flex flex-col items-center gap-1 border-t border-border pt-4">
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => {
                if (!window.confirm("声は使わずに進みます。キャラクターは端末の標準の声で話します。よろしいですか？")) return;
                void run(() => postJson(`${base}/skip`, { step: current }));
              }}
            >
              <SkipForward aria-hidden="true" />
              声は使わずに進む
            </Button>
            <p className="text-sm text-muted-foreground">キャラクターは端末の標準の声で話します。{current === "consent_audio" ? "" : "ここまでの録音は消します。"}</p>
          </div>
        )}
        {current === "review" && <ReviewStep member={member} onChange={setMember} />}
      </Card>

      <p className="text-center text-sm text-muted-foreground">
        途中でやめても、続きから再開できます。<Link href="/family" className="underline">家族向けページに戻る</Link>
      </p>
      <Button
        variant="ghost"
        className="self-center text-destructive"
        disabled={busy}
        onClick={() => {
          if (!window.confirm("セットアップをやめて、ここまでの録音・写真・答えをすべて消します。よろしいですか？")) return;
          void familyFetch(base, { method: "DELETE" }).then(() => (window.location.href = "/family"));
        }}
      >
        <Trash2 aria-hidden="true" />
        やめて、すべて消す
      </Button>
    </div>
  );
}

function ConsentStep({ mode, busy, onSubmit }: { mode: "match" | "replicate"; busy: boolean; onSubmit: (body: unknown) => void }) {
  const { explanation, scopes: scopeTexts } = consentTexts(mode);
  const [isAdult, setIsAdult] = useState(false);
  const [scopes, setScopes] = useState({ voice: false, appearance: false, persona: false });

  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-xl font-bold">はじめに（約1分）</h2>
      <ul className="flex flex-col gap-2 text-base leading-relaxed">
        {Object.values(explanation).map((t) => (
          <li key={t} className="rounded-xl bg-muted px-4 py-3">
            {t}
          </li>
        ))}
      </ul>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 font-bold">使ってよいもの（それぞれ選べます）</legend>
        {scopeTexts.map((s) => (
          <label key={s.key} className="flex cursor-pointer items-start gap-3 rounded-xl border-2 border-border px-4 py-3">
            <input
              type="checkbox"
              className="mt-1 size-5 accent-[var(--primary)]"
              checked={scopes[s.key]}
              onChange={(e) => setScopes((p) => ({ ...p, [s.key]: e.target.checked }))}
            />
            <span>
              <span className="font-semibold">{s.label}</span>
              {s.key === "persona" && <span className="ml-2 text-sm text-muted-foreground">（必須）</span>}
              <span className="block text-sm text-muted-foreground">{s.description}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <label className="flex cursor-pointer items-start gap-3 rounded-xl border-2 border-primary/40 px-4 py-3">
        <input type="checkbox" className="mt-1 size-5 accent-[var(--primary)]" checked={isAdult} onChange={(e) => setIsAdult(e.target.checked)} />
        <span className="font-semibold">わたしは18歳以上です</span>
      </label>

      <Button size="lg" disabled={busy || !isAdult || !scopes.persona} onClick={() => onSubmit({ isAdult, scopes })}>
        同意して進む
        <ChevronRight aria-hidden="true" />
      </Button>
      {!isAdult && <p className="text-sm text-muted-foreground">18歳未満の方はセットアップできません。</p>}
    </section>
  );
}

function PhotoStep({ count, busy, onUpload, onClear, onSkip }: { count: number; busy: boolean; onUpload: (f: File) => void; onClear: () => void; onSkip: () => void }) {
  const label = count === 0 ? "1枚目：正面から" : "2枚目：少し斜めから";
  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-xl font-bold">写真（2枚）</h2>
      <p className="text-muted-foreground">
        正面と、少し斜めからの2枚です。背景が無地だと、髪型や眼鏡などの特徴を読み取りやすくなります。写真から顔の画像はつくりません。特徴を読み取ったら写真は削除します。
      </p>
      <p className="font-semibold">{count} / 2 枚</p>
      {count < 2 && (
        <label className={cn("flex h-14 cursor-pointer items-center justify-center gap-2 rounded-xl bg-primary px-6 text-lg font-semibold text-primary-foreground", busy && "opacity-50")}>
          <Camera aria-hidden="true" className="size-6" />
          {label}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            capture="user"
            className="sr-only"
            disabled={busy}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onUpload(f);
              e.target.value = "";
            }}
          />
        </label>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Button variant="outline" onClick={onClear} disabled={busy || count === 0}>
          <Trash2 aria-hidden="true" />
          撮り直す
        </Button>
        <Button variant="ghost" onClick={onSkip} disabled={busy}>
          <SkipForward aria-hidden="true" />
          写真なしで進む
        </Button>
      </div>
    </section>
  );
}
