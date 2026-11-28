"use client";

import { Bot, ChevronDown } from "lucide-react";

interface SpeechBubbleProps {
  name: string;
  color: string;
  text: string;
  revealed: number;
  canAdvance: boolean;
  isDemo: boolean;
  onTap: () => void;
  /** Family characters: always mark the line as an AI voice (never confused with the real person). */
  aiVoiceTag?: boolean;
}

/** Game-style speech bubble with a name tag and typewriter reveal. */
export function SpeechBubble({ name, color, text, revealed, canAdvance, isDemo, onTap, aiVoiceTag = false }: SpeechBubbleProps) {
  const visible = Array.from(text).slice(0, revealed).join("");
  const done = revealed >= Array.from(text).length;
  return (
    <button
      type="button"
      onClick={onTap}
      className="relative w-full rounded-[2rem] border-[3px] border-[#e6dcc4] bg-[#fffbef] px-6 pt-7 pb-6 text-left shadow-[0_6px_0_#e6dcc4]"
      aria-label={canAdvance ? "次へ進む" : `${name}のセリフ`}
    >
      <span
        className="absolute -top-4 left-5 -rotate-2 rounded-full px-4 py-1 text-base font-bold text-white shadow-sm"
        style={{ backgroundColor: color }}
      >
        {name}
      </span>
      {(aiVoiceTag || isDemo) && (
        <span className="absolute -top-3 right-5 flex gap-1.5">
          {aiVoiceTag && (
            <span className="flex items-center gap-1 rounded-full bg-[#5b5a8c] px-2.5 py-0.5 text-xs font-bold text-white">
              <Bot className="size-3.5" aria-hidden="true" />
              AIの声
            </span>
          )}
          {isDemo && <span className="rounded-full bg-warning px-2.5 py-0.5 text-xs font-bold text-warning-foreground">デモ応答</span>}
        </span>
      )}
      <p className="min-h-[4.5em] text-[1.3rem] leading-relaxed font-medium">
        {visible}
        <span className="sr-only">{Array.from(text).slice(revealed).join("")}</span>
      </p>
      {done && canAdvance && (
        <ChevronDown className="next-hint absolute right-6 bottom-3 size-7" style={{ color }} aria-hidden="true" />
      )}
    </button>
  );
}
