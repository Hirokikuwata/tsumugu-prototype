"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Check, Pencil, Plus, Trash2, Undo2, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { CATEGORY_LABELS, MEMORY_CATEGORIES, type InvalidReason, type MemoryCategory, type MemoryRecord } from "@/lib/types";
import { formatJaDate } from "@/lib/utils";

type SerializedMemory = Omit<MemoryRecord, "createdAt" | "eventAt" | "invalidatedAt"> & {
  createdAt: string;
  invalidatedAt?: string | null;
};

const INVALID_REASON_LABEL: Record<InvalidReason, string> = {
  superseded: "新しい内容に更新",
  contradicted: "今は違うと話した",
  resolved: "話し終えた・済んだ予定",
};

interface PortraitView {
  characterId: string;
  content: string;
  updatedAt: string;
}

const SOURCE_LABEL: Record<string, { text: string; variant: "soft" | "warning" | "muted" | "outline" }> = {
  user_message: { text: "あなたが話したこと", variant: "soft" },
  ai_inference: { text: "推測（未確認）", variant: "warning" },
  user_edit: { text: "あなたが編集", variant: "muted" },
  demo_heuristic: { text: "デモ抽出", variant: "outline" },
};

export function MemoryManager({ character }: { character: { id: string; name: string } }) {
  const router = useRouter();
  const [memories, setMemories] = useState<SerializedMemory[]>([]);
  const [portraits, setPortraits] = useState<PortraitView[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [adding, setAdding] = useState(false);
  const [newCategory, setNewCategory] = useState<MemoryCategory>("hobby");
  const [newContent, setNewContent] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/memories?characterId=${encodeURIComponent(character.id)}`);
      if (!res.ok) throw new Error();
      const data = (await res.json()) as { memories: SerializedMemory[]; portraits?: PortraitView[] };
      setMemories(data.memories);
      setPortraits(data.portraits ?? []);
    } catch {
      setError("記憶を読み込めませんでした。");
    } finally {
      setLoading(false);
    }
  }, [character.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async (id: string, body: Record<string, unknown>): Promise<void> => {
    setError(null);
    const res = await fetch(`/api/memories/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!res.ok) return setError("保存できませんでした。");
    setEditingId(null);
    await load();
    router.refresh();
  };

  const remove = async (m: SerializedMemory): Promise<void> => {
    if (!window.confirm(`「${m.content}」を削除しますか？\n${character.name}はこの内容を今後の会話で使わなくなります。`)) return;
    const res = await fetch(`/api/memories/${m.id}`, { method: "DELETE" });
    if (!res.ok) return setError("削除できませんでした。");
    await load();
    router.refresh();
  };

  const add = async (): Promise<void> => {
    setError(null);
    const res = await fetch("/api/memories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ characterId: character.id, category: newCategory, content: newContent }),
    });
    if (!res.ok) return setError("追加できませんでした。内容を確認してください。");
    setNewContent("");
    setAdding(false);
    await load();
    router.refresh();
  };

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <p role="alert" className="rounded-xl bg-[#fbe9e7] px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}

      {adding ? (
        <Card className="flex flex-col gap-3 p-4">
          <p className="font-bold">覚えておいてほしいことを追加</p>
          <NativeSelect value={newCategory} onChange={(e) => setNewCategory(e.target.value as MemoryCategory)} aria-label="種類">
            {MEMORY_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABELS[c]}
              </option>
            ))}
          </NativeSelect>
          <Textarea value={newContent} onChange={(e) => setNewContent(e.target.value)} placeholder="例：趣味は家庭菜園" maxLength={200} rows={2} />
          <div className="flex gap-2">
            <Button onClick={() => void add()} disabled={!newContent.trim()}>
              <Check aria-hidden="true" />
              追加する
            </Button>
            <Button variant="ghost" onClick={() => setAdding(false)}>
              やめる
            </Button>
          </div>
        </Card>
      ) : (
        <Button variant="outline" onClick={() => setAdding(true)} className="self-start">
          <Plus aria-hidden="true" />
          記憶を追加
        </Button>
      )}

      {!loading &&
        portraits.map((p) => (
          <Card key={p.characterId} className="flex flex-col gap-2 p-4">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <Badge variant="soft">{character.name}がまとめたあなたの人物像</Badge>
              <span className="text-muted-foreground">{formatJaDate(p.updatedAt)}に更新</span>
            </div>
            <p>{p.content}</p>
            <p className="text-sm text-muted-foreground">下の記憶から自動でまとめています。記憶を直したり消したりすると、まとめも作り直されます。</p>
          </Card>
        ))}

      {loading ? (
        <p className="text-muted-foreground">読み込み中…</p>
      ) : memories.length === 0 ? (
        !error && <Card className="p-5 text-muted-foreground">まだ覚えていることはありません。会話をすると、大切なことがここに残ります。</Card>
      ) : (
        MEMORY_CATEGORIES.map((category) => {
          const items = memories.filter((m) => m.category === category && !m.invalidatedAt);
          if (items.length === 0) return null;
          return (
            <section key={category} className="flex flex-col gap-2">
              <h3 className="text-lg font-bold">{CATEGORY_LABELS[category]}</h3>
              <ul className="flex flex-col gap-2">
                {items.map((m) => {
                  const source = SOURCE_LABEL[m.source] ?? { text: m.source, variant: "muted" as const };
                  return (
                    <li key={m.id}>
                      <Card className="flex flex-col gap-2 p-4">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <Badge variant={m.isConfirmed ? source.variant : "warning"}>{m.isConfirmed && m.source === "ai_inference" ? "あなたが確認済み" : source.text}</Badge>
                          <span className="text-muted-foreground">{formatJaDate(m.createdAt)}</span>
                        </div>
                        {editingId === m.id ? (
                          <>
                            <Textarea value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={200} rows={2} aria-label="記憶の内容" />
                            <div className="flex gap-2">
                              <Button size="sm" onClick={() => void save(m.id, { content: draft })} disabled={!draft.trim()}>
                                <Check aria-hidden="true" />
                                保存
                              </Button>
                              <Button size="sm" variant="ghost" onClick={() => setEditingId(null)}>
                                <X aria-hidden="true" />
                                やめる
                              </Button>
                            </div>
                          </>
                        ) : (
                          <p>{m.content}</p>
                        )}
                        {!m.isConfirmed && editingId !== m.id && (
                          <p className="text-sm text-muted-foreground">
                            これは会話からの推測です。確認するまで会話では使われません。
                            {(m.evidenceCount ?? 1) >= 2 && `（${m.evidenceCount}回の会話で同じように推測されました）`}
                          </p>
                        )}
                        {editingId !== m.id && (
                          <div className="flex flex-wrap gap-2">
                            {!m.isConfirmed && (
                              <Button size="sm" variant="outline" onClick={() => void save(m.id, { isConfirmed: true })}>
                                <Check aria-hidden="true" />
                                正しい
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => {
                                setEditingId(m.id);
                                setDraft(m.content);
                              }}
                            >
                              <Pencil aria-hidden="true" />
                              直す
                            </Button>
                            <Button size="sm" variant="ghost" className="text-destructive" onClick={() => void remove(m)}>
                              <Trash2 aria-hidden="true" />
                              削除
                            </Button>
                          </div>
                        )}
                      </Card>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })
      )}

      {!loading && memories.some((m) => m.invalidatedAt) && (
        <section className="flex flex-col gap-2">
          <h3 className="text-lg font-bold">今は会話で使っていない記憶</h3>
          <p className="text-sm text-muted-foreground">会話の内容から、古くなった・済んだと判断したものです。間違っていたら元に戻せます。</p>
          <ul className="flex flex-col gap-2">
            {memories
              .filter((m) => m.invalidatedAt)
              .map((m) => (
                <li key={m.id}>
                  <Card className="flex flex-col gap-2 p-4 opacity-80">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      {m.invalidReason && <Badge variant="outline">{INVALID_REASON_LABEL[m.invalidReason]}</Badge>}
                      <span className="text-muted-foreground">{formatJaDate(m.createdAt)}</span>
                    </div>
                    <p className="text-muted-foreground line-through decoration-1">{m.content}</p>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="outline" onClick={() => void save(m.id, { restore: true })}>
                        <Undo2 aria-hidden="true" />
                        元に戻す
                      </Button>
                      <Button size="sm" variant="ghost" className="text-destructive" onClick={() => void remove(m)}>
                        <Trash2 aria-hidden="true" />
                        削除
                      </Button>
                    </div>
                  </Card>
                </li>
              ))}
          </ul>
        </section>
      )}
    </div>
  );
}
