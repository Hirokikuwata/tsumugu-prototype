"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FlaskConical, History, Keyboard, LogOut, Mic, NotebookPen, RotateCcw, ScrollText, SendHorizontal, Settings, Sprout, Square, Users, Volume2, VolumeX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { AUTO_SEND_KEY, AUTO_SPEAK_KEY, VOICE_INPUT_KEY, useLocalSetting } from "@/hooks/use-local-setting";
import { useSpeechRecognition, useSpeechSynthesis } from "@/hooks/use-speech";
import { useVoiceQueue } from "@/hooks/use-voice-queue";
import { BridgePanel, type BridgeAsk } from "@/components/family/bridge-panel";
import { FamilyFigure } from "@/components/family/family-figure";
import { DEFAULT_AVATAR, type AvatarParams } from "@/lib/family/types";
import { MODERATOR_GREETING_KEY, type ModeratorReply } from "@/lib/moderator";
import { completePrefixLength, isPageFinal, splitIntoPages } from "@/lib/pagination";
import { parseSseStream } from "@/lib/sse";
import type { ChatStreamEvent, LearnedItem } from "@/lib/types";
import { cn } from "@/lib/utils";
import { CharacterFigure, type FigureState } from "./character-figure";
import { HistorySheet } from "./history-sheet";
import type { ChatCharacter, UiMessage } from "./message-bubble";
import { SpeechBubble } from "./speech-bubble";

interface ChatViewProps {
  character: ChatCharacter;
  stageLabel: string;
  mode: "live" | "demo";
  /** Family characters (family bridge): parts avatar and their replicated voice. */
  family?: { avatar: AvatarParams | null; calledAs: string } | null;
  moderator?: { characterIds: string[]; greeting: string; farewells: string[] };
}

/** Sentence clips of one family-voice line (seq order). */
interface VoiceLine {
  texts: string[];
  clips: (string | null)[];
}

/** Index of the page containing character `offset` of the line. */
function pageOfOffset(pages: string[], offset: number): number {
  let end = 0;
  for (let i = 0; i < pages.length; i++) {
    end += Array.from(pages[i] ?? "").length;
    if (offset < end) return i;
  }
  return Math.max(0, pages.length - 1);
}

/** The character line currently shown in the speech bubble. */
interface Line {
  key: string;
  text: string;
  streaming: boolean;
  origin: string;
  isPast: boolean;
  handoffHref?: string;
}

interface Notice {
  title: string;
  items: string[];
}

const REVEAL_INTERVAL_MS = 45;
const headerAction =
  "flex w-14 shrink-0 flex-col items-center gap-0.5 rounded-xl py-1 text-xs font-semibold text-foreground hover:bg-secondary disabled:opacity-40";
const sceneAction =
  "absolute top-2 z-20 flex size-12 flex-col items-center justify-center rounded-full bg-card/95 text-[10px] font-semibold shadow-sm hover:bg-secondary";
const LEARNED_LABEL: Record<LearnedItem["kind"], string> = { knowledge: "教わったこと", memory: "あなたのこと", next_topic: "次の話題" };

