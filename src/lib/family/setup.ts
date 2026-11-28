/**
 * Family setup flow (S1–S6). Every step is enforced on the server: nothing can be
 * uploaded before consent, and the character stays invisible until "publish".
 */
import "server-only";
import type { FamilyMember } from "@prisma/client";
import { CONSENT_VERSION } from "@/config/family/consent";
import { INTERVIEW_QUESTIONS, type InterviewField } from "@/config/family/interview";
import { PREBUILT_VOICE_NAMES } from "@/config/family/prebuilt-voices";
import { prisma } from "../db";
import { getAdapter } from "./adapters";
import type { InterviewAnswer } from "./adapters/persona-generator";
import { VoiceLimitError } from "./adapters/voice";
import { audit } from "./audit";
import { deleteFilesOf, latestFile, readStoredFile, saveFile } from "./files";
import { displayNameFor, parsePersona, personaSchema, type Persona } from "./persona";
import { buildFamilySystemPrompt } from "./prompt";
import { candidatesFrom, loadCatalog, type VoiceCandidate } from "./voice-catalog";
import type { VoiceFeatures } from "./voice-features";
import { cacheBackchannels } from "./voice-service";
import { avatarParamsSchema, parseJson, voiceRefSchema, type AvatarParams, type ConsentScopes, type SetupStep, type StoredFileKind, type VoiceRef } from "./types";

export class SetupError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
    this.name = "SetupError";
  }
}

const env = (name: string): string | undefined => process.env[name]?.trim() || undefined;

export function defaultTtsModel(): string {
  return env("GEMINI_TTS_MODEL") ?? "gemini-3.8-flash-lite-tts";
}

/**
 * "match" (default): the character speaks with the Gemini prebuilt voice closest to the
 * family member's; no recording leaves the device (only a few numbers do).
 * "replicate": Gemini voice replication from the recordings (consent statement needed).
 */
export function voiceMode(): "match" | "replicate" {
  return env("FAMILY_VOICE_MODE") === "replicate" ? "replicate" : "match";
}

function voiceStoreMode(): "stored" | "stateless" {
  return env("VOICE_STORE_MODE") === "stateless" ? "stateless" : "stored";
}

export async function getMember(userId: string, id: string): Promise<FamilyMember> {
  const member = await prisma.familyMember.findFirst({ where: { id, userId, status: { not: "deleted" } } });
  if (!member) throw new SetupError("見つかりません", 404);
  return member;
}

export async function activeConsent(familyMemberId: string) {
  return prisma.consent.findFirst({ where: { familyMemberId, withdrawnAt: null }, orderBy: { agreedAt: "desc" } });
}

export async function createFamilyMember(userId: string, relation: string): Promise<FamilyMember> {
  return prisma.familyMember.create({ data: { userId, relation: relation.trim().slice(0, 20) } });
}

/**
 * Setup order. The interview comes right after consent because it can also take the
 * consent recording, the voice sample and the photos; the separate steps after it
 * only appear for what is still missing.
 */
const SETUP_ORDER: SetupStep[] = ["consent", "interview", "consent_audio", "voice", "photo", "review", "done"];

/** Which steps already have what they need (files uploaded, interview answered). */
type DoneSteps = Partial<Record<SetupStep, boolean>>;

/** The step after `step`, skipping steps whose consent was not given or that are already done. */
export function nextStep(step: SetupStep, scopes: ConsentScopes, done: DoneSteps = {}): SetupStep {
  for (let i = SETUP_ORDER.indexOf(step) + 1; i < SETUP_ORDER.length; i++) {
    const s = SETUP_ORDER[i]!;
    if ((s === "consent_audio" || s === "voice") && !scopes.voice) continue;
    if (s === "photo" && !scopes.appearance) continue;
    if (done[s]) continue;
    // Members who started with the old order (recordings first) still need the interview.
    if (s === "review" && done.interview === false) return "interview";
    return s;
  }
  return "done";
}

const REQUIRED_FIELDS = INTERVIEW_QUESTIONS.filter((q) => q.required).map((q) => q.id);

