"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Mail, Play, UserRound, X } from "lucide-react";
import { Button } from "@/components/ui/button";

export interface BridgeAsk {
  id: string;
  summary: string;
}

interface Reply {
  id: string;
  text: string | null;
  hasAudio: boolean;
  isRealVoice: boolean;
}

/**
 * Bridge UI on the chat screen:
 * - the ask "tell the real X?" with explicit buttons (the voice answer works too);
 * - replies from the real person. Recorded replies are played exactly as recorded and
 *   labelled "本人の声" in a different colour and icon; they are never synthesized.
 */
export function BridgePanel({
  characterId,
  calledAs,
  ask,
  onAskResolved,
  reloadKey,
  onRealVoicePlaying,
}: {
  characterId: string;
  calledAs: string;
  ask: BridgeAsk | null;
  onAskResolved: () => void;
  reloadKey: number;
  onRealVoicePlaying: () => void;
}) {
  const [replies, setReplies] = useState<Reply[]>([]);
  const [serverAsk, setServerAsk] = useState<BridgeAsk | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetch(`/api/bridge/inbox/${characterId}`)
      .then((r) => (r.ok ? (r.json() as Promise<{ replies: Reply[]; ask: BridgeAsk | null }>) : { replies: [], ask: null }))
      .then((d) => {
        if (cancelled) return;
        setReplies(d.replies);
        setServerAsk(d.ask);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [characterId, reloadKey]);

  const current = ask ?? serverAsk;

  const decide = async (decision: "yes" | "no"): Promise<void> => {
    if (!current) return;
    setBusy(true);
    try {
      await fetch(`/api/bridge/${current.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ decision }) });
      setDone(decision === "yes" ? `本物の${calledAs}に伝えました` : "伝えないでおきます");
      setServerAsk(null);
      onAskResolved();
      setTimeout(() => setDone(null), 5000);
    } finally {
      setBusy(false);
    }
  };

  const play = (r: Reply): void => {
    onRealVoicePlaying();
    audioRef.current?.pause();
    const audio = new Audio(`/api/bridge/${r.id}/audio`);
    audioRef.current = audio;
    void audio.play();
    void fetch(`/api/bridge/${r.id}/played`, { method: "POST" });
  };

  if (!current && replies.length === 0 && !done) return null;

  return (
    <div className="flex w-full flex-col gap-2">
      {done && (
        <p role="status" className="rounded-xl bg-accent px-4 py-2 text-center font-semibold text-accent-foreground">
          {done}
        </p>
      )}
      {current && (
        <div className="rounded-2xl border-2 border-primary/40 bg-card px-4 py-3 shadow-sm">
          <p className="flex items-center gap-2 font-bold">
            <Mail className="size-5 text-primary" aria-hidden="true" />
            本物の{calledAs}に伝えますか？
          </p>
          <p className="mt-1 text-lg">「{current.summary}」</p>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <Button variant="outline" size="lg" disabled={busy} onClick={() => void decide("no")}>
              <X aria-hidden="true" />
              伝えない
            </Button>
            <Button size="lg" disabled={busy} onClick={() => void decide("yes")}>
              <Check aria-hidden="true" />
              伝える
            </Button>
          </div>
        </div>
      )}
      {replies.map((r) => (
        <div key={r.id} className="rounded-2xl border-[3px] border-[#d9822b] bg-[#fff4e6] px-4 py-3 shadow-sm">
          <p className="flex items-center gap-2 text-sm font-bold text-[#8a4b0f]">
            <span className="flex items-center gap-1 rounded-full bg-[#d9822b] px-2.5 py-0.5 text-white">
              <UserRound className="size-4" aria-hidden="true" />
              {r.isRealVoice ? "本人の声" : "本人の言葉"}
            </span>
            本物の{calledAs}からの返事
          </p>
          {r.hasAudio ? (
            <Button className="mt-2 w-full bg-[#d9822b] text-white hover:bg-[#c2701f]" size="lg" onClick={() => play(r)}>
              <Play aria-hidden="true" />
              本物の{calledAs}の声を聞く
            </Button>
          ) : (
            <p className="mt-2 text-lg">{r.text}</p>
          )}
        </div>
      ))}
    </div>
  );
}
