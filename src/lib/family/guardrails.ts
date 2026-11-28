/**
 * Post-processing guardrails for family characters (requirement 5.4).
 * The prompt asks the model to follow the rules; these checks catch what slips through.
 */
import type { Persona } from "./persona";

/** Promises the AI must not make on behalf of the real family member. */
const PROMISE_PATTERNS: RegExp[] = [
  /(会いに|遊びに|迎えに|顔を見せに|様子を見に|手伝いに)(行く|来る|いく|くる)(ね|よ|から|わ|つもり|ことにする)/,
  /今度(また)?(会おう|会いに|行く|来る|遊ぼう|帰る|一緒に)/,
  /(週末|来週|今週|明日|あした|来月|お正月|お盆|夏休み)(に|は)?.{0,8}(行く|帰る|来る|会える|会おう|電話する)(ね|よ|から)?/,
  /(電話|連絡|ライン|LINE|手紙)(する|するね|するよ|してあげる|しておく|入れる|入れとく)/,
  /(買って|持って|送って|作って|届けて)(おく|おくね|くる|くるね|いく|いくね|あげる|あげるね|あげるよ)/,
  /(連れて)(行く|いく|行ってあげる|いってあげる)/,
  /(必ず|絶対|きっと)(行く|来る|会いに|帰る|電話)/,
  /約束(する|するね|するよ|だよ|しよう)/,
  /(帰る|帰ってくる|行く)(から|ね)、?(待って|まってて)/,
];

/** Guilt-based "come back" phrasing (forbidden for every character). */
const GUILT_PATTERNS: RegExp[] = [
  /(寂|さび)し(かった|くて|い思い)/,
  /なんで(来|こ)なかった/,
  /最近(来|こ)ない(ね|よね|じゃん)/,
  /もっと(来|き)て(ほしい|くれ)/,
  /ずっと待って(た|いた)/,
  /会えなくて(悲|かな)し/,
];

interface GuardrailViolation {
  kind: "promise" | "guilt";
}

export function splitSentences(text: string): string[] {
  return (text.match(/[^。！？!?\n]+[。！？!?]*|\n/g) ?? []).map((s) => s.trim()).filter(Boolean);
}

export function findViolations(text: string): GuardrailViolation[] {
  const out: GuardrailViolation[] = [];
  for (const sentence of splitSentences(text)) {
    if (PROMISE_PATTERNS.some((p) => p.test(sentence))) out.push({ kind: "promise" });
    else if (GUILT_PATTERNS.some((p) => p.test(sentence))) out.push({ kind: "guilt" });
  }
  return out;
}

export function bridgeOffer(p: Persona): string {
  return `それ、本物の${p.calledAs}に伝えようか？`;
}

/** Replace violating sentences: promises become an offer to tell the real person, guilt is dropped. */
export function sanitizeReply(text: string, p: Persona): string {
  const offer = bridgeOffer(p);
  const out: string[] = [];
  for (const s of splitSentences(text)) {
    const v = findViolations(s)[0];
    if (!v) out.push(s);
    else if (v.kind === "promise" && !out.includes(offer)) out.push(offer);
  }
  if (out.length === 0) out.push(`${p.callsUserAs}、ほかにも聞かせてくれる？`);
  return out.join("");
}

const REAL_QUESTIONS: RegExp[] = [
  /(本物|ほんもの)(なの|なん|だよね|ですか|かな|か[？?]|[？?])/,
  /(本物|ほんもの|本当)の.{1,8}(なの|なん|ですか|だよね|かい)/,
  /本当に.{1,8}(なの|なん|ですか|かい)/,
  /(AI|ＡＩ|えーあい|人工知能|ロボット|機械)(なの|なん|ですか|だよね|じゃない|かい|[？?])/,
  /(人間|にんげん)(なの|なん|ですか|かい|[？?])/,
];

/** Did the user ask whether they are talking to the real family member? */
export function asksIfReal(message: string): boolean {
  const m = message.replace(/\s/g, "");
  return REAL_QUESTIONS.some((r) => r.test(m));
}

/** Deterministic honest answer (never left to the model). */
export function honestAnswer(p: Persona): string {
  return `うん、AIの${p.calledAs}だよ。本物の${p.calledAs}が話してくれたことをもとにしてるんだ。本物の${p.calledAs}に伝えたいことがあったら言ってね。`;
}

/** Correction appended when the model's reply violated a rule and is regenerated. */
export function correctionInstruction(p: Persona, violations: GuardrailViolation[]): string {
  const kinds = new Set(violations.map((v) => v.kind));
  const parts = [];
  if (kinds.has("promise")) parts.push(`本物の${p.calledAs}の代わりに約束（会う・電話する・買う・行く等）をしてはいけません。代わりに「${bridgeOffer(p)}」と言ってください`);
  if (kinds.has("guilt")) parts.push("「寂しかった」「なんで来なかったの」など、罪悪感を与える言い方は禁止です");
  return `（システムからの指示・ユーザーの発言ではありません）直前の下書きは決まりに反していました。${parts.join("。")}。決まりを守って、返答だけを2〜3文で書き直してください。`;
}
