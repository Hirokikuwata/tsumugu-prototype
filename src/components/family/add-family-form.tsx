"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { postJson, type MemberView } from "./api";

export function AddFamilyForm() {
  const router = useRouter();
  const [relation, setRelation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { member } = await postJson<{ member: MemberView }>("/api/family/members", { relation });
      router.push(`/family/setup/${member.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "うまくいきませんでした。");
      setBusy(false);
    }
  };

  return (
    <Card className="p-5">
      <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-3">
        <h2 className="text-lg font-bold">家族を村に迎える</h2>
        <label className="flex flex-col gap-1">
          <span className="font-semibold">ご本人から見た続柄</span>
          <input
            className="h-12 rounded-xl border-2 border-input bg-card px-3"
            value={relation}
            onChange={(e) => setRelation(e.target.value)}
            placeholder="例：孫、娘、息子"
            maxLength={20}
          />
        </label>
        {error && <p className="text-destructive">{error}</p>}
        <Button type="submit" size="lg" disabled={busy || !relation.trim()}>
          <UserPlus aria-hidden="true" />
          セットアップをはじめる
        </Button>
        <p className="text-sm text-muted-foreground">18歳以上の方が対象です。公開するまで、ご本人にはキャラクターは見えません。</p>
      </form>
    </Card>
  );
}
