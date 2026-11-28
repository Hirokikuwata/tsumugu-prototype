"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FlaskConical, Keyboard, LogOut, MessagesSquare, Mic, NotebookPen, Play, RotateCcw, ScrollText, SendHorizontal, Square, Users, Volume2, VolumeX, X } from "lucide-react";
import type { FigureState } from "@/components/chat/character-figure";
import { SpeechBubble } from "@/components/chat/speech-bubble";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { AUTO_SEND_KEY, AUTO_SPEAK_KEY, VOICE_INPUT_KEY, useLocalSetting } from "@/hooks/use-local-setting";
import { useSpeechRecognition, useSpeechSynthesis } from "@/hooks/use-speech";
import { useVoiceQueue } from "@/hooks/use-voice-queue";
import { parseSseStream } from "@/lib/sse";
import type { GroupStreamEvent } from "@/lib/types";
import { cn } from "@/lib/utils";
import { GroupStage, type GroupMemberView } from "./group-stage";

interface GroupUiMessage {
  id: string;
  role: "user" | "assistant";
  speakerId: string | null;
  content: string;
  origin: string;
}

/** One character line in the playback queue. */
interface Line {
  key: string;
  speakerId: string;
  text: string;
  streaming: boolean;
  origin: string;
  /** Spoken with synthesized clips (Gemini voice) instead of the browser voice. */
  voice: boolean;
  clips: { seq: number; text: string; data: string | null }[];
  /** All clips of the line have arrived. */
  audioDone: boolean;
}

const REVEAL_INTERVAL_MS = 40;
/** Silence before the characters keep talking on their own. */
const IDLE_CONTINUE_MS = 7000;
/** Character-only turns allowed in a row before waiting for the user again. */
const MAX_IDLE_TURNS = 3;
const headerAction =
  "flex w-14 shrink-0 flex-col items-center gap-0.5 rounded-xl py-1 text-xs font-semibold text-foreground hover:bg-secondary disabled:opacity-40 aria-pressed:text-primary";