export function ChatView({ character, stageLabel, mode, family = null, moderator }: ChatViewProps) {
  const router = useRouter();
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [line, setLine] = useState<Line | null>(null);
  const moderatorRequest = useRef<AbortController | null>(null);
  const [bridgeAsk, setBridgeAsk] = useState<BridgeAsk | null>(null);
  const [bridgeReload, setBridgeReload] = useState(0);
  const [pageIndex, setPageIndex] = useState(0);
  const [revealed, setRevealed] = useState(0);
  const [draft, setDraft] = useState("");
  const [lastUserText, setLastUserText] = useState<string | null>(null);
  const [composer, setComposer] = useState<"voice" | "text">("voice");
  const [loading, setLoading] = useState(!moderator);
  const [submitting, setSending] = useState(false);
  const sending = submitting || !!line?.handoffHref;
  const [awaitingReply, setAwaitingReply] = useState(false);
  const [learning, setLearning] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [voiceEnabled] = useLocalSetting(VOICE_INPUT_KEY, true);
  const [autoSpeak, setAutoSpeak] = useLocalSetting(AUTO_SPEAK_KEY, true);
  const [autoSend] = useLocalSetting(AUTO_SEND_KEY, false);
  const tts = useSpeechSynthesis();
  const voiceLinesRef = useRef(new Map<string, VoiceLine>());
  const activeVoiceLineRef = useRef<string | null>(null);
  const voice = useVoiceQueue({
    onClipStart: (seq) => {
      const v = activeVoiceLineRef.current ? voiceLinesRef.current.get(activeVoiceLineRef.current) : undefined;
      if (!v || seq < 0) return;
      const offset = v.texts.slice(0, seq).reduce((n, t) => n + Array.from(t).length, 0);
      const target = pageOfOffset(pagesRef.current, offset);
      setPageIndex((i) => Math.max(i, target));
    },
    fallbackSpeak: (text, done) => {
      if (!tts.supported) return done();
      tts.speak(`voice-fallback-${Date.now()}`, text, done);
    },
  });
  const stt = useSpeechRecognition((text) => setDraft((prev) => `${prev}${text}`));

  const pages = useMemo(() => (line ? (line.handoffHref ? [line.text] : splitIntoPages(line.text)) : []), [line]);
  const currentPage = pages[pageIndex] ?? "";
  const pageLength = Array.from(currentPage).length;
  const pageFinal = line ? isPageFinal(pageIndex, pages.length, !line.streaming) : false;
  // While the page is still streaming, reveal only complete sentences.
  const revealLimit = pageFinal ? pageLength : completePrefixLength(currentPage);
  const hasNextPage = pageIndex < pages.length - 1;
  const pageKey = line ? `${line.key}:${pageIndex}` : "";

  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  const spokenRef = useRef(new Set<string>());
  const autoSpeakRef = useRef(autoSpeak);
  useEffect(() => {
    autoSpeakRef.current = autoSpeak;
    return () => {
      autoSpeakRef.current = false;
    };
  }, [autoSpeak]);

  const showLine = useCallback((next: Line, alreadySpoken = false) => {
    if (alreadySpoken) spokenRef.current.add(`${next.key}:0`);
    setLine(next);
    setPageIndex(0);
    setRevealed(next.handoffHref ? Number.MAX_SAFE_INTEGER : 0);
  }, []);

  const moderatorGreeting = moderator?.greeting;
  useEffect(() => {
    if (!moderatorGreeting) return;
    try {
      if (window.sessionStorage.getItem(MODERATOR_GREETING_KEY)) return;
      window.sessionStorage.setItem(MODERATOR_GREETING_KEY, "true");
    } catch {
      return;
    }
    showLine({ key: "greeting", text: moderatorGreeting, streaming: false, origin: "system", isPast: false });
  }, [moderatorGreeting, showLine]);

  // Deliver due events first (the character may speak first), then load history.
  // The promise is kept in a ref so React Strict Mode's double effect run opens only once.
  const openRef = useRef<Promise<UiMessage[]> | null>(null);
  const isModerator = !!moderator;
  useEffect(() => {
    if (isModerator) return () => moderatorRequest.current?.abort();
    let cancelled = false;
    (async () => {
      try {
        openRef.current ??= fetch("/api/chat/open", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ characterId: character.id }),
        })
          .then((r) => r.json() as Promise<{ messages?: UiMessage[] }>)
          .then((d) => d.messages ?? [])
          .catch(() => []);
        const opened = await openRef.current;
        const res = await fetch(`/api/conversations/${character.id}`);
        if (!res.ok) throw new Error("会話の読み込みに失敗しました。");
        const data = (await res.json()) as { messages: UiMessage[] };
        if (cancelled) return;
        setMessages(data.messages);

        const event = opened.find((m) => m.role === "event");
        if (event) setNotice({ title: event.content, items: [] });
        const greeting = opened.find((m) => m.role === "assistant");
        const lastAssistant = [...data.messages].reverse().find((m) => m.role === "assistant");
        if (greeting) {
          showLine({ key: greeting.id, text: greeting.content, streaming: false, origin: greeting.origin, isPast: false });
        } else if (lastAssistant) {
          // Show where the conversation left off, without reading it aloud again.
          showLine({ key: lastAssistant.id, text: lastAssistant.content, streaming: false, origin: lastAssistant.origin, isPast: true }, true);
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
    };
  }, [character.id, isModerator, showLine]);

  // When leaving the chat, ask the server to extract memories from pending turns.
  useEffect(() => {
    if (isModerator) return;
    const finalize = (): void => {
      navigator.sendBeacon?.(`/api/conversations/${character.id}/finalize`);
    };
    window.addEventListener("pagehide", finalize);
    return () => {
      window.removeEventListener("pagehide", finalize);
      finalize();
    };
  }, [character.id, isModerator]);

  // Typewriter reveal of the current page.
  useEffect(() => {
    if (revealed >= revealLimit) return;
    const t = setTimeout(() => setRevealed((r) => r + 1), REVEAL_INTERVAL_MS);
    return () => clearTimeout(t);
  }, [revealed, revealLimit]);

  useEffect(() => setRevealed((r) => (r === Number.MAX_SAFE_INTEGER ? r : 0)), [pageIndex]);

  const advance = useCallback(() => {
    setPageIndex((i) => Math.min(i + 1, pagesRef.current.length - 1));
  }, []);

  // Read each page aloud once it is complete, then move on to the next page.
  useEffect(() => {
    if (!line || line.handoffHref || !pageFinal || !autoSpeakRef.current || !tts.supported) return;
    // Lines spoken in the family voice are driven by the clip queue instead.
    if (voiceLinesRef.current.has(line.key)) return;
    if (spokenRef.current.has(pageKey)) return;
    spokenRef.current.add(pageKey);
    const index = pageIndex;
    tts.speak(pageKey, currentPage, () => {
      if (index < pagesRef.current.length - 1) setTimeout(advance, 400);
    });
  }, [line, pageFinal, pageKey, pageIndex, currentPage, tts, advance]);

  const { speak, cancel, supported: speechSupported } = tts;
  const voicedHandoff = !!line?.handoffHref && voiceLinesRef.current.has(line.key) && autoSpeak;
  const handoffVoiceStarted = useRef(false);
  // Handoff spoken in a synthesized voice: move on once the clip has finished playing.
  useEffect(() => {
    const target = line?.handoffHref;
    if (!target || !voicedHandoff) {
      handoffVoiceStarted.current = false;
      return;
    }
    if (voice.playing) {
      handoffVoiceStarted.current = true;
      return;
    }
    const delay = handoffVoiceStarted.current ? 650 : Math.max(6000, Array.from(line.text).length * 300);
    const t = setTimeout(() => router.push(target), delay);
    return () => clearTimeout(t);
  }, [line, voicedHandoff, voice.playing, router]);

  useEffect(() => {
    const target = line?.handoffHref;
    if (!target || voicedHandoff) return;
    const navigate = () => router.push(target);
    if (!autoSpeak || !speechSupported) {
      const timeout = setTimeout(navigate, 2000);
      return () => clearTimeout(timeout);
    }

    let navigation: ReturnType<typeof setTimeout> | undefined;
    const waitToNavigate = (delay: number) => {
      clearTimeout(fallback);
      navigation ??= setTimeout(navigate, delay);
    };
    // Some browsers block speech without reporting an error.
    const fallback = setTimeout(() => waitToNavigate(0), Math.max(6000, Array.from(line.text).length * 300));
    speak(`${line.key}:0`, line.text, () => waitToNavigate(650), () => waitToNavigate(2000));
    return () => {
      clearTimeout(fallback);
      clearTimeout(navigation);
      cancel();
    };
  }, [line, autoSpeak, speechSupported, speak, cancel, router, voicedHandoff]);

  const notify = useCallback((n: Notice) => {
    setNotice(n);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 9000);
    return () => clearTimeout(t);
  }, [notice]);

  const send = useCallback(
    async (raw: string) => {
      const text = raw.trim();
      if (!text || sending) return;
      if (stt.listening) stt.stop();
      tts.cancel();
      voice.stop();
      const backchannel = family && autoSpeakRef.current ? new AbortController() : null;
      if (backchannel) {
        // Backchannel in the family voice right after the user finishes talking.
        voice.unlock();
        void fetch(`/api/family/backchannel/${character.id}`, { signal: backchannel.signal })
          .then(async (r) => (r.status === 200 ? r.arrayBuffer() : null))
          .then((buf) => {
            const active = activeVoiceLineRef.current ? voiceLinesRef.current.get(activeVoiceLineRef.current) : undefined;
            if (buf && !backchannel.signal.aborted && autoSpeakRef.current && !active?.texts.length) voice.enqueue(-1, "", buf);
          })
          .catch(() => undefined);
      }
      // Unlock audio playback inside the user's gesture so synthesized voices can play.
      if (autoSpeakRef.current) voice.unlock();
      activeVoiceLineRef.current = null;
      setDraft("");
      setError(null);
      setSending(true);
      setAwaitingReply(true);
      setLastUserText(text);
      const tempUserId = `tmp-user-${Date.now()}`;
      const lineKey = `line-${Date.now()}`;
      setMessages((prev) => [...prev, { id: tempUserId, role: "user", content: text, origin: "user", createdAt: new Date().toISOString() }]);

      if (moderator) {
        const request = new AbortController();
        moderatorRequest.current = request;
        const history = messages
          .flatMap(({ role, content }) => role === "event" ? [] : [{ role, content }])
          .slice(-6);
        try {
          const res = await fetch("/api/chat/moderator", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ message: text, history }),
            signal: request.signal,
          });
          const data = (await res.json()) as ModeratorReply & { audio?: string | null; error?: string };
          if (request.signal.aborted) return;
          if (!res.ok) throw new Error(data.error ?? "送信に失敗しました。");
          const handoffHref = data.switchTo && moderator.characterIds.includes(data.switchTo) ? `/chat/${encodeURIComponent(data.switchTo)}` : undefined;
          if (data.audio) {
            // The reception speaks in its own synthesized voice.
            voiceLinesRef.current.set(lineKey, { texts: [data.reply], clips: [data.audio] });
            activeVoiceLineRef.current = lineKey;
            if (autoSpeakRef.current) voice.enqueue(0, data.reply, data.audio);
          }
          showLine({ key: lineKey, text: data.reply, streaming: false, origin: mode, isPast: false, handoffHref });
          setMessages((prev) => [...prev, { id: lineKey, role: "assistant", content: data.reply, origin: mode, createdAt: new Date().toISOString() }]);
        } catch (e) {
          if (request.signal.aborted) return;
          setMessages((prev) => prev.filter(({ id }) => id !== tempUserId));
          setDraft(text);
          setError(e instanceof Error ? e.message : "送信に失敗しました。");
        } finally {
          if (!request.signal.aborted) {
            setSending(false);
            setAwaitingReply(false);
          }
        }
        return;
      }

      let assistantId: string | null = null;
      let started = false;
      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ characterId: character.id, message: text }),
        });
        if (!res.ok || !res.body) {
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(data.error ?? "送信に失敗しました。");
        }
        for await (const rawEvent of parseSseStream(res.body)) {
          const event = rawEvent as ChatStreamEvent;
          switch (event.type) {
            case "handoff": {
              backchannel?.abort();
              voice.stop();
              setAwaitingReply(false);
              setMessages((prev) => prev.filter(({ id }) => id !== tempUserId));
              const handoffHref = event.characterId === null ? "/" : `/chat/${encodeURIComponent(event.characterId)}`;
              showLine({ key: lineKey, text: event.text, streaming: false, origin: "system", isPast: false, handoffHref });
              break;
            }
            case "meta":
              setMessages((prev) => prev.map((m) => (m.id === tempUserId ? { ...m, id: event.userMessageId } : m)));
              if (event.bridgeResolved) {
                setBridgeAsk(null);
                setBridgeReload((n) => n + 1);
              }
              if (event.voice) {
                voiceLinesRef.current.set(lineKey, { texts: [], clips: [] });
                activeVoiceLineRef.current = lineKey;
              }
              break;
            case "append":
              setLine((l) => (l && l.key === lineKey ? { ...l, text: l.text + event.text } : l));
              setMessages((prev) => prev.map((m) => (m.id === event.messageId ? { ...m, content: m.content + event.text } : m)));
              break;
            case "bridge_ask":
              setBridgeAsk({ id: event.id, summary: event.summary });
              break;
            case "audio": {
              const v = voiceLinesRef.current.get(lineKey);
              if (!v) break;
              v.texts[event.seq] = event.text;
              v.clips[event.seq] = event.data;
              if (autoSpeakRef.current) voice.enqueue(event.seq, event.text, event.data);
              break;
            }
            case "delta":
              if (!started) {
                started = true;
                setAwaitingReply(false);
                showLine({ key: lineKey, text: event.text, streaming: true, origin: mode, isPast: false });
              } else {
                setLine((l) => (l && l.key === lineKey ? { ...l, text: l.text + event.text } : l));
              }
              break;
            case "done": {
              const id = event.messageId;
              assistantId = id;
              setLine((l) => (l && l.key === lineKey ? { ...l, text: event.content, streaming: false } : l));
              setMessages((prev) => [...prev, { id, role: "assistant", content: event.content, origin: mode, createdAt: new Date().toISOString() }]);
              setSending(false);
              break;
            }
            case "learning":
              setLearning(true);
              break;
            case "learned": {
              setLearning(false);
              const items = event.items;
              if (items.length > 0) {
                const target = assistantId;
                setMessages((prev) => prev.map((m) => (m.id === target ? { ...m, learned: items } : m)));
                notify({ title: `${character.name}が覚えました`, items: items.map((i) => `${LEARNED_LABEL[i.kind]}：${i.label}`) });
              }
              break;
            }
            case "error":
              setError(event.message);
              break;
          }
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "送信に失敗しました。");
      } finally {
        setSending(false);
        setAwaitingReply(false);
        setLearning(false);
      }
    },
    [sending, character.id, character.name, mode, stt, tts, voice.enqueue, voice.stop, voice.unlock, family, showLine, notify, moderator, messages],
  );

  // Optional hands-free mode: send as soon as recognition ends.
  const wasListening = useRef(false);
  useEffect(() => {
    if (wasListening.current && !stt.listening && autoSend && draft.trim()) void send(draft);
    wasListening.current = stt.listening;
  }, [stt.listening, autoSend, draft, send]);

  const onBubbleTap = (): void => {
    if (revealed < revealLimit) {
      setRevealed(revealLimit);
      return;
    }
    if (hasNextPage) {
      tts.cancel();
      voice.stop();
      advance();
    }
  };

  const replay = (): void => {
    if (!currentPage) return;
    const v = line ? voiceLinesRef.current.get(line.key) : undefined;
    if (v) {
      // Replay the family-voice clips that belong to the current page.
      tts.cancel();
      voice.stop();
      voice.unlock();
      activeVoiceLineRef.current = line!.key;
      let offset = 0;
      v.texts.forEach((t, seq) => {
        if (pageOfOffset(pages, offset) === pageIndex) voice.enqueue(seq, t, v.clips[seq] ?? null);
        offset += Array.from(t).length;
      });
      return;
    }
    tts.speak(pageKey, currentPage, () => {
      if (pageIndex < pagesRef.current.length - 1) setTimeout(advance, 400);
    });
  };

  const toggleMic = (): void => {
    if (stt.listening) {
      stt.stop();
      return;
    }
    tts.cancel();
    voice.stop();
    setDraft("");
    stt.start();
  };

  const speakingLine = (!!line && !!tts.speakingId?.startsWith(`${line.key}:`)) || voice.playing;
  const figureState: FigureState = stt.listening
    ? "listening"
    : awaitingReply
      ? "thinking"
      : speakingLine || (!!line && revealed < revealLimit)
        ? "talking"
        : "idle";

  const voiceAvailable = voiceEnabled && stt.supported !== false;
  const showConfirm = composer === "voice" && !stt.listening && !!draft.trim() && !sending;

  return (
    <div className="mx-auto flex h-dvh max-w-xl flex-col bg-gradient-to-b from-[#e9f1ea] via-[#f4f0e4] to-[#efe6d2]">
      <header className="flex items-center gap-1 bg-card/80 px-2 py-2 backdrop-blur">
        <div className="flex min-w-0 flex-1 flex-col pl-2 leading-tight">
          <h1 className="truncate text-lg font-bold">{character.name}</h1>
          <span className="text-xs leading-tight text-muted-foreground">{stageLabel}</span>
        </div>
        {moderator ? (
          <>
            <Link href="/group" className={cn(headerAction, "text-primary")}>
              <Users className="size-6" aria-hidden="true" />
              みんなで
            </Link>
            <Link href="/history" className={headerAction}>
              <History className="size-6" aria-hidden="true" />
              履歴
            </Link>
            <Link href="/settings" className={headerAction}>
              <Settings className="size-6" aria-hidden="true" />
              設定
            </Link>
          </>
        ) : (
          <>
            <button type="button" className={headerAction} onClick={() => setHistoryOpen(true)} aria-haspopup="dialog">
              <ScrollText className="size-6" aria-hidden="true" />
              記録
            </button>
            <Link href={`/characters/${character.id}`} className={cn(headerAction, "text-primary")}>
              <Sprout className="size-6" aria-hidden="true" />
              歩み
            </Link>
          </>
        )}
      </header>

      {mode === "demo" && (
        <div className="flex items-center gap-2 bg-warning px-4 py-1.5 text-sm text-warning-foreground" role="status">
          <FlaskConical className="size-4 shrink-0" aria-hidden="true" />
          デモモード：AIに接続していません
        </div>
      )}

      {moderator?.farewells.map((farewell, index) => (
        <p key={index} className="bg-muted px-4 py-2 text-sm" role="status">{farewell}</p>
      ))}

      <main className="relative flex min-h-0 flex-1 flex-col">
        <p className="sr-only" role="status">{line?.handoffHref ? line.text : ""}</p>
        {!moderator && (
          <Link href="/" prefetch={false} className={cn(sceneAction, "left-4")}>
            <LogOut className="size-5 -scale-x-100" aria-hidden="true" />
            退出
          </Link>
        )}
        <button
          type="button"
          className={cn(sceneAction, "right-4 disabled:opacity-40")}
          aria-label="声あり"
          aria-pressed={autoSpeak}
          onClick={() => {
            autoSpeakRef.current = !autoSpeak;
            if (autoSpeak) {
              tts.cancel();
              voice.stop();
            }
            setAutoSpeak(!autoSpeak);
          }}
          disabled={!tts.supported && !family}
        >
          {autoSpeak ? <Volume2 className="size-5" aria-hidden="true" /> : <VolumeX className="size-5" aria-hidden="true" />}
          {autoSpeak ? "声あり" : "声なし"}
        </button>
        {notice && (
          <Link
            href={`/characters/${character.id}`}
            className="absolute inset-x-4 top-16 z-10 flex items-start gap-2 rounded-2xl border-2 border-primary/30 bg-card/95 px-4 py-2.5 text-sm shadow-md"
            role="status"
          >
            <NotebookPen className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <span className="flex min-w-0 flex-col">
              <span className="font-bold text-accent-foreground">{notice.title}</span>
              {notice.items.map((item, i) => (
                <span key={i} className="truncate">
                  {item}
                </span>
              ))}
            </span>
          </Link>
        )}

        <div className="flex min-h-0 flex-1 flex-col items-center justify-end-safe gap-3 overflow-y-auto px-4 pb-3">
          {family ? (
            <FamilyFigure
              params={family.avatar ?? DEFAULT_AVATAR}
              state={figureState}
              mouth={voice.playing ? voice.mouth : undefined}
              className="mt-14 h-[min(30vh,240px)] shrink-0 aspect-[200/240]"
            />
          ) : (
            <CharacterFigure characterId={character.id} state={figureState} className="mt-14 h-[min(30vh,240px)] shrink-0 aspect-[200/240]" />
          )}

          {!moderator && (
            <p className="-mt-2 text-xs text-muted-foreground">
              {family ? `${character.name}はAIです。本物の${family.calledAs}ではありません` : `${character.name}はAIが演じる架空のキャラクターです`}
            </p>
          )}

          {loading ? (
            <p className="py-6 text-muted-foreground">読み込み中…</p>
          ) : awaitingReply ? (
            <div className="relative w-full rounded-[2rem] border-[3px] border-[#e6dcc4] bg-[#fffbef] px-6 pt-7 pb-6 shadow-[0_6px_0_#e6dcc4]" role="status" aria-label={`${character.name}が考えています`}>
              <span className="absolute -top-4 left-5 -rotate-2 rounded-full px-4 py-1 text-base font-bold text-white shadow-sm" style={{ backgroundColor: character.avatarColor }}>
                {character.name}
              </span>
              <div className="flex min-h-[4.5em] items-center justify-center gap-2" aria-hidden="true">
                {[0, 1, 2].map((i) => (
                  <span key={i} className="typing-dot size-3 rounded-full bg-muted-foreground" style={{ animationDelay: `${i * 0.2}s` }} />
                ))}
              </div>
            </div>
          ) : line ? (
            <div className="w-full">
              {line.isPast && <p className="mb-2 text-center text-xs font-semibold text-muted-foreground">前回のつづき</p>}
              <SpeechBubble
                name={character.name}
                color={character.avatarColor}
                text={currentPage}
                revealed={revealed}
                canAdvance={hasNextPage}
                isDemo={line.origin === "demo"}
                aiVoiceTag={!!family}
                onTap={onBubbleTap}
              />
            </div>
          ) : (
            <p className="w-full rounded-[2rem] border-[3px] border-dashed border-[#e6dcc4] bg-[#fffbef]/70 px-6 py-6 text-center text-lg text-muted-foreground">
              {voiceAvailable ? "下のマイクを押して、話しかけてみましょう" : "下の入力欄から、話しかけてみましょう"}
            </p>
          )}

          {learning && <p className="text-sm text-muted-foreground">{character.name}が今の話を覚えています…</p>}

          {family && (
            <BridgePanel
              characterId={character.id}
              calledAs={family.calledAs}
              ask={bridgeAsk}
              reloadKey={bridgeReload}
              onAskResolved={() => setBridgeAsk(null)}
              onRealVoicePlaying={() => {
                tts.cancel();
                voice.stop();
              }}
            />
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
        {!stt.listening && !showConfirm && lastUserText && sending && (
          <p className="truncate text-center text-sm text-muted-foreground">あなた：「{lastUserText}」</p>
        )}

        {showConfirm ? (
          <div className="grid grid-cols-2 gap-3">
            <Button size="lg" variant="outline" onClick={() => setDraft("")}>
              <RotateCcw aria-hidden="true" />
              言い直す
            </Button>
            <Button size="lg" onClick={() => void send(draft)}>
              <SendHorizontal aria-hidden="true" />
              送る
            </Button>
          </div>
        ) : composer === "text" || !voiceAvailable ? (
          <div className="flex flex-col gap-2">
            {voiceEnabled && stt.supported === false && (
              <p className="text-xs text-muted-foreground">このブラウザは音声入力に対応していません。Chrome や Safari の最新版でお試しください。</p>
            )}
            <div className="flex items-end gap-2">
              {voiceAvailable && (
                <Button variant="secondary" size="icon" aria-label="声で話す" onClick={() => setComposer("voice")}>
                  <Mic />
                </Button>
              )}
              <Textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void send(draft);
                  }
                }}
                rows={1}
                maxLength={2000}
                placeholder="メッセージを入力"
                aria-label="メッセージ"
                className="max-h-32 min-h-12 resize-none py-2.5"
              />
              <Button size="icon" onClick={() => void send(draft)} disabled={!draft.trim() || sending} aria-label="送信">
                <SendHorizontal />
              </Button>
            </div>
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
              disabled={sending || !stt.supported}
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
              onClick={replay}
              disabled={!line || !!line.handoffHref || !tts.supported}
              className="flex flex-col items-center gap-1 text-sm font-semibold text-muted-foreground disabled:opacity-40"
            >
              <span className="flex size-12 items-center justify-center rounded-full bg-secondary">
                <Volume2 className="size-6" aria-hidden="true" />
              </span>
              もう一度聞く
            </button>
          </div>
        )}
      </footer>

      {!moderator && (
        <HistorySheet
          open={historyOpen}
          onClose={() => setHistoryOpen(false)}
          messages={messages}
          character={character}
          speakingId={tts.speakingId}
          onSpeak={tts.supported ? (m) => (tts.speakingId === m.id ? tts.cancel() : tts.speak(m.id, m.content)) : undefined}
        />
      )}
    </div>
  );
}