async function doneSteps(member: FamilyMember, consentAudioId: string | null): Promise<DoneSteps> {
  const files = await prisma.storedFile.groupBy({ by: ["kind"], where: { familyMemberId: member.id }, _count: true });
  const count = (kind: StoredFileKind): number => files.find((f) => f.kind === kind)?._count ?? 0;
  const answered = new Set(interviewOf(member).filter((a) => a.answer.trim()).map((a) => a.questionId));
  const match = voiceMode() === "match";
  return {
    consent_audio: match || !!consentAudioId,
    voice: match ? !!member.voice : count("source_audio") > 0,
    photo: count("photo") >= 2,
    interview: REQUIRED_FIELDS.every((f) => answered.has(f)),
  };
}

/** S1: explanation and consent. Adults only; persona consent is needed to make a character at all. */
export async function recordConsent(member: FamilyMember, input: { isAdult: boolean; scopes: ConsentScopes }): Promise<FamilyMember> {
  if (!input.isAdult) throw new SetupError("18歳以上の方だけがセットアップできます。");
  if (!input.scopes.persona) throw new SetupError("キャラクターをつくるには「人となり」への同意が必要です。");
  await prisma.consent.updateMany({ where: { familyMemberId: member.id, withdrawnAt: null }, data: { withdrawnAt: new Date() } });
  await prisma.consent.create({ data: { familyMemberId: member.id, ...input.scopes, version: CONSENT_VERSION } });
  return prisma.familyMember.update({
    where: { id: member.id },
    data: { isAdultConfirmed: true, setupStep: nextStep("consent", input.scopes) },
  });
}

export async function requireConsent(member: FamilyMember) {
  const consent = await activeConsent(member.id);
  if (!member.isAdultConfirmed || !consent) throw new SetupError("先に説明を読んで同意してください。", 409);
  return consent;
}

const STEP_FOR_KIND: Partial<Record<StoredFileKind, SetupStep>> = { consent_audio: "consent_audio", source_audio: "voice", photo: "photo" };

/** S2–S4: consent recording, voice sample, photos. */
export async function uploadSetupFile(
  member: FamilyMember,
  kind: "consent_audio" | "source_audio" | "photo",
  data: Uint8Array,
  mimeType: string,
): Promise<FamilyMember> {
  const consent = await requireConsent(member);
  if ((kind === "consent_audio" || kind === "source_audio") && !consent.voice) throw new SetupError("声への同意がありません。", 403);
  if (kind === "photo" && !consent.appearance) throw new SetupError("見た目への同意がありません。", 403);
  if (kind !== "photo" && voiceMode() === "match") throw new SetupError("この設定では録音を送りません。", 400);
  if (kind === "source_audio" && !consent.consentAudioId) throw new SetupError("先に同意文を録音してください。", 409);

  if (kind !== "photo") await deleteFilesOf(member.id, [kind]); // keep only the latest take
  else {
    const photos = await prisma.storedFile.count({ where: { familyMemberId: member.id, kind: "photo" } });
    if (photos >= 2) throw new SetupError("写真は2枚までです。撮り直す場合は先に消してください。");
  }
  const file = await saveFile({ familyMemberId: member.id, kind, data, mimeType });
  if (kind === "consent_audio") await prisma.consent.update({ where: { id: consent.id }, data: { consentAudioId: file.id } });

  // During the interview, uploads do not move the step; finishing the interview does.
  const step = STEP_FOR_KIND[kind]!;
  if (member.setupStep !== step) return member;
  const done = await doneSteps(member, kind === "consent_audio" ? file.id : consent.consentAudioId);
  if (!done[step]) return member;
  const scopes = { voice: consent.voice, appearance: consent.appearance, persona: consent.persona };
  return prisma.familyMember.update({ where: { id: member.id }, data: { setupStep: nextStep(step, scopes, done) } });
}

export async function clearPhotos(member: FamilyMember): Promise<void> {
  await deleteFilesOf(member.id, ["photo"]);
}

const SKIPPABLE = new Set<SetupStep>(["photo", "voice", "consent_audio"]);

/**
 * Skip an optional step: photos (the default look is used) or the voice (the device
 * voice is used). Skipping the consent recording also skips the voice, which needs it.
 * Recordings already taken for a skipped voice are deleted.
 */
