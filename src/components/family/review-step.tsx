"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Play, Send, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { Persona } from "@/lib/family/persona";
import { DEFAULT_AVATAR, type AvatarParams } from "@/lib/family/types";
import { postJson, playSynth, type MemberView } from "./api";
import { AvatarEditor } from "./avatar-editor";

const lines = (items: string[]): string => items.join("\n");
const fromLines = (text: string): string[] =>
  text
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);

const VOICE_STATUS: Record<string, string> = {
  created: "声をつくりました。元の録音と同意の録音は削除しました。",
  skipped: "声は使わない設定です。端末の標準の声で話します。",
  limit_reached: "いまは声をつくれませんでした（上限）。当面は標準の声で話します。",
  failed: "声をつくれませんでした。標準の声で話します。あとで家族向けページから録り直せます。",
};

export function ReviewStep({ member, onChange }: { member: MemberView; onChange: (m: MemberView) => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [persona, setPersona] = useState<Persona | null>(member.persona);
  const [avatar, setAvatar] = useState<AvatarParams>(member.avatar ?? DEFAULT_AVATAR);
  const base = `/api/family/members/${member.id}`;
  const published = member.setupStep === "done";

  const act = async (fn: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "うまくいきませんでした。");
    } finally {
      setBusy(false);
    }
  };

  const generate = (): Promise<void> =>
    act(async () => {
      const res = await postJson<{ member: MemberView; voice: string; avatar: string }>(`${base}/generate`, {});
      onChange(res.member);
      setPersona(res.member.persona);
      if (res.member.avatar) setAvatar(res.member.avatar);
      setNotice(res.voice === "created" && member.voice?.kind === "prebuilt" ? "選んだ声で話します。" : (VOICE_STATUS[res.voice] ?? null));
    });

  const save = async (): Promise<MemberView> => {
    const res = await postJson<{ member: MemberView }>(`${base}/draft`, { persona, ...(member.consent?.appearance ? { avatar } : {}) }, "PATCH");
    onChange(res.member);
    return res.member;
  };

  if (!persona) {
    return (
      <section className="flex flex-col gap-4">
        <h2 className="text-xl font-bold">キャラクターをつくる</h2>
        <p className="text-muted-foreground">インタビューの答え{member.consent?.voice ? "・声" : ""}{member.consent?.appearance ? "・写真" : ""}から、キャラクターの下書きをつくります。公開するまで、ご本人には見えません。</p>
        {error && <p className="text-destructive">{error}</p>}
        <Button size="lg" onClick={() => void generate()} disabled={busy}>
          <Sparkles aria-hidden="true" />
          {busy ? "つくっています…" : "下書きをつくる"}
        </Button>
      </section>
    );
  }

  const set = <K extends keyof Persona>(key: K, value: Persona[K]): void => setPersona({ ...persona, [key]: value });
  const greeting = `${persona.callsUserAs}、こんにちは。AIの${persona.calledAs}だよ。いろいろ教えてね。`;

  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-xl font-bold">{published ? "キャラクターの設定" : "確認して公開"}</h2>
      {notice && <p className="rounded-xl bg-accent px-4 py-3 text-accent-foreground">{notice}</p>}
      {error && <p className="text-destructive">{error}</p>}

      <div className="flex flex-col gap-2 rounded-xl bg-muted p-4">
        <p className="font-semibold">あいさつを試しに聞く</p>
        <p className="text-sm text-muted-foreground">「{greeting}」</p>
        <Button variant="outline" onClick={() => void playSynth(`${base}/preview`, {}, greeting)}>
          <Play aria-hidden="true" />
          再生する
        </Button>
        {!member.voice && <p className="text-sm text-muted-foreground">複製した声がないため、端末の標準の声で再生します。</p>}
      </div>

      <Field label="キャラクターの名前">
        <p className="text-lg font-bold">村の{persona.calledAs}</p>
      </Field>
      <Field label="ご本人から呼ばれる名前">
        <input className="h-12 rounded-xl border-2 border-input bg-card px-3" value={persona.calledAs} onChange={(e) => set("calledAs", e.target.value)} />
      </Field>
      <Field label="ご本人の呼び方">
        <input className="h-12 rounded-xl border-2 border-input bg-card px-3" value={persona.callsUserAs} onChange={(e) => set("callsUserAs", e.target.value)} />
      </Field>
      <Field label="口癖（1行に1つ）">
        <Textarea rows={2} value={lines(persona.speechStyle.catchphrases)} onChange={(e) => set("speechStyle", { ...persona.speechStyle, catchphrases: fromLines(e.target.value) })} />
      </Field>
      <Field label="話し方の特徴">
        <Textarea rows={2} value={persona.speechStyle.notes} onChange={(e) => set("speechStyle", { ...persona.speechStyle, notes: e.target.value })} />
      </Field>
      <Field label="あなたについて分かっていること（1行に1つ）" hint="キャラクターは、ここに書いたこと以外を、あなたの経験として話しません。">
        <Textarea
          rows={3}
          value={lines(persona.facts.map((f) => f.text))}
          onChange={(e) =>
            set(
              "facts",
              fromLines(e.target.value).map((text, i) => ({ id: persona.facts[i]?.id ?? `f${i + 1}`, text, source: persona.facts[i]?.source ?? "family_interview", updatedAt: new Date().toISOString() })),
            )
          }
        />
      </Field>
      <Field label="ご本人との思い出（1行に1つ）">
        <Textarea
          rows={3}
          value={lines(persona.sharedMemories.map((f) => f.text))}
          onChange={(e) =>
            set(
              "sharedMemories",
              fromLines(e.target.value).map((text, i) => ({ id: persona.sharedMemories[i]?.id ?? `m${i + 1}`, text, source: persona.sharedMemories[i]?.source ?? "family_interview" })),
            )
          }
        />
      </Field>
      <Field label="ご本人に教わりたいこと（1行に1つ）">
        <Textarea rows={2} value={lines(persona.wantsToLearnFromUser)} onChange={(e) => set("wantsToLearnFromUser", fromLines(e.target.value))} />
      </Field>
      <Field label="話題にしないこと（1行に1つ）">
        <Textarea rows={2} value={lines(persona.ngTopics)} onChange={(e) => set("ngTopics", fromLines(e.target.value))} />
      </Field>
      <Field label="ご本人に伝えたいこと">
        <Textarea rows={2} value={persona.messageForUser} onChange={(e) => set("messageForUser", e.target.value)} />
      </Field>

      {member.consent?.appearance && <AvatarEditor value={avatar} onChange={setAvatar} />}

      {published ? (
        <Button size="lg" disabled={busy} onClick={() => void act(async () => void (await save(), setNotice("保存しました。")))}>
          保存する
        </Button>
      ) : (
        <Button
          size="lg"
          disabled={busy}
          onClick={() =>
            void act(async () => {
              await save();
              const res = await postJson<{ member: MemberView }>(`${base}/publish`, {});
              onChange(res.member);
              router.push(`/family/${member.id}`);
            })
          }
        >
          <Send aria-hidden="true" />
          公開する（ご本人の村に登場します）
        </Button>
      )}
      {!published && (
        <Button variant="link" disabled={busy} onClick={() => void generate()}>
          下書きをつくり直す
        </Button>
      )}
    </section>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="font-semibold">{label}</span>
      {hint && <span className="text-sm text-muted-foreground">{hint}</span>}
      {children}
    </label>
  );
}
