"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Check, LogOut, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MAX_GROUP_MEMBERS, MIN_GROUP_MEMBERS } from "@/lib/group/members";
import { cn } from "@/lib/utils";
import { MemberFigure, type GroupMemberView } from "./group-stage";

/** Choose 2-4 characters to talk with together. */
export function GroupPicker({ candidates, initial = [] }: { candidates: GroupMemberView[]; initial?: string[] }) {
  const router = useRouter();
  const [selected, setSelected] = useState<string[]>(() => initial.filter((id) => candidates.some((c) => c.id === id)).slice(0, MAX_GROUP_MEMBERS));
  const full = selected.length >= MAX_GROUP_MEMBERS;
  const ready = selected.length >= MIN_GROUP_MEMBERS;

  const toggle = (id: string): void =>
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : prev.length >= MAX_GROUP_MEMBERS ? prev : [...prev, id]));

  return (
    <div className="mx-auto flex h-dvh max-w-xl flex-col bg-gradient-to-b from-[#e9f1ea] via-[#f4f0e4] to-[#efe6d2]">
      <header className="flex items-center gap-2 bg-card/80 px-4 py-3 backdrop-blur">
        <Users className="size-6 text-primary" aria-hidden="true" />
        <h1 className="flex-1 text-lg font-bold">みんなで話す</h1>
        <Link href="/" className="flex items-center gap-1 rounded-xl px-2 py-1 text-sm font-semibold hover:bg-secondary">
          <LogOut className="size-4 -scale-x-100" aria-hidden="true" />
          受付へ
        </Link>
      </header>

      <main className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-4">
        <p className="text-base">
          一緒に話したい人を選んでください（{MIN_GROUP_MEMBERS}〜{MAX_GROUP_MEMBERS}人）。
          <br />
          <span className="text-sm text-muted-foreground">同じ顔ぶれで話した内容は、その顔ぶれのときだけ思い出します。</span>
        </p>
        {candidates.length < MIN_GROUP_MEMBERS ? (
          <p className="rounded-2xl bg-muted px-4 py-3 text-sm">みんなで話せる相手がまだいません。</p>
        ) : (
          <ul className="grid grid-cols-2 gap-3">
            {candidates.map((c) => {
              const on = selected.includes(c.id);
              const disabled = !on && full;
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => toggle(c.id)}
                    disabled={disabled}
                    aria-pressed={on}
                    className={cn(
                      "relative flex w-full flex-col items-center gap-1 rounded-2xl border-[3px] bg-card px-2 pt-2 pb-3 transition-colors disabled:opacity-40",
                      on ? "border-primary" : "border-transparent",
                    )}
                  >
                    {on && (
                      <span className="absolute top-2 right-2 flex size-7 items-center justify-center rounded-full bg-primary text-primary-foreground">
                        <Check className="size-4" aria-hidden="true" />
                      </span>
                    )}
                    <MemberFigure member={c} state="idle" className="aspect-[200/240] h-28" />
                    <span className="rounded-full px-3 py-0.5 text-sm font-bold text-white" style={{ backgroundColor: c.avatarColor }}>
                      {c.name}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </main>

      <footer className="flex flex-col gap-2 bg-card/90 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] backdrop-blur">
        <p className="text-center text-sm text-muted-foreground" role="status">
          {selected.length}/{MAX_GROUP_MEMBERS}人を選択中{full ? "（これ以上は選べません）" : ""}
        </p>
        <Button size="lg" disabled={!ready} onClick={() => router.push(`/group?ids=${selected.map(encodeURIComponent).join(",")}`)}>
          <Users aria-hidden="true" />
          この顔ぶれで話す
        </Button>
      </footer>
    </div>
  );
}