export async function skipStep(member: FamilyMember, step: SetupStep): Promise<FamilyMember> {
  const consent = await requireConsent(member);
  if (!SKIPPABLE.has(step) || member.setupStep !== step) throw new SetupError("この手順は飛ばせません。");
  if (step !== "photo") {
    await deleteFilesOf(member.id, ["consent_audio", "source_audio"]);
    if (consent.consentAudioId) await prisma.consent.update({ where: { id: consent.id }, data: { consentAudioId: null } });
  }
  const from: SetupStep = step === "consent_audio" ? "voice" : step;
  const scopes = { voice: consent.voice, appearance: consent.appearance, persona: consent.persona };
  return prisma.familyMember.update({
    where: { id: member.id },
    data: { setupStep: nextStep(from, scopes, await doneSteps(member, null)) },
  });
}

const VALID_FIELDS = new Set<string>(INTERVIEW_QUESTIONS.map((q) => q.id));

/** S5: interview answers. Skipped questions are simply absent. Can be ended early. */
export async function saveInterview(member: FamilyMember, answers: { questionId: string; answer: string }[], finished: boolean): Promise<FamilyMember> {
  const consent = await requireConsent(member);
  const cleaned: InterviewAnswer[] = answers
    .filter((a) => VALID_FIELDS.has(a.questionId) && a.answer.trim())
    .map((a) => ({
      questionId: a.questionId as InterviewField,
      question: INTERVIEW_QUESTIONS.find((q) => q.id === a.questionId)!.question,
      answer: a.answer.trim().slice(0, 1000),
    }));
  if (finished && !cleaned.some((a) => a.questionId === "calledAs")) {
    throw new SetupError("「ご本人から何と呼ばれているか」だけは教えてください。キャラクターの名前になります。");
  }
  const interview = JSON.stringify(cleaned);
  let setupStep: SetupStep | undefined;
  if (finished && member.setupStep === "interview") {
    const scopes = { voice: consent.voice, appearance: consent.appearance, persona: consent.persona };
    setupStep = nextStep("interview", scopes, await doneSteps({ ...member, interview }, consent.consentAudioId));
  }
  return prisma.familyMember.update({ where: { id: member.id }, data: { interview, ...(setupStep ? { setupStep } : {}) } });
}

/** Match mode: the prebuilt voices closest to the measured recording. */
export async function matchVoice(member: FamilyMember, features: VoiceFeatures): Promise<VoiceCandidate[]> {
  const consent = await requireConsent(member);
  if (!consent.voice) throw new SetupError("声への同意がありません。", 403);
  if (voiceMode() !== "match") throw new SetupError("この設定では使えません。", 400);
  const catalog = await loadCatalog();
  if (!catalog || catalog.voices.length === 0) throw new SetupError("声の見本がまだ用意されていません。管理者に `npm run voices:catalog` の実行を頼んでください。", 503);
  return candidatesFrom(catalog, features);
}

/** Match mode: keep the chosen prebuilt voice for this character from now on. */
export async function chooseVoice(member: FamilyMember, name: string): Promise<FamilyMember> {
  const consent = await requireConsent(member);
  if (!consent.voice) throw new SetupError("声への同意がありません。", 403);
  if (voiceMode() !== "match") throw new SetupError("この設定では使えません。", 400);
  if (!(PREBUILT_VOICE_NAMES as string[]).includes(name)) throw new SetupError("その声は選べません。");
  const now = new Date();
  const voice: VoiceRef = {
    provider: "gemini",
    kind: "prebuilt",
    id: name,
    model: member.ttsModel ?? defaultTtsModel(),
    createdAt: now.toISOString(),
    // Prebuilt voices do not expire; far future keeps the renewal notice away.
    expiresAt: new Date(now.getTime() + 100 * 365 * 86_400_000).toISOString(),
  };
  const updated = await prisma.familyMember.update({ where: { id: member.id }, data: { voice: JSON.stringify(voice) } });
  await audit({ action: "voice_chosen", actor: "family", familyMemberId: member.id, scopes: "voice" });
  if (updated.setupStep !== "voice") return updated;
  const scopes = { voice: consent.voice, appearance: consent.appearance, persona: consent.persona };
  return prisma.familyMember.update({ where: { id: member.id }, data: { setupStep: nextStep("voice", scopes, await doneSteps(updated, consent.consentAudioId)) } });
}

export function interviewOf(member: FamilyMember): InterviewAnswer[] {
  try {
    const parsed = JSON.parse(member.interview) as unknown;
    return Array.isArray(parsed) ? (parsed as InterviewAnswer[]) : [];
  } catch {
    return [];
  }
}

interface GenerateResult {
  member: FamilyMember;
  voice: "created" | "skipped" | "limit_reached" | "failed";
  avatar: "estimated" | "skipped" | "failed";
}

