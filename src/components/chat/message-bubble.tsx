"use client";

import Link from "next/link";
import { BookOpen, NotebookPen, Pause, Volume2 } from "lucide-react";
import { Avatar } from "@/components/avatar";
import type { LearnedItem } from "@/lib/types";
import { cn } from "@/lib/utils";

export interface UiMessage {
  id: string;
  role: "user" | "assistant" | "event";
  content: string;
  origin: string;
  createdAt: string;
  learned?: LearnedItem[];
}

export interface ChatCharacter {
  id: string;
  name: string;
  avatarColor: string;
}

const LEARNED_LABEL: Record<LearnedItem["kind"], string> = {
  knowledge: "教わったこと",
  memory: "あなたのこと",
  next_topic: "次の話題",
};

function timeLabel(iso: string): string {
  const d = new Date(iso);
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function MessageBubble({
  message,
  character,
  onSpeak,
  speaking,
}: {
  message: UiMessage;
  character: ChatCharacter;
  onSpeak?: () => void;
  speaking: boolean;
}) {
  if (message.role === "event") {
    return (
      <Link
        href={`/characters/${character.id}`}
        className="mx-auto flex max-w-[90%] items-center gap-2 rounded-full border border-primary/30 bg-accent px-4 py-2 text-sm font-semibold text-accent-foreground"
      >
        <BookOpen className="size-4 shrink-0" aria-hidden="true" />
        {message.content}
      </Link>
    );
  }

  if (message.role === "user") {
    return (
      <div className="flex items-end justify-end gap-2">
        <span className="text-xs text-muted-foreground">{timeLabel(message.createdAt)}</span>
        <p className="max-w-[78%] rounded-2xl rounded-br-md bg-primary px-4 py-2.5 whitespace-pre-wrap text-primary-foreground">{message.content}</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-start gap-2">
        <Avatar characterId={character.id} name={character.name} color={character.avatarColor} size="sm" />
        <div className="flex max-w-[78%] flex-col gap-1">
          <span className="text-xs font-semibold text-muted-foreground">{character.name}</span>
          <p className="rounded-2xl rounded-tl-md bg-card px-4 py-2.5 whitespace-pre-wrap shadow-sm">{message.content}</p>
          <div className="flex items-center gap-3 text-xs text-muted-foreground">
            <span>{timeLabel(message.createdAt)}</span>
            {message.origin === "demo" && <span className="rounded bg-warning px-1.5 py-0.5 font-semibold text-warning-foreground">デモ応答</span>}
            {onSpeak && (
              <button type="button" onClick={onSpeak} className="flex items-center gap-1 font-semibold text-primary" aria-label={speaking ? "読み上げを止める" : "読み上げる"}>
                {speaking ? <Pause className="size-4" aria-hidden="true" /> : <Volume2 className="size-4" aria-hidden="true" />}
                {speaking ? "停止" : "読み上げ"}
              </button>
            )}
          </div>
        </div>
      </div>
      {message.learned && message.learned.length > 0 && (
        <Link
          href={`/characters/${character.id}`}
          className={cn("ml-12 flex max-w-[85%] flex-col gap-1 rounded-2xl border border-primary/30 bg-accent px-4 py-3 text-sm text-accent-foreground")}
        >
          <span className="flex items-center gap-1.5 font-bold">
            <NotebookPen className="size-4" aria-hidden="true" />
            {character.name}が覚えました
          </span>
          <ul className="flex flex-col gap-0.5">
            {message.learned.map((item, i) => (
              <li key={i}>
                <span className="font-semibold">{LEARNED_LABEL[item.kind]}：</span>
                {item.label}
              </li>
            ))}
          </ul>
          <span className="text-xs underline">これまでの歩みを見る</span>
        </Link>
      )}
    </div>
  );
}
