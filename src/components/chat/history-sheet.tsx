"use client";

import { X } from "lucide-react";
import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { MessageBubble, type ChatCharacter, type UiMessage } from "./message-bubble";

interface HistorySheetProps {
  open: boolean;
  onClose: () => void;
  messages: UiMessage[];
  character: ChatCharacter;
  speakingId: string | null;
  onSpeak?: (m: UiMessage) => void;
}

/** Full conversation log, opened on demand from the voice-first chat screen. */
export function HistorySheet({ open, onClose, messages, character, speakingId, onSpeak }: HistorySheetProps) {
  const bottomRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open) bottomRef.current?.scrollIntoView({ block: "end" });
  }, [open, messages.length]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-30 flex flex-col bg-black/30" role="dialog" aria-modal="true" aria-label="会話の記録">
      <div className="mx-auto mt-12 flex w-full max-w-xl flex-1 flex-col overflow-hidden rounded-t-3xl bg-[#f3efe4]">
        <div className="flex items-center justify-between border-b border-border bg-card px-4 py-3">
          <h2 className="text-lg font-bold">{character.name}との会話の記録</h2>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="閉じる">
            <X />
          </Button>
        </div>
        <div className="flex-1 overflow-y-auto px-3 py-4">
          {messages.length === 0 ? (
            <p className="text-center text-muted-foreground">まだ会話はありません。</p>
          ) : (
            <div className="flex flex-col gap-3">
              {messages.map((m) => (
                <MessageBubble
                  key={m.id}
                  message={m}
                  character={character}
                  speaking={speakingId === m.id}
                  onSpeak={onSpeak ? () => onSpeak(m) : undefined}
                />
              ))}
            </div>
          )}
          <div ref={bottomRef} />
        </div>
      </div>
    </div>
  );
}
