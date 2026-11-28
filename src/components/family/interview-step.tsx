"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronRight, Keyboard, Mic, RotateCcw, SkipForward, Square, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { GEMINI_CONSENT_STATEMENT_JA } from "@/config/family/consent";
import { INTERVIEW_MEDIA_LINES, INTERVIEW_QUESTIONS, type InterviewField } from "@/config/family/interview";
import { useAnswerRecorder } from "@/hooks/use-answer-recorder";
import { samplesToWav } from "@/hooks/use-recorder";
import { useSpeechRecognition, useSpeechSynthesis } from "@/hooks/use-speech";
import { TARGET_SAMPLE_RATE, analyzeRecording, type QualityReport } from "@/lib/family/audio";
import { cn } from "@/lib/utils";
import { postJson, uploadFile, type MemberView } from "./api";
import { CameraCapture } from "./camera-capture";
import { RecorderCard } from "./recorder-card";
import { MATCH_MIN_SEC, VoiceMatch } from "./voice-match";

interface Turn {
  field: InterviewField | null;
  followUp: boolean;
  say: string;
  done: boolean;
  skipped: InterviewField[];
}

type Phase = "ready" | "thinking" | "speaking" | "listening" | "answering" | "done";
/** Before the questions: the consent statement and the photos, when consented and still missing. */
type Stage = "intro" | "consent_read" | "photo" | "questions";

const VOICE_CLIP_MIN_SEC = 10;
const VOICE_CLIP_MAX_SEC = 30;

interface Clip {
  wav: Blob;
  url: string;
  report: QualityReport;
}

interface LogLine {
  who: "ai" | "me";
  text: string;
}

/**
 * S5 as one sitting with the AI interviewer: it asks for the consent statement and
 * the photos first (only what was consented to and is still missing), then asks the
 * questions aloud and listens. The family member checks the recognised text before
 * sending it, and text input is always available. With voice consent, the answers
 * are also recorded so they can become the voice sample; the clip is played back
 * and sent only after the family member approves it. Whatever could not be taken
 * here is asked for in the separate steps after the interview.
 */
