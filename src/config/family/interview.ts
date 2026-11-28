/**
 * Persona interview (S5). The questions and the interviewer prompt live here so
 * they can be swapped without touching the setup flow. Every question can be skipped.
 */
export type InterviewField =
  | "callsUserAs"
  | "calledAs"
  | "speechStyle"
  | "sharedMemories"
  | "learning"
  | "recentNews"
  | "ngTopics"
  | "messageForUser";

export interface InterviewQuestion {
  id: InterviewField;
  question: string;
  hint: string;
  required?: boolean;
  /** The AI interviewer may ask one short follow-up for this question. */
  followUp?: boolean;
}

export const INTERVIEW_QUESTIONS: InterviewQuestion[] = [
  { id: "callsUserAs", question: "ご本人のことを、ふだん何と呼んでいますか？", hint: "例：じいじ、おばあちゃん", required: true },
  { id: "calledAs", question: "ご本人から、あなたは何と呼ばれていますか？", hint: "例：たかし、たっくん", required: true },
  { id: "speechStyle", followUp: true, question: "口癖や、話し方の特徴を教えてください。", hint: "例：「まじで」が口癖、相槌が多い" },
  { id: "sharedMemories", followUp: true, question: "ご本人との思い出を2〜3個教えてください。", hint: "例：小学生のころ一緒に釣りに行った" },
  { id: "learning", followUp: true, question: "ご本人に教わったこと、これから教わりたいことは何ですか？", hint: "例：釣りの仕掛け、将棋、肉じゃがの作り方" },
  { id: "recentNews", followUp: true, question: "最近の近況を教えてください（仕事・学校・趣味など）。", hint: "例：大学で建築を勉強している" },
  { id: "ngTopics", question: "話題にしてほしくないことはありますか？", hint: "例：就職活動の話" },
  { id: "messageForUser", question: "ご本人に伝えたいことはありますか？", hint: "例：いつも元気でいてね" },
];

/**
 * Voice interview (S5). The interviewer speaks these fixed lines; only the short
 * acknowledgement and the optional follow-up come from the model.
 */
export const INTERVIEW_OPENING =
  "こんにちは。これから、村のキャラクターをつくるために、いくつか質問します。答えたくない質問は「飛ばして」と言ってください。途中でやめても大丈夫です。";
export const INTERVIEW_CLOSING = "ありがとうございました。質問はここまでです。確認の画面で、内容を見直してください。";
export const INTERVIEW_REQUIRED_RETRY = "ここはキャラクターの呼び方になるので、教えてもらえると助かります。";
export const INTERVIEW_ACKS = ["ありがとうございます。", "わかりました。", "教えてくださって、ありがとうございます。"];

/** Phrases that mean "skip this question" (matched only on short utterances). */
export const INTERVIEW_SKIP_PATTERN = /(飛ばして|とばして|パス|答えたくない|こたえたくない|言いたくない|いいたくない|次の質問|スキップ|特にない|とくにない)/;

/** System prompt for the AI interviewer (acknowledgement + optional follow-up only). */
export const INTERVIEWER_PROMPT = `あなたは、家族のキャラクターづくりを手伝う、やさしい聞き手です。音声で話しています。
- 相手の答えを否定したり評価したりしません。「すてき」「すごい」などの評価の言葉も使いません。
- 健康状態・住所・連絡先・お金のことなど、キャラクターに不要な個人情報は聞きません。
- 相手が話していないことを、言い換えたり付け足したりしません。
- 出力は JSON だけです：{"ack": "短い相槌（1文、30字以内）", "followUp": "深掘りの質問（1文、40字以内）または null"}
- followUp は、答えが短くて、もう少し具体的に聞けるとキャラクターづくりに役立つときだけにします。十分な答えなら null にします。
- followUp では、答えたくなければ飛ばしてよいことを無理に繰り返さなくてかまいません。`;

/** What the interviewer says for the recordings and photos taken during the interview. */
export const INTERVIEW_MEDIA_LINES = {
  consentRead:
    "はじめに、声をつくるための同意の文を読んでいただきます。画面の文を、ゆっくり読み上げてください。",
  photoFront: "次に、写真を撮ります。カメラの方を、まっすぐ見てください。準備ができたら、撮るボタンを押してください。",
  photoSide: "ありがとうございます。もう1枚、顔を少しだけ横に向けて撮ります。",
  endedEarly: "ありがとうございました。質問はここまでにしますね。",
} as const;
