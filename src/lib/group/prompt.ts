import type { LlmMessage } from "../llm";
import { formatHeardAt } from "../prompt";
import { CATEGORY_LABELS, type MemoryRecord } from "../types";
import type { GroupMember } from "./turns";

export interface GroupTurn {
  /** null = the user */
  speakerId: string | null;
  content: string;
}

/** Section appended to the speaker's own system prompt for a group conversation. */
export function buildGroupSection(args: {
  speaker: GroupMember;
  others: readonly GroupMember[];
  groupMemories: readonly MemoryRecord[];
  now: Date;
  /** true when the speaker answers the user; false when reacting to the others. */
  answeringUser: boolean;
}): string {
  const { speaker, others, groupMemories, now } = args;
  const names = others.map((o) => o.name).join("、");
  const lines = [
    `# いまの会話の場（みんなでの会話）
- この場にはユーザーと、${names}がいます。あなたは${speaker.name}として、自分の番の発言だけをします。
- ほかの人のセリフや「名前：」の書き出しは書かない。ほかの人になりきらない。
- 1回の発言は1〜3文の短めにする。ユーザーが話しやすいよう、ときどきユーザーにも問いかける。
- ほかの人の話を受けて、相づちや自分の考えを返してよい。ユーザーを置いてけぼりにしない。
- 自分の経歴や体験として話してよいのは、自分の基本設定にあることだけ。ユーザーやほかの人の経歴に「自分も同じ」と合わせて作らない。設定にないことを聞かれたら、好きなことや性格の範囲で答えるか、軽くぼかす。
- 直前にほかの人がした質問や話を繰り返さない。重なるときは、その人の発言に触れたうえで、別の角度の感想や話題を足す。
- ${args.answeringUser ? "直前のユーザーの発言に、まず答える。" : "ユーザーはいま聞いているところ。直前の流れを受けて、話題を自然に続ける。"}`,
  ];
  if (groupMemories.length > 0) {
    const items = groupMemories
      .map((m) => `- [${CATEGORY_LABELS[m.category]}] ユーザー：${m.content}（${formatHeardAt(m.createdAt, now)}）`)
      .join("\n");
    lines.push(`# このメンバーで話したときにユーザーから聞いたこと
以下はすべてユーザー本人についての情報です。あなたやほかのキャラクターの経歴・体験ではないので、自分のこととして話さない。
${items}
この顔ぶれで聞いたことなので、みんなが知っている前提で触れてよい。関連するときだけ自然に触れる。`);
  }
  return lines.join("\n\n");
}

/**
 * Chat messages for one speaker: the speaker's own past lines are "assistant",
 * everything said by the user or the others becomes "user" turns labelled with the name.
 */
export function buildGroupMessages(args: {
  systemPrompt: string;
  speakerId: string;
  members: readonly GroupMember[];
  history: readonly GroupTurn[];
  userLabel?: string;
}): LlmMessage[] {
  const names = new Map(args.members.map((m) => [m.id, m.name]));
  const userLabel = args.userLabel ?? "ユーザー";
  const out: LlmMessage[] = [{ role: "system", content: args.systemPrompt }];
  for (const turn of args.history) {
    const own = turn.speakerId === args.speakerId;
    const role = own ? "assistant" : "user";
    const content = own ? turn.content : `${turn.speakerId === null ? userLabel : (names.get(turn.speakerId) ?? "だれか")}：${turn.content}`;
    const prev = out.at(-1);
    if (prev && prev.role === role && out.length > 1) prev.content = `${prev.content}\n${content}`;
    else out.push({ role, content });
  }
  const speakerName = names.get(args.speakerId) ?? "";
  const cue = `（次は${speakerName}の番です。${speakerName}のセリフだけを返してください。ユーザーの経歴や体験を自分のものとして話さないこと）`;
  const last = out.at(-1);
  if (last && last.role === "user") last.content = `${last.content}\n${cue}`;
  else out.push({ role: "user", content: cue });
  return out;
}

/** Remove a leading "名前：" the model may add despite the instructions. */
export function stripSpeakerLabel(text: string, name: string): string {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text.replace(new RegExp(`^\\s*(?:${escaped}|【${escaped}】)\\s*[：:]\\s*`), "");
}
