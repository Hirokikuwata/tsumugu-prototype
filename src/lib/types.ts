export const MEMORY_TYPES = [
  "user_fact",
  "user_preference",
  "knowledge_taught",
  "shared_experience",
  "open_thread",
] as const;
export type MemoryType = (typeof MEMORY_TYPES)[number];

export const MEMORY_CATEGORIES = [
  "hobby",
  "background",
  "likes",
  "taught",
  "future_topic",
  "memory",
] as const;
export type MemoryCategory = (typeof MEMORY_CATEGORIES)[number];

export type MemorySource = "user_message" | "ai_inference" | "user_edit" | "demo_heuristic";

export type InvalidReason = "superseded" | "contradicted" | "resolved";

export type RelationshipStage = "new" | "familiar" | "close";

interface CharacterPersona {
  id: string;
  name: string;
  age: number;
  role: string;
  personality: string[];
  interests: string[];
  speakingStyle: string;
  relationshipType: string;
  learningGoals: string[];
  systemPrompt: string;
}

/** Persona plus presentation metadata stored with the character. */
export interface CharacterProfile extends CharacterPersona {
  appearance: string;
  intro: string;
  knowledgeDomain: string;
  notebookName: string;
  stageLabels: Record<RelationshipStage, string>;
  avatarColor: string;
  sortOrder: number;
  /** "family" characters are based on a real family member (family bridge). Defaults to "builtin". */
  kind?: "builtin" | "family";
}

export interface RelationshipState {
  stage: RelationshipStage;
  interactionCount: number;
  firstInteractionAt: string;
  learnedKnowledgeCount: number;
}

export interface MemoryRecord {
  id: string;
  type: MemoryType;
  category: MemoryCategory;
  characterId: string;
  content: string;
  keywords: string[];
  source: MemorySource;
  isConfirmed: boolean;
  importance: number;
  createdAt: Date;
  /** Date the fact or plan refers to, when known. */
  eventAt?: Date | null;
  /** Set when the memory is no longer used in conversation. */
  invalidatedAt?: Date | null;
  invalidReason?: InvalidReason | null;
  evidenceCount?: number;
}

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

/** Server-sent events emitted by POST /api/chat. */
export type ChatStreamEvent =
  | { type: "meta"; mode: "live" | "demo"; userMessageId: string; voice?: boolean; bridgeResolved?: string }
  | { type: "handoff"; characterId: string | null; text: string }
  /** Text added to the reply after "done" (family bridge ask). */
  | { type: "append"; messageId: string; text: string }
  /** The family character asked whether to pass something on to the real person. */
  | { type: "bridge_ask"; id: string; summary: string }
  /** Family characters with a replicated voice: one clip per sentence, in order. data=null → use the default voice. */
  | { type: "audio"; seq: number; text: string; data: string | null; mime: string }
  | { type: "delta"; text: string }
  | { type: "done"; messageId: string; content: string }
  | { type: "learning" }
  | { type: "learned"; items: LearnedItem[] }
  | { type: "error"; message: string };

/** Server-sent events emitted by POST /api/group. One request may contain several speakers. */
export type GroupStreamEvent =
  | { type: "meta"; mode: "live" | "demo"; userMessageId: string | null; speakers: string[] }
  /** voice=true: the line is also sent as audio clips (Gemini voice), ending with audio_end. */
  | { type: "speaker"; characterId: string; voice: boolean }
  | { type: "delta"; characterId: string; text: string }
  | { type: "audio"; characterId: string; seq: number; text: string; data: string | null; mime: string }
  | { type: "audio_end"; characterId: string }
  | { type: "done"; characterId: string; messageId: string; content: string }
  | { type: "learning" }
  | { type: "learned"; items: LearnedItem[] }
  | { type: "error"; message: string };

export interface LearnedItem {
  kind: "memory" | "knowledge" | "next_topic";
  label: string;
}

export const CATEGORY_LABELS: Record<MemoryCategory, string> = {
  hobby: "趣味",
  background: "職業や過去の経験",
  likes: "好きなこと",
  taught: "教えたこと",
  future_topic: "今後話したいこと",
  memory: "一緒の思い出",
};
