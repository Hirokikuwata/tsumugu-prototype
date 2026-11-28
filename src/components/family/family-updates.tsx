"use client";

import { useEffect, useState } from "react";
import { Mic, Newspaper } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useSpeechRecognition } from "@/hooks/use-speech";
import type { Persona, PersonaUpdateProposal } from "@/lib/family/persona";
import { familyFetch, postJson, type MemberView } from "./api";

interface Update {
  id: string;
  proposal: PersonaUpdateProposal | null;
}

/** Short news from the family member → proposal → the family approves before it is applied. */
export function FamilyUpdates({ member, onChange }: { member: MemberView; onChange: (m: MemberView) => void }) {
  const [text, setText] = useState("");
  const [pending, setPending] = useState<Update | null>(null);
  const [draft, setDraft] = useState<PersonaUpdateProposal | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const base = `/api/family/members/${member.id}/updates`;
  const stt = useSpeechRecognition((t) => setText((p) => `${p}${t}`));
  const persona: Persona | null = member.persona;

  useEffect(() => {
    void familyFetch<{ updates: Update[] }>(base)
      .then((d) => {
        const u = d.updates[0] ?? null;
        setPending(u);
        setDraft(u?.proposal ?? null);
      })
      .catch(() => undefined);
  }, [base]);

  const act = async (fn: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setMessage(null);
    try {
      await fn();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "うまくいきませんでした");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="flex flex-col gap-3">
      <h2 className="flex items-center gap-2 text-xl font-bold">
        <Newspaper className="size-5 text-primary" aria-hidden="true" />
        近況を伝える
      </h2>
      {member.updatePromptDue && !pending && (
        <p className="rounded-xl bg-accent px-4 py-3 text-accent-foreground">最近のことを、よかったら少し教えてください。キャラクターの「近況」が新しくなります。</p>
      )}
      {message && <p role="status">{message}</p>}

      {pending && draft ? (
        <div className="flex flex-col gap-3 rounded-xl border-2 border-primary/30 p-4">
          <p className="font-semibold">この内容で反映してよいですか？（直してから反映できます）</p>
          <label className="flex flex-col gap-1">
            <span className="text-sm font-semibold">近況</span>
            <Textarea rows={2} value={draft.recentNews?.text ?? ""} onChange={(e) => setDraft({ ...draft, recentNews: e.target.value ? { text: e.target.value } : undefined })} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-sm font-semibold">新しく加わること（1行に1つ）</span>
            <Textarea
              rows={2}
              value={draft.addFacts.map((f) => f.text).join("\n")}
              onChange={(e) => setDraft({ ...draft, addFacts: e.target.value.split("\n").map((t) => t.trim()).filter(Boolean).map((t) => ({ text: t })) })}
            />
          </label>
          {draft.removeFactIds.length > 0 && persona && (
            <div className="text-sm">
              <p className="font-semibold">古くなるので消すこと</p>
              <ul className="list-disc pl-5">
                {persona.facts.filter((f) => draft.removeFactIds.includes(f.id)).map((f) => (
                  <li key={f.id}>{f.text}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Button
              variant="outline"
              disabled={busy}
              onClick={() =>
                void act(async () => {
                  await postJson(`${base}/${pending.id}`, { decision: "reject" });
                  setPending(null);
                  setMessage("反映しませんでした。");
                })
              }
            >
              反映しない
            </Button>
            <Button
              disabled={busy}
              onClick={() =>
                void act(async () => {
                  const res = await postJson<{ member: MemberView }>(`${base}/${pending.id}`, { decision: "approve", proposal: draft });
                  onChange(res.member);
                  setPending(null);
                  setMessage("反映しました。");
                })
              }
            >
              反映する
            </Button>
          </div>
        </div>
      ) : (
        <>
          <Textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="例：春から設計事務所で働きはじめた。最近は週末に釣りの練習をしている。" aria-label="近況" />
          {stt.supported && (
            <Button variant="outline" onClick={() => (stt.listening ? stt.stop() : stt.start())}>
              <Mic aria-hidden="true" />
              {stt.listening ? "聞き取りを止める" : "声で話して入力する"}
            </Button>
          )}
          <Button
            disabled={busy || text.trim().length < 2}
            onClick={() =>
              void act(async () => {
                const res = await postJson<{ update: Update }>(base, { text });
                setPending(res.update);
                setDraft(res.update.proposal);
                setText("");
              })
            }
          >
            更新案をつくる
          </Button>
        </>
      )}
    </section>
  );
}