/** Create the voice. Recordings are deleted right after success (stored mode). */
export async function createVoiceFor(member: FamilyMember): Promise<{ voice: VoiceRef | null; status: GenerateResult["voice"] }> {
  const consent = await activeConsent(member.id);
  if (!consent?.voice) return { voice: null, status: "skipped" };
  const [source, consentFile] = await Promise.all([latestFile(member.id, "source_audio"), latestFile(member.id, "consent_audio")]);
  if (!source || !consentFile) return { voice: parseJson(member.voice, voiceRefSchema), status: member.voice ? "created" : "skipped" };
  const [src, con] = await Promise.all([readStoredFile(source.id), readStoredFile(consentFile.id)]);
  if (!src || !con) return { voice: null, status: "failed" };
  try {
    const voice = await getAdapter("voice").createReplicatedVoice({
      sourceAudio: src.data,
      sourceMimeType: source.mimeType,
      consentAudio: con.data,
      consentMimeType: consentFile.mimeType,
      locale: "ja-JP",
      displayName: displayNameFor(member.calledAs || member.relation || "家族"),
      model: member.ttsModel ?? defaultTtsModel(),
    });
    if (voiceStoreMode() === "stored") {
      await deleteFilesOf(member.id, ["source_audio", "consent_audio"]);
      await prisma.consent.update({ where: { id: consent.id }, data: { consentAudioId: null } });
      await audit({ action: "source_audio_deleted", actor: "system", familyMemberId: member.id, scopes: "voice" });
    }
    return { voice, status: "created" };
  } catch (e) {
    if (e instanceof VoiceLimitError) {
      // Fall back to the default voice and alert the operator.
      console.error("[family] voice limit reached: falling back to the default voice", e.message);
      return { voice: null, status: "limit_reached" };
    }
    console.error("[family] voice creation failed", e);
    return { voice: null, status: "failed" };
  }
}

function photoRetentionHours(): number {
  const n = Number(env("PHOTO_RETENTION_HOURS") ?? "0");
  return Number.isFinite(n) && n > 0 ? n : 0;
}

async function estimateAvatarFor(member: FamilyMember): Promise<{ avatar: AvatarParams | null; status: GenerateResult["avatar"] }> {
  const consent = await activeConsent(member.id);
  if (!consent?.appearance) return { avatar: null, status: "skipped" };
  const files = await prisma.storedFile.findMany({ where: { familyMemberId: member.id, kind: "photo" } });
  if (files.length === 0) return { avatar: parseJson(member.avatar, avatarParamsSchema), status: "skipped" };
  const photos = [];
  for (const f of files) {
    const r = await readStoredFile(f.id);
    if (r) photos.push({ data: r.data, mimeType: f.mimeType });
  }
  try {
    const avatar = await getAdapter("avatar").estimateParams(photos);
    if (photoRetentionHours() === 0) {
      await deleteFilesOf(member.id, ["photo"]);
      await audit({ action: "photo_deleted", actor: "system", familyMemberId: member.id, scopes: "appearance" });
    }
    return { avatar, status: "estimated" };
  } catch (e) {
    console.error("[family] avatar estimation failed", e);
    return { avatar: null, status: "failed" };
  }
}

/** Generate persona, voice and avatar from the setup material (start of S6). */
export async function generateDraft(member: FamilyMember): Promise<GenerateResult> {
  await requireConsent(member);
  if (member.setupStep !== "review" && member.setupStep !== "done") throw new SetupError("インタビューを先に終えてください。", 409);
  const answers = interviewOf(member);
  const persona = await getAdapter("persona").generate({ relation: member.relation, answers });
  const voice = await createVoiceFor(member);
  const avatar = await estimateAvatarFor(member);
  const updated = await prisma.familyMember.update({
    where: { id: member.id },
    data: {
      persona: JSON.stringify(persona),
      calledAs: persona.calledAs,
      status: member.status === "active" ? "active" : "pending_review",
      ...(voice.voice ? { voice: JSON.stringify(voice.voice) } : {}),
      ...(avatar.avatar ? { avatar: JSON.stringify(avatar.avatar) } : {}),
    },
  });
  return { member: updated, voice: voice.status, avatar: avatar.status };
}

