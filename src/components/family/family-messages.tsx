"use client";

import { useCallback, useEffect, useState } from "react";
import { Mail, Mic, PenLine, Trash2, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { formatJaDate } from "@/lib/utils";
import { familyFetch } from "./api";
import { RecorderCard } from "./recorder-card";

interface Item {
  id: string;
  summaryText: string;
  createdAt: string;
  replies: { id: string; text: string | null; isRealVoice: boolean; status: string }[];
}

const REPLY_STATUS: Record<string, string> = { sent: "まだ届いていません", delivered: "届きました", played: "聞いてもらえました" };

/** Messages the user allowed to be passed on, and the family member's own replies. */
export function FamilyMessages({ memberId, userName }: { memberId: string; userName: string }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [replying, setReplying] = useState<{ id: string; mode: "voice" | "text" } | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const base = `/api/family/members/${memberId}/messages`;

  const load = useCallback(async () => {
    try {
      setItems((await familyFetch<{ messages: Item[] }>(base)).messages);
    } catch (e) {
      setError(e instanceof Error ? e.message : "読み込めませんでした");
    }
  }, [base]);

  useEffect(() => {
    void load();
  }, [load]);

  const send = async (replyToId: string, body: { audio?: Blob; text?: string }): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("replyToId", replyToId);
      if (body.text) form.append("text", body.text);
      if (body.audio) form.append("audio", body.audio, "reply.wav");
      await familyFetch(base, { method: "POST", body: form });
      setReplying(null);
      setText("");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "送れませんでした");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string): Promise<void> => {
    if (!window.confirm("この返事を取り消しますか？")) return;
    await familyFetch(`${base}/${id}`, { method: "DELETE" });
    await load();
  };

  return (
    <section className="flex flex-col gap-3">
      <h2 className="flex items-center gap-2 text-xl font-bold">
        <Mail className="size-5 text-primary" aria-hidden="true" />
        {userName}からの伝言
      </h2>
      <p className="text-sm text-muted-foreground">{userName}が「伝えていいよ」と言ったものだけが届きます。返事は、あなたの声のまま{userName}に届きます（AIの声にはなりません）。</p>
      {error && <p className="text-destructive">{error}</p>}
      {items === null ? (
        <p className="text-muted-foreground">読み込み中…</p>
      ) : items.length === 0 ? (
        <p className="rounded-xl bg-muted px-4 py-3 text-muted-foreground">まだ伝言はありません。</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((m) => (
            <li key={m.id} className="rounded-xl border-2 border-border p-4">
              <p className="text-sm text-muted-foreground">{formatJaDate(m.createdAt)}</p>
              <p className="text-lg">「{m.summaryText}」</p>
              {m.replies.map((r) => (
                <div key={r.id} className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-[#fff4e6] px-3 py-2 text-sm">
                  <span className="flex items-center gap-1.5">
                    <UserRound className="size-4 text-[#d9822b]" aria-hidden="true" />
                    {r.isRealVoice ? "あなたの声の返事" : `返事：${r.text}`}（{REPLY_STATUS[r.status] ?? r.status}）
                  </span>
                  <Button variant="ghost" size="sm" onClick={() => void remove(r.id)} aria-label="返事を取り消す">
                    <Trash2 aria-hidden="true" />
                  </Button>
                </div>
              ))}
              {replying?.id === m.id ? (
                <div className="mt-3 flex flex-col gap-3">
                  {replying.mode === "voice" ? (
                    <RecorderCard
                      title="声で返事をする"
                      instructions={`${userName}に向けて、ふだんどおりに話してください（1分まで）。`}
                      minSec={1}
                      maxSec={60}
                      busy={busy}
                      onSubmit={(wav) => send(m.id, { audio: wav })}
                    />
                  ) : (
                    <>
                      <Textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="返事を書く" aria-label="返事" />
                      <Button disabled={busy || !text.trim()} onClick={() => void send(m.id, { text })}>
                        送る
                      </Button>
                    </>
                  )}
                  <Button variant="link" onClick={() => setReplying(null)}>
                    やめる
                  </Button>
                </div>
              ) : (
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <Button onClick={() => setReplying({ id: m.id, mode: "voice" })}>
                    <Mic aria-hidden="true" />
                    声で返事
                  </Button>
                  <Button variant="outline" onClick={() => setReplying({ id: m.id, mode: "text" })}>
                    <PenLine aria-hidden="true" />
                    文字で返事
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