export function GroupChatView({ members, mode }: { members: GroupMemberView[]; mode: "live" | "demo" }) {
  const memberIds = useMemo(() => members.map((m) => m.id), [members]);
  const byId = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  const [messages, setMessages] = useState<GroupUiMessage[]>([]);
  const [lines, setLines] = useState<Line[]>([]);
  const [shown, setShown] = useState(0);
  const [revealed, setRevealed] = useState(0);
  const [draft, setDraft] = useState("");
  const [composer, setComposer] = useState<"voice" | "text">("voice");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [learning, setLearning] = useState(false);
  const [notice, setNotice] = useState<string[] | null>(null);
  const [logOpen, setLogOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [autoContinue, setAutoContinue] = useState(true);
  const [idleTurns, setIdleTurns] = useState(0);
  const [voiceEnabled] = useLocalSetting(VOICE_INPUT_KEY, true);
  const [autoSpeak, setAutoSpeak] = useLocalSetting(AUTO_SPEAK_KEY, true);
  const [autoSend] = useLocalSetting(AUTO_SEND_KEY, false);
  const tts = useSpeechSynthesis();
  const stt = useSpeechRecognition((text) => setDraft((prev) => `${prev}${text}`));
  const requestRef = useRef<{ controller: AbortController; idle: boolean } | null>(null);
  const spokenRef = useRef(new Set<string>());
  const voice = useVoiceQueue({
    fallbackSpeak: (text, done) => {
      if (!tts.supported) return done();
      tts.speak(`clip-${Date.now()}`, text, done, done);
    },
  });
  // Browsers only play audio after a user gesture; until then the browser voice is used.
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const unlockAudio = voice.unlock;
  useEffect(() => {
    const unlock = (): void => {
      unlockAudio();
      setAudioUnlocked(true);
    };
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, [unlockAudio]);
  const enqueuedRef = useRef(new Map<string, number>());

  const current = lines[shown] ?? null;
  const currentLength = current ? Array.from(current.text).length : 0;
  const fullyRevealed = !!current && !current.streaming && revealed >= currentLength;
  const useClips = !!current?.voice && autoSpeak && audioUnlocked;
  const speakingCurrent = !!current && (tts.speakingId === current.key || (useClips && voice.playing));
  const caughtUp = !current || (fullyRevealed && shown >= lines.length - 1 && !speakingCurrent && (!useClips || current.audioDone));

  // Load this combination's past conversation.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/group?ids=${memberIds.map(encodeURIComponent).join(",")}`);
        if (!res.ok) throw new Error();
        const data = (await res.json()) as { messages: GroupUiMessage[] };
        if (cancelled) return;
        setMessages(data.messages);
        const last = [...data.messages].reverse().find((m) => m.role === "assistant" && m.speakerId);
        if (last) {
          spokenRef.current.add(last.id);
          setLines([{ key: last.id, speakerId: last.speakerId!, text: last.content, streaming: false, origin: last.origin, voice: false, clips: [], audioDone: true }]);
          setRevealed(Number.MAX_SAFE_INTEGER);
        }
      } catch {
        if (!cancelled) setError("会話の読み込みに失敗しました。");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
      requestRef.current?.controller.abort();
    };
  }, [memberIds]);

  // Typewriter reveal of the current line.
  useEffect(() => {
    if (!current || revealed >= currentLength) return;
    const t = setTimeout(() => setRevealed((r) => r + 1), REVEAL_INTERVAL_MS);
    return () => clearTimeout(t);
  }, [current, revealed, currentLength]);

  const linesLengthRef = useRef(0);
  linesLengthRef.current = lines.length;
  const shownRef = useRef(0);
  shownRef.current = shown;
  const advance = useCallback(() => {
    if (shownRef.current >= linesLengthRef.current - 1) return;
    setShown(shownRef.current + 1);
    setRevealed(0);
  }, []);

  // Synthesized voice: play the current line's clips as they arrive.
  const enqueue = voice.enqueue;
  useEffect(() => {
    if (!current || !useClips) return;
    const done = enqueuedRef.current.get(current.key) ?? 0;
    for (const c of current.clips.slice(done)) enqueue(c.seq, c.text, c.data);
    enqueuedRef.current.set(current.key, current.clips.length);
  }, [current, useClips, enqueue]);

  // Synthesized voice: move on once every clip has been played.
  const stopVoice = voice.stop;
  useEffect(() => {
    if (!current || !fullyRevealed || !useClips) return;
    if (!current.audioDone || voice.playing) {
      // Never wait on audio forever (blocked playback, lost clips).
      const key = current.key;
      const t = setTimeout(() => {
        stopVoice();
        setLines((prev) => prev.map((l) => (l.key === key ? { ...l, audioDone: true } : l)));
      }, Math.max(10_000, currentLength * 400));
      return () => clearTimeout(t);
    }
    if (shown >= lines.length - 1) return;
    const t = setTimeout(advance, 350);
    return () => clearTimeout(t);
  }, [current, fullyRevealed, useClips, voice.playing, stopVoice, currentLength, shown, lines.length, advance]);

  // Browser voice: read the finished line aloud (or wait a moment), then move on to the next speaker.
  useEffect(() => {
    if (!current || !fullyRevealed || useClips) return;
    if (autoSpeak && tts.supported && !spokenRef.current.has(current.key)) {
      spokenRef.current.add(current.key);
      tts.speak(current.key, current.text, () => setTimeout(advance, 350), () => setTimeout(advance, 800));
      return;
    }
    if (shown >= lines.length - 1) return;
    // Some browsers block speech without reporting an error, so never wait on it forever.
    const delay = speakingCurrent ? Math.max(5000, currentLength * 250) : autoSpeak && tts.supported ? 350 : 1200 + currentLength * 25;
    const t = setTimeout(() => {
      tts.cancel();
      advance();
    }, delay);
    return () => clearTimeout(t);
  }, [current, fullyRevealed, useClips, autoSpeak, tts, advance, speakingCurrent, shown, lines.length, currentLength]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 9000);
    return () => clearTimeout(t);
  }, [notice]);

  /** Stop characters talking among themselves so the user can speak (the user always comes first). */
  const interrupt = useCallback(() => {
    const req = requestRef.current;
    if (req?.idle) {
      req.controller.abort();
      requestRef.current = null;
      setSending(false);
      setLines((prev) => prev.slice(0, shown + 1).filter((l) => l.text).map((l) => ({ ...l, streaming: false, audioDone: true })));
    }
  }, [shown]);

  const run = useCallback(
    async (text: string | null) => {
      const controller = new AbortController();
      requestRef.current = { controller, idle: text === null };
      setSending(true);
      setError(null);
      const tempUserId = `tmp-user-${Date.now()}`;
      if (text !== null) {
        setMessages((prev) => [...prev, { id: tempUserId, role: "user", speakerId: null, content: text, origin: "user" }]);
      }
      let lineKey: string | null = null;
      // Audio may arrive after the next speaker has started; route it by speaker.
      const lineOf = new Map<string, string>();
      try {
        const res = await fetch("/api/group", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ memberIds, message: text }),
          signal: controller.signal,
        });
        if (!res.ok || !res.body) {
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(data.error ?? "送信に失敗しました。");
        }
        for await (const raw of parseSseStream(res.body)) {
          const event = raw as GroupStreamEvent;
          switch (event.type) {
            case "meta":
              if (event.userMessageId) {
                const id = event.userMessageId;
                setMessages((prev) => prev.map((m) => (m.id === tempUserId ? { ...m, id } : m)));
              }
              break;
            case "speaker": {
              const key = `line-${event.characterId}-${Date.now()}`;
              lineKey = key;
              lineOf.set(event.characterId, key);
              // Queued behind the current line; playback moves on once that line is finished.
              setLines((prev) => [
                ...prev,
                { key, speakerId: event.characterId, text: "", streaming: true, origin: mode, voice: event.voice, clips: [], audioDone: !event.voice },
              ]);
              break;
            }
            case "delta": {
              const key = lineKey;
              setLines((prev) => prev.map((l) => (l.key === key ? { ...l, text: l.text + event.text } : l)));
              break;
            }
            case "done": {
              const key = lineKey;
              setLines((prev) => prev.map((l) => (l.key === key ? { ...l, text: event.content, streaming: false } : l)));
              setMessages((prev) => [...prev, { id: event.messageId, role: "assistant", speakerId: event.characterId, content: event.content, origin: mode }]);
              break;
            }
            case "audio": {
              const key = lineOf.get(event.characterId);
              const clip = { seq: event.seq, text: event.text, data: event.data };
              setLines((prev) => prev.map((l) => (l.key === key ? { ...l, clips: [...l.clips, clip] } : l)));
              break;
            }
            case "audio_end": {
              const key = lineOf.get(event.characterId);
              setLines((prev) => prev.map((l) => (l.key === key ? { ...l, audioDone: true } : l)));
              break;
            }
            case "learning":
              setLearning(true);
              break;
            case "learned":
              setLearning(false);
              if (event.items.length > 0) setNotice(event.items.map((i) => i.label));
              break;
            case "error":
              setError(event.message);
              break;
          }
        }
      } catch (e) {
        if (controller.signal.aborted) return;
        if (text !== null) {
          setMessages((prev) => prev.filter((m) => m.id !== tempUserId));
          setDraft(text);
        }
        setError(e instanceof Error ? e.message : "送信に失敗しました。");
      } finally {
        if (requestRef.current?.controller === controller) {
          requestRef.current = null;
          setSending(false);
          setLearning(false);
          setLines((prev) => prev.filter((l) => l.text || !l.streaming).map((l) => (l.streaming || !l.audioDone ? { ...l, streaming: false, audioDone: true } : l)));
        }
      }
    },
    [memberIds, mode],
  );

  const send = useCallback(
    (raw: string) => {
      const text = raw.trim();
      if (!text) return;
      if (requestRef.current && !requestRef.current.idle) return;
      interrupt();
      if (stt.listening) stt.stop();
      tts.cancel();
      voice.stop();
      setDraft("");
      setIdleTurns(0);
      // Skip lines that are still queued: the user's message comes first.
      setLines((prev) => prev.slice(0, shown + 1).map((l) => ({ ...l, streaming: false, audioDone: true })));
      setRevealed(Number.MAX_SAFE_INTEGER);
      void run(text);
    },
    [interrupt, stt, tts, voice, run, shown],
  );

  const continueTalk = useCallback(() => {
    if (requestRef.current) return;
    setIdleTurns((n) => n + 1);
    void run(null);
  }, [run]);

  // When the user stays quiet, let the characters keep the conversation going for a while.
  const hasHistory = messages.length > 0;
  useEffect(() => {
    if (!autoContinue || loading || sending || !caughtUp || !hasHistory || stt.listening || draft.trim() || idleTurns >= MAX_IDLE_TURNS) return;
    const t = setTimeout(continueTalk, IDLE_CONTINUE_MS);
    return () => clearTimeout(t);
  }, [autoContinue, loading, sending, caughtUp, hasHistory, stt.listening, draft, idleTurns, continueTalk]);

  // Optional hands-free mode: send as soon as recognition ends.
  const wasListening = useRef(false);
  useEffect(() => {
    if (wasListening.current && !stt.listening && autoSend && draft.trim()) send(draft);
    wasListening.current = stt.listening;
  }, [stt.listening, autoSend, draft, send]);

  const onBubbleTap = (): void => {
    if (!current) return;
    if (revealed < currentLength) {
      setRevealed(currentLength);
      return;
    }
    tts.cancel();
    voice.stop();
    advance();
  };

  const toggleMic = (): void => {
    if (stt.listening) {
      stt.stop();
      return;
    }
    interrupt();
    tts.cancel();
    voice.stop();
    setDraft("");
    stt.start();
  };

  const activeId = current?.speakerId ?? null;
  const states: Record<string, FigureState> = {};
  for (const m of members) {
    if (stt.listening) states[m.id] = "listening";
    else if (m.id !== activeId || !current) states[m.id] = "idle";
    else if (!current.text) states[m.id] = "thinking";
    else states[m.id] = speakingCurrent || revealed < currentLength ? "talking" : "idle";
  }

  const userSending = sending && requestRef.current?.idle === false;
  const voiceAvailable = voiceEnabled && stt.supported !== false;
  const showConfirm = composer === "voice" && !stt.listening && !!draft.trim();
  const activeMember = activeId ? byId.get(activeId) : undefined;
  const title = members.map((m) => m.name).join("・");

  return (
    <div className="mx-auto flex h-dvh max-w-xl flex-col bg-gradient-to-b from-[#e9f1ea] via-[#f4f0e4] to-[#efe6d2]">
      <header className="flex items-center gap-1 bg-card/80 px-2 py-2 backdrop-blur">
        <div className="flex min-w-0 flex-1 flex-col pl-2 leading-tight">
          <h1 className="truncate text-lg font-bold">{title}</h1>
          <span className="text-xs text-muted-foreground">みんなで会話（{members.length}人）</span>
        </div>
        <button type="button" className={headerAction} onClick={() => setLogOpen(true)} aria-haspopup="dialog">
          <ScrollText className="size-6" aria-hidden="true" />
          記録
        </button>
        <button type="button" className={headerAction} aria-pressed={autoContinue} onClick={() => setAutoContinue((v) => !v)}>
          <MessagesSquare className="size-6" aria-hidden="true" />
          {autoContinue ? "おまかせ" : "待つ"}
        </button>
        <button
          type="button"
          className={headerAction}
          aria-pressed={autoSpeak}
          disabled={!tts.supported}
          onClick={() => {
            if (autoSpeak) {
              tts.cancel();
              voice.stop();
            }
            setAutoSpeak(!autoSpeak);
          }}
        >
          {autoSpeak ? <Volume2 className="size-6" aria-hidden="true" /> : <VolumeX className="size-6" aria-hidden="true" />}
          {autoSpeak ? "声あり" : "声なし"}
        </button>
      </header>

      {mode === "demo" && (
        <div className="flex items-center gap-2 bg-warning px-4 py-1.5 text-sm text-warning-foreground" role="status">
          <FlaskConical className="size-4 shrink-0" aria-hidden="true" />
          デモモード：AIに接続していません
        </div>
      )}

      <main className="relative flex min-h-0 flex-1 flex-col">
        <div className="flex items-center justify-between px-4 pt-2">
          <Link href="/" prefetch={false} className="flex items-center gap-1 rounded-full bg-card/95 px-3 py-1.5 text-xs font-semibold shadow-sm hover:bg-secondary">
            <LogOut className="size-4 -scale-x-100" aria-hidden="true" />
            退出
          </Link>
          <Link href={`/group?pick=${memberIds.join(",")}`} prefetch={false} className="flex items-center gap-1 rounded-full bg-card/95 px-3 py-1.5 text-xs font-semibold shadow-sm hover:bg-secondary">
            <Users className="size-4" aria-hidden="true" />
            メンバーを変える
          </Link>
        </div>

        {notice && (
          <div className="absolute inset-x-4 top-12 z-10 flex items-start gap-2 rounded-2xl border-2 border-primary/30 bg-card/95 px-4 py-2.5 text-sm shadow-md" role="status">
            <NotebookPen className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <span className="flex min-w-0 flex-col">
              <span className="font-bold text-accent-foreground">この顔ぶれで覚えました</span>
              {notice.map((item, i) => (
                <span key={i} className="truncate">{item}</span>
              ))}
            </span>
          </div>
        )}

        <div className="flex min-h-0 flex-1 flex-col items-center justify-end-safe gap-3 overflow-y-auto px-3 pb-3">
          <div className="mt-6 w-full">
            <GroupStage members={members} activeId={activeId} states={states} />
          </div>
          <p className="text-center text-xs text-muted-foreground">全員AIが演じる架空のキャラクターです</p>

          {loading ? (
            <p className="py-6 text-muted-foreground">読み込み中…</p>
          ) : current && activeMember ? (
            current.text ? (
              <SpeechBubble
                name={activeMember.name}
                color={activeMember.avatarColor}
                text={current.text}
                revealed={revealed}
                canAdvance={shown < lines.length - 1}
                isDemo={current.origin === "demo"}
                aiVoiceTag={!!activeMember.family}
                onTap={onBubbleTap}
              />
            ) : (
              <div className="relative w-full rounded-[2rem] border-[3px] border-[#e6dcc4] bg-[#fffbef] px-6 pt-7 pb-6 shadow-[0_6px_0_#e6dcc4]" role="status" aria-label={`${activeMember.name}が考えています`}>
                <span className="absolute -top-4 left-5 -rotate-2 rounded-full px-4 py-1 text-base font-bold text-white shadow-sm" style={{ backgroundColor: activeMember.avatarColor }}>
                  {activeMember.name}
                </span>
                <div className="flex min-h-[4.5em] items-center justify-center gap-2" aria-hidden="true">
                  {[0, 1, 2].map((i) => (
                    <span key={i} className="typing-dot size-3 rounded-full bg-muted-foreground" style={{ animationDelay: `${i * 0.2}s` }} />
                  ))}
                </div>
              </div>
            )
          ) : (
            <p className="w-full rounded-[2rem] border-[3px] border-dashed border-[#e6dcc4] bg-[#fffbef]/70 px-6 py-6 text-center text-lg text-muted-foreground">
              みんなに話しかけてみましょう。名前を呼ぶと、その人が答えます
            </p>
          )}

          {learning && <p className="text-sm text-muted-foreground">今の話を覚えています…</p>}
          {!sending && caughtUp && hasHistory && autoContinue && idleTurns >= MAX_IDLE_TURNS && (
            <p className="text-sm text-muted-foreground">みんな、あなたのお話を待っています</p>
          )}
        </div>
      </main>

      <footer className="flex flex-col gap-3 bg-card/90 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] backdrop-blur">
        {error && (
          <p role="alert" className="rounded-xl bg-[#fbe9e7] px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        )}
        {stt.error && <p className="text-sm text-destructive">{stt.error}</p>}
        {(stt.listening || showConfirm) && (
          <div className="rounded-2xl bg-muted px-4 py-3">
            <p className="text-xs font-semibold text-muted-foreground">{stt.listening ? "聞いています…" : "あなたの言葉"}</p>
            <p className="text-lg">{`${draft}${stt.interim}` || "…"}</p>
          </div>
        )}

        {showConfirm ? (
          <div className="grid grid-cols-2 gap-3">
            <Button size="lg" variant="outline" onClick={() => setDraft("")}>
              <RotateCcw aria-hidden="true" />
              言い直す
            </Button>
            <Button size="lg" onClick={() => send(draft)} disabled={userSending}>
              <SendHorizontal aria-hidden="true" />
              送る
            </Button>
          </div>
        ) : composer === "text" || !voiceAvailable ? (
          <div className="flex items-end gap-2">
            {voiceAvailable && (
              <Button variant="secondary" size="icon" aria-label="声で話す" onClick={() => setComposer("voice")}>
                <Mic />
              </Button>
            )}
            <Textarea
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                interrupt();
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  send(draft);
                }
              }}
              rows={1}
              maxLength={2000}
              placeholder="みんなへのメッセージ"
              aria-label="メッセージ"
              className="max-h-32 min-h-12 resize-none py-2.5"
            />
            <Button size="icon" onClick={() => send(draft)} disabled={!draft.trim() || userSending} aria-label="送信">
              <SendHorizontal />
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
            <button type="button" onClick={() => setComposer("text")} className="flex flex-col items-center gap-1 text-sm font-semibold text-muted-foreground">
              <span className="flex size-12 items-center justify-center rounded-full bg-secondary">
                <Keyboard className="size-6" aria-hidden="true" />
              </span>
              文字で書く
            </button>
            <button
              type="button"
              onClick={toggleMic}
              disabled={userSending || !stt.supported}
              aria-pressed={stt.listening}
              aria-label={stt.listening ? "話し終わった" : "押して話す"}
              className={cn(
                "flex size-24 flex-col items-center justify-center rounded-full text-primary-foreground shadow-lg transition-colors disabled:opacity-50",
                stt.listening ? "listen-ring bg-[#a8261b]" : "bg-primary",
              )}
            >
              {stt.listening ? <Square className="size-9" aria-hidden="true" /> : <Mic className="size-10" aria-hidden="true" />}
              <span className="text-sm font-bold">{stt.listening ? "おわり" : "話す"}</span>
            </button>
            <button
              type="button"
              onClick={continueTalk}
              disabled={sending || !hasHistory}
              className="flex flex-col items-center gap-1 text-sm font-semibold text-muted-foreground disabled:opacity-40"
            >
              <span className="flex size-12 items-center justify-center rounded-full bg-secondary">
                <Play className="size-6" aria-hidden="true" />
              </span>
              つづきを聞く
            </button>
          </div>
        )}
      </footer>

      {logOpen && (
        <div className="fixed inset-0 z-30 flex flex-col bg-black/30" role="dialog" aria-modal="true" aria-label="会話の記録">
          <div className="mx-auto mt-auto flex max-h-[80dvh] w-full max-w-xl flex-col rounded-t-3xl bg-card">
            <div className="flex items-center justify-between border-b px-4 py-3">
              <h2 className="text-lg font-bold">会話の記録</h2>
              <button type="button" onClick={() => setLogOpen(false)} aria-label="閉じる" className="rounded-full p-2 hover:bg-secondary">
                <X className="size-5" />
              </button>
            </div>
            <ol className="flex flex-col gap-3 overflow-y-auto px-4 py-3">
              {messages.length === 0 && <li className="text-sm text-muted-foreground">まだ会話がありません</li>}
              {messages.map((m) => {
                const speaker = m.speakerId ? byId.get(m.speakerId) : undefined;
                return (
                  <li key={m.id} className={cn("flex flex-col gap-0.5", m.role === "user" && "items-end")}>
                    <span className="text-xs font-bold" style={speaker ? { color: speaker.avatarColor } : undefined}>
                      {m.role === "user" ? "あなた" : (speaker?.name ?? "")}
                    </span>
                    <p className={cn("max-w-[85%] rounded-2xl px-3 py-2", m.role === "user" ? "bg-primary text-primary-foreground" : "bg-muted")}>{m.content}</p>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
      )}
    </div>
  );
}