/** S6 edits by the family member before publishing (or later from the family page). */
export async function updateDraft(member: FamilyMember, input: { persona?: unknown; avatar?: unknown; ttsModel?: string | null }): Promise<FamilyMember> {
  await requireConsent(member);
  const data: Record<string, string | null> = {};
  if (input.persona !== undefined) {
    const parsed = personaSchema.safeParse(input.persona);
    if (!parsed.success) throw new SetupError("キャラクター設定の内容が正しくありません。");
    const persona: Persona = { ...parsed.data, displayName: displayNameFor(parsed.data.calledAs) };
    data.persona = JSON.stringify(persona);
    data.calledAs = persona.calledAs;
  }
  if (input.avatar !== undefined) {
    const parsed = avatarParamsSchema.safeParse(input.avatar);
    if (!parsed.success) throw new SetupError("見た目の設定が正しくありません。");
    data.avatar = JSON.stringify(parsed.data);
  }
  if (input.ttsModel !== undefined) data.ttsModel = input.ttsModel;
  const updated = await prisma.familyMember.update({ where: { id: member.id }, data });
  if (updated.characterId) await syncCharacter(updated);
  return updated;
}

const FAMILY_COLORS = ["#B5651D", "#3B7A8C", "#7A4E8C", "#4F7A3B", "#8C3B4F"];

function characterData(member: FamilyMember, persona: Persona) {
  const statedLearning = persona.wantsToLearnFromUser;
  return {
    name: persona.displayName,
    age: 0,
    role: `${persona.relation}をもとにしたAI`,
    appearance: `村の絵柄で描いた${persona.calledAs}。本物ではなく、AIのキャラクターです。`,
    intro: `本物の${persona.calledAs}と話した内容をもとにしたAIの${persona.calledAs}です。話したことは、あなたが許可したときだけ本物の${persona.calledAs}に届きます。`,
    personality: JSON.stringify(persona.speechStyle.notes ? [persona.speechStyle.notes] : []),
    interests: JSON.stringify(statedLearning),
    speakingStyle: `${persona.speechStyle.politeness === "casual" ? "くだけた話し言葉" : "丁寧な話し言葉"}。ユーザーを「${persona.callsUserAs}」と呼ぶ。${persona.speechStyle.notes}`,
    relationshipType: `${persona.callsUserAs}と${persona.relation}`,
    learningGoals: JSON.stringify(statedLearning.length ? statedLearning.map((l) => `${persona.callsUserAs}に${l}を教わる`) : [`${persona.callsUserAs}の得意なことを教わる`]),
    systemPrompt: buildFamilySystemPrompt(persona),
    knowledgeDomain: statedLearning.join("、") || "教わったこと",
    notebookName: `${persona.calledAs}ノート`,
    stageLabels: JSON.stringify({ new: "村に来たばかり", familiar: `${persona.callsUserAs}に教わっている`, close: `${persona.callsUserAs}を頼りにしている` }),
    avatarColor: FAMILY_COLORS[member.id.charCodeAt(member.id.length - 1) % FAMILY_COLORS.length]!,
  };
}

/** Rewrite the character row from the current persona (after edits or approved updates). */
export async function syncCharacter(member: FamilyMember): Promise<void> {
  const persona = parsePersona(member.persona);
  if (!persona || !member.characterId) return;
  await prisma.character.update({ where: { id: member.characterId }, data: characterData(member, persona) });
}

/** S6 "公開": only now does the character appear in the user's village. */
export async function publish(member: FamilyMember): Promise<FamilyMember> {
  await requireConsent(member);
  const persona = parsePersona(member.persona);
  if (!persona) throw new SetupError("先にキャラクター設定をつくってください。", 409);
  const id = member.characterId ?? `family-${member.id}`;
  const count = await prisma.character.count({ where: { kind: "family", ownerUserId: member.userId } });
  const data = characterData(member, persona);
  await prisma.character.upsert({
    where: { id },
    update: data,
    create: { id, ...data, kind: "family", ownerUserId: member.userId, sortOrder: 100 + count },
  });
  const updated = await prisma.familyMember.update({
    where: { id: member.id },
    data: { characterId: id, status: "active", setupStep: "done", publishedAt: member.publishedAt ?? new Date() },
  });
  await cacheBackchannels(updated);
  return updated;
}

export async function memberForCharacter(userId: string, characterId: string): Promise<FamilyMember | null> {
  return prisma.familyMember.findFirst({ where: { userId, characterId, status: "active" } });
}