export function InterviewStep({
  member,
  busy,
  onMember,
  onFinish,
}: {
  member: MemberView;
  busy: boolean;
  onMember: (m: MemberView) => void;
  onFinish: () => void;
}) {
  const base = `/api/family/members/${member.id}/interview/turn`;
  const filesUrl = `/api/family/members/${member.id}/files`;
  const [stage, setStage] = useState<Stage>("intro");
  const [photosLater, setPhotosLater] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [clip, setClip] = useState<Clip | null>(null);
  const [clipDeclined, setClipDeclined] = useState(false);
  const heardRef = useRef(false);
  const [turn, setTurn] = useState<Turn | null>(null);
  const [phase, setPhase] = useState<Phase>("ready");
  const [draft, setDraft] = useState("");
  const [typing, setTyping] = useState(false);
  const [log, setLog] = useState<LogLine[]>([]);
  const [error, setError] = useState<string | null>(null);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  const consent = member.consent;
  const match = member.voiceMode === "match";
  // Match mode: the answers are measured on this device to pick a close prebuilt voice.
  // Replicate mode: they become the voice sample (after the consent statement).
  const wantsVoiceClip = !!consent?.voice && (match ? !member.voice : !!consent.hasConsentAudio && member.files.sourceAudio === 0);
  const clipMinSec = match ? MATCH_MIN_SEC : VOICE_CLIP_MIN_SEC;
  const [matchSamples, setMatchSamples] = useState<Float32Array | null>(null);

  const tts = useSpeechSynthesis();
  const stt = useSpeechRecognition(
    (text) => {
      if (phaseRef.current !== "listening") return;
      heardRef.current = true;
      setDraft((p) => `${p}${text}`);
    },
    { continuous: true },
  );
  const answers = useAnswerRecorder(wantsVoiceClip && !clipDeclined);
  const { stop: stopTake, clip: buildClip, failed: recordFailed, collectedSec } = answers;
  const voiceInput = stt.supported === true && !typing;

  // Recognition can end by itself (long silence); keep what was heard for review.
  useEffect(() => {
    if (!stt.listening && phase === "listening") {
      stopTake(heardRef.current);
      setPhase("answering");
    }
  }, [stt.listening, phase, stopTake]);

  // At the end, put the recorded answers together for the family member to check.
  useEffect(() => {
    if (phase !== "done" || !wantsVoiceClip || recordFailed || collectedSec < clipMinSec) return;
    const samples = buildClip();
    if (match) {
      setMatchSamples((prev) => prev ?? samples);
      return;
    }
    const wav = samplesToWav(samples);
    const next = { wav, url: URL.createObjectURL(wav), report: analyzeRecording(samples, TARGET_SAMPLE_RATE, { minSec: VOICE_CLIP_MIN_SEC, maxSec: VOICE_CLIP_MAX_SEC }) };
    setClip(next);
    return () => URL.revokeObjectURL(next.url);
  }, [phase, wantsVoiceClip, recordFailed, collectedSec, buildClip, match, clipMinSec]);

  const say = (text: string): void => {
    if (tts.supported) tts.speak(`interview-${Date.now()}`, text);
  };

  /** The first thing still to do before the questions, given the latest member state. */
  const nextStage = (m: MemberView, later = photosLater): Exclude<Stage, "intro"> => {
    if (m.voiceMode === "replicate" && m.consent?.voice && !m.consent.hasConsentAudio) return "consent_read";
    if (m.consent?.appearance && m.files.photos < 2 && !later) return "photo";
    return "questions";
  };

  const enter = (m: MemberView, later = photosLater): void => {
    const s = nextStage(m, later);
    setStage(s);
    if (s === "consent_read") say(INTERVIEW_MEDIA_LINES.consentRead);
    else if (s === "photo") say(m.files.photos === 0 ? INTERVIEW_MEDIA_LINES.photoFront : INTERVIEW_MEDIA_LINES.photoSide);
    else void request({});
  };

  const upload = async (kind: "consent_audio" | "photo" | "source_audio", file: Blob, name: string): Promise<MemberView | null> => {
    tts.cancel();
    setUploading(true);
    setError(null);
    try {
      const res = await uploadFile<{ member: MemberView }>(filesUrl, kind, file, name);
      onMember(res.member);
      return res.member;
    } catch (e) {
      setError(e instanceof Error ? e.message : "うまくいきませんでした。");
      return null;
    } finally {
      setUploading(false);
    }
  };

  const listen = (): void => {
    heardRef.current = false;
    setPhase("listening");
    void answers.start();
    stt.start();
  };

  const speak = (t: Turn): void => {
    const afterSpeech = (): void => {
      if (t.done) setPhase("done");
      else if (stt.supported && !typing) listen();
      else setPhase("answering");
    };
    if (!tts.supported) return afterSpeech();
    setPhase("speaking");
    tts.speak(`interview-${Date.now()}`, t.say, afterSpeech);
  };

  const request = async (body: Record<string, unknown>, mine?: string): Promise<void> => {
    stt.stop();
    tts.cancel();
    setError(null);
    setPhase("thinking");
    if (mine) setLog((l) => [...l, { who: "me", text: mine }]);
    try {
      const res = await postJson<{ member: MemberView; turn: Turn }>(base, { skipped: turn?.skipped ?? [], ...body });
      onMember(res.member);
      setTurn(res.turn);
      setDraft("");
      setLog((l) => [...l, { who: "ai", text: res.turn.say }]);
      speak(res.turn);
    } catch (e) {
      setError(e instanceof Error ? e.message : "うまくいきませんでした。");
      setPhase(turn ? "answering" : "ready");
    }
  };

  const send = (skip = false): void => {
    if (!turn?.field) return;
    if (skip) answers.discard();
    else answers.stop(heardRef.current);
    const text = `${draft}${phase === "listening" ? stt.interim : ""}`.trim();
    void request({ field: turn.field, utterance: skip ? "" : text, followUpUsed: turn.followUp, skip }, skip ? "（飛ばす）" : text);
  };

  const question = turn?.field ? INTERVIEW_QUESTIONS.find((q) => q.id === turn.field) : undefined;
  const answeredCount = member.interview.length;
  const canFinishEarly = member.interview.some((a) => a.questionId === "calledAs");
  const working = busy || uploading || phase === "thinking";
  const speaking = tts.speakingId !== null;

  const finishEarly = (): void => {
    stt.stop();
    tts.cancel();
    answers.stop(heardRef.current);
    setPhase("done");
  };

  if (stage === "intro") {
    const steps = [
      !match && consent?.voice && !consent.hasConsentAudio && "声をつくるための同意の文を、1回読み上げます。",
      consent?.appearance && member.files.photos < 2 && "カメラで写真を2枚撮ります（正面と、少し横向き）。",
      `${INTERVIEW_QUESTIONS.length}つほどの質問に、声で答えます。`,
    ].filter((x): x is string => !!x);
    return (
      <section className="flex flex-col gap-4">
        <h2 className="text-xl font-bold">AIの聞き手とのインタビュー（約5〜10分）</h2>
        <p>AIの聞き手が、声で順番に案内します。</p>
        <ol className="flex list-decimal flex-col gap-1.5 pl-6">
          {steps.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ol>
        <p>話した言葉は文字になるので、送る前に確かめて直せます。答えたくない質問は「飛ばして」と言うか、ボタンで飛ばせます。</p>
        <p className="text-sm text-muted-foreground">
          聞き手の声は端末の標準の声です。
          {consent?.voice && match
            ? " 声への同意をいただいたので、答えている間の声をこの端末の中で測り、最後に、あなたの声に近い声を3つ選びます。録音は送らず、保存もしません。"
            : consent?.voice
              ? " 声への同意をいただいたので、答えている間の声も録音します。声づくりに使う部分は、最後に聞き直して「使う」を選んだときだけ送ります。使わない録音は送らずに消します。"
              : " 録音は保存せず、文字だけを残します。"}
          {consent?.appearance && " カメラは写真を撮る間だけ使います。写真は特徴を読み取ったら削除します。"}
          {stt.supported === false && " この端末では音声の聞き取りが使えないため、文字で答えます。"}
        </p>
        {error && <p role="alert" className="font-semibold text-destructive">{error}</p>}
        <Button size="lg" onClick={() => enter(member)} disabled={working}>
          <Mic aria-hidden="true" />
          {answeredCount > 0 ? "続きから始める" : "インタビューを始める"}
        </Button>
      </section>
    );
  }

  if (stage === "consent_read") {
    return (
      <section className="flex flex-col gap-4">
        <Interviewer text={INTERVIEW_MEDIA_LINES.consentRead} speaking={speaking} />
        {error && <p role="alert" className="font-semibold text-destructive">{error}</p>}
        <RecorderCard
          title="同意の文の読み上げ"
          instructions="聞き手の声が終わってから「録音をはじめる」を押して、次の文を読んでください。"
          script={GEMINI_CONSENT_STATEMENT_JA}
          minSec={2}
          maxSec={20}
          busy={working || speaking}
          onSubmit={async (wav) => {
            const m = await upload("consent_audio", wav, "consent.wav");
            if (m) enter(m);
          }}
        />
      </section>
    );
  }

  if (stage === "photo") {
    const front = member.files.photos === 0;
    return (
      <section className="flex flex-col gap-4">
        <Interviewer text={front ? INTERVIEW_MEDIA_LINES.photoFront : INTERVIEW_MEDIA_LINES.photoSide} speaking={speaking} />
        {error && <p role="alert" className="font-semibold text-destructive">{error}</p>}
        <CameraCapture
          key={member.files.photos}
          label={`${front ? "1枚目：正面から" : "2枚目：少し横向きで"}（${member.files.photos} / 2 枚）`}
          busy={working}
          onCapture={async (jpeg) => {
            const m = await upload("photo", jpeg, "photo.jpg");
            if (m) enter(m);
          }}
          onSkip={() => {
            tts.cancel();
            setPhotosLater(true);
            enter(member, true);
          }}
        />
      </section>
    );
  }

  if (phase === "ready" && !turn) {
    return (
      <section className="flex flex-col gap-4">
        {error && <p role="alert" className="font-semibold text-destructive">{error}</p>}
        <Button size="lg" onClick={() => void request({})} disabled={working}>
          <Mic aria-hidden="true" />
          質問を始める
        </Button>
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-xl font-bold">人となりインタビュー</h2>
        <p className="text-sm text-muted-foreground">
          {answeredCount} / {INTERVIEW_QUESTIONS.length} 問
        </p>
      </div>

      <Interviewer
        text={phase === "done" && !turn?.done ? INTERVIEW_MEDIA_LINES.endedEarly : (turn?.say ?? "")}
        speaking={phase === "speaking"}
        thinking={phase === "thinking"}
        hint={question && !turn?.followUp && phase !== "done" ? question.hint : undefined}
      />

      {error && <p role="alert" className="font-semibold text-destructive">{error}</p>}

      {phase === "done" ? (
        <>
          {consent?.voice && match && matchSamples && <VoiceMatch member={member} samples={matchSamples} onChosen={onMember} />}
          {consent?.voice && match && matchSamples && !member.voice?.name && (
            <p className="text-sm text-muted-foreground">選ばずに「次へ進む」と、あとで選び直すか、声を使わずに進めます。</p>
          )}
          {consent?.voice && match && !matchSamples && !member.voice?.name && (
            <p className="rounded-xl bg-muted px-4 py-3">
              {recordFailed || collectedSec < clipMinSec
                ? "答えの声をうまく測れなかったので、このあと短い文を読んで、声を選びます（声を使わずに進むこともできます）。"
                : "声を比べる準備をしています…"}
            </p>
          )}
          {consent?.voice && !match && consent.hasConsentAudio && (
            <VoiceClipReview
              sent={member.files.sourceAudio > 0}
              clip={clip}
              unavailable={answers.failed || answers.collectedSec < VOICE_CLIP_MIN_SEC}
              declined={clipDeclined}
              busy={working}
              onUse={() => clip && void upload("source_audio", clip.wav, "voice.wav")}
              onDecline={() => setClipDeclined(true)}
            />
          )}
          <Button size="lg" onClick={onFinish} disabled={working}>
            次へ進む
            <ChevronRight aria-hidden="true" />
          </Button>
        </>
      ) : (
        <>
          <div className="flex flex-col gap-1">
            <p className="text-xs font-semibold text-muted-foreground">
              {phase === "listening" ? "聞いています…話し終わったら「答え終わった」を押してください" : "あなたの答え（直せます）"}
            </p>
            <Textarea
              value={phase === "listening" && stt.interim ? `${draft}${stt.interim}` : draft}
              onChange={(e) => setDraft(e.target.value)}
              readOnly={phase === "listening"}
              placeholder={question?.hint}
              rows={4}
              aria-label="あなたの答え"
              className={cn(phase === "listening" && "border-primary")}
            />
            {stt.error && <p className="text-sm text-destructive">{stt.error}</p>}
          </div>

          <div className="grid grid-cols-2 gap-3">
            {voiceInput &&
              (phase === "listening" ? (
                <Button variant="outline" onClick={() => stt.stop()}>
                  <Square aria-hidden="true" />
                  聞き取りを止める
                </Button>
              ) : (
                <Button variant="outline" onClick={listen} disabled={working || phase === "speaking"}>
                  <Mic aria-hidden="true" />
                  {draft ? "続けて話す" : "話して答える"}
                </Button>
              ))}
            <Button onClick={() => send(false)} disabled={working || !`${draft}${stt.interim}`.trim()} className={cn(!voiceInput && "col-span-2")}>
              答え終わった
              <ChevronRight aria-hidden="true" />
            </Button>
          </div>

          <div className="flex flex-wrap justify-center gap-x-4 gap-y-1">
            <Button variant="ghost" onClick={() => send(true)} disabled={working || !!question?.required}>
              <SkipForward aria-hidden="true" />
              {question?.required ? "この質問は必須です" : turn?.followUp ? "この深掘りは飛ばす" : "飛ばす"}
            </Button>
            {tts.supported && turn && (
              <Button variant="ghost" onClick={() => speak(turn)} disabled={working || phase === "speaking"}>
                <RotateCcw aria-hidden="true" />
                もう一度聞く
              </Button>
            )}
            {stt.supported && (
              <Button
                variant="ghost"
                onClick={() => {
                  stt.stop();
                  setTyping(!typing);
                  if (phase === "listening") setPhase("answering");
                }}
              >
                <Keyboard aria-hidden="true" />
                {typing ? "声で答える" : "文字で答える"}
              </Button>
            )}
          </div>

          {canFinishEarly && (
            <Button variant="link" onClick={finishEarly} disabled={working}>
              ここで質問を終える
            </Button>
          )}
        </>
      )}

      {log.length > 1 && (
        <details className="text-sm">
          <summary className="cursor-pointer font-semibold text-muted-foreground">これまでのやりとり</summary>
          <ul className="mt-2 flex flex-col gap-1.5">
            {log.map((l, i) => (
              <li key={i} className={cn("rounded-xl px-3 py-2", l.who === "ai" ? "bg-muted" : "bg-accent text-accent-foreground")}>
                <span className="font-semibold">{l.who === "ai" ? "聞き手：" : "あなた："}</span>
                {l.text}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function Interviewer({ text, speaking, thinking, hint }: { text: string; speaking: boolean; thinking?: boolean; hint?: string }) {
  return (
    <div aria-live="polite" className="rounded-2xl bg-muted px-4 py-3">
      <p className="text-xs font-semibold text-muted-foreground">
        聞き手（AI）{speaking ? "・話しています" : thinking ? "・考えています…" : ""}
      </p>
      <p className="text-lg font-semibold">{text}</p>
      {hint && <p className="mt-1 text-sm text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** The voice sample made from the answers: sent only when the family member chooses to. */
function VoiceClipReview({
  sent,
  clip,
  unavailable,
  declined,
  busy,
  onUse,
  onDecline,
}: {
  sent: boolean;
  clip: Clip | null;
  unavailable: boolean;
  declined: boolean;
  busy: boolean;
  onUse: () => void;
  onDecline: () => void;
}) {
  if (sent) {
    return (
      <p className="flex items-center gap-2 rounded-xl bg-accent px-4 py-3 font-semibold text-accent-foreground">
        <Check aria-hidden="true" />
        声の素材を送りました。
      </p>
    );
  }
  if (declined || unavailable || !clip) {
    return (
      <p className="rounded-xl bg-muted px-4 py-3">
        {declined
          ? "答えの録音は使わずに消しました。"
          : unavailable
            ? "答えの声をうまく録れなかったので、"
            : "答えの声をまとめています…"}
        {(declined || unavailable) && "このあと、短い文を読んで声だけを録ります（約30秒）。"}
      </p>
    );
  }
  const issues = clip.report.issues;
  return (
    <div className="flex flex-col gap-3 rounded-xl border-2 border-primary/30 p-4">
      <p className="font-bold">声づくりに使う録音（{clip.report.durationSec.toFixed(0)}秒）</p>
      <p className="text-sm text-muted-foreground">
        インタビューの答えから、話している部分をつなげました。聞いてみて、人に聞かれたくない話が入っていたら「使わない」を選んでください。そのときは、このあと短い文を読んで声を録ります。
      </p>
      {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
      <audio controls src={clip.url} className="w-full" />
      {issues.length > 0 && (
        <ul className="list-disc pl-5 text-warning-foreground">
          {issues.map((i) => (
            <li key={i}>{i}</li>
          ))}
        </ul>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Button variant="outline" onClick={onDecline} disabled={busy}>
          使わない
        </Button>
        <Button onClick={onUse} disabled={busy}>
          <Upload aria-hidden="true" />
          この声を使う
        </Button>
      </div>
    </div>
  );
}
