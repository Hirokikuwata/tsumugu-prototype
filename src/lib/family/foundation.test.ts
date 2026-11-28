/**
 * Phase 1: feature flag isolation, persona schema, mock adapters and file storage.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { getCharacter, listCharacters } from "../characters";
import { prisma } from "../db";
import { getAdapter, setFamilyAdaptersForTest } from "./adapters";
import { buildPersonaFromAnswers, splitItems } from "./adapters/persona-generator";
import { MockVoiceProvider } from "./adapters/voice";
import { deleteFilesOf, readStoredFile, saveFile } from "./files";
import { isFamilyBridgeEnabled } from "./flags";
import { applyPersonaUpdate, personaSchema } from "./persona";

const OWNER = "foundation-owner";
const OTHER = "foundation-other";

beforeAll(async () => {
  await prisma.user.createMany({ data: [{ id: OWNER }, { id: OTHER }] });
  await prisma.character.create({
    data: {
      id: "builtin-x",
      name: "組み込み",
      age: 30,
      role: "r",
      appearance: "",
      intro: "",
      personality: "[]",
      interests: "[]",
      speakingStyle: "",
      relationshipType: "",
      learningGoals: "[]",
      systemPrompt: "",
      knowledgeDomain: "",
      notebookName: "",
      stageLabels: "{}",
      avatarColor: "#000",
    },
  });
  await prisma.character.create({
    data: {
      id: "family-x",
      name: "村のたかし",
      age: 0,
      role: "孫",
      appearance: "",
      intro: "",
      personality: "[]",
      interests: "[]",
      speakingStyle: "",
      relationshipType: "",
      learningGoals: "[]",
      systemPrompt: "",
      knowledgeDomain: "",
      notebookName: "",
      stageLabels: "{}",
      avatarColor: "#000",
      kind: "family",
      ownerUserId: OWNER,
    },
  });
  await prisma.familyMember.create({ data: { userId: OWNER, relation: "孫", status: "active", characterId: "family-x" } });
});

afterEach(() => {
  delete process.env.FAMILY_BRIDGE_ENABLED;
  setFamilyAdaptersForTest({});
});

describe("feature flag", () => {
  it("is off unless explicitly enabled", () => {
    expect(isFamilyBridgeEnabled()).toBe(false);
    process.env.FAMILY_BRIDGE_ENABLED = "true";
    expect(isFamilyBridgeEnabled()).toBe(true);
  });

  it("hides family characters from everyone while disabled", async () => {
    expect((await listCharacters(OWNER)).map((c) => c.id)).not.toContain("family-x");
    expect(await getCharacter("family-x", OWNER)).toBeNull();
    expect(await getCharacter("builtin-x", OWNER)).not.toBeNull();
  });

  it("shows a family character only to its owner when enabled", async () => {
    process.env.FAMILY_BRIDGE_ENABLED = "true";
    expect((await listCharacters(OWNER)).map((c) => c.id)).toContain("family-x");
    expect((await listCharacters(OTHER)).map((c) => c.id)).not.toContain("family-x");
    expect(await getCharacter("family-x", OTHER)).toBeNull();
    expect(await getCharacter("family-x")).toBeNull();
    expect((await getCharacter("family-x", OWNER))?.kind).toBe("family");
  });
});

describe("persona", () => {
  const answers = [
    { questionId: "callsUserAs" as const, question: "", answer: "じいじ" },
    { questionId: "calledAs" as const, question: "", answer: "たかし" },
    { questionId: "speechStyle" as const, question: "", answer: "「まじで」が口癖。相槌が多い" },
    { questionId: "sharedMemories" as const, question: "", answer: "小学生のころ一緒に釣りに行った、夏祭り" },
    { questionId: "learning" as const, question: "", answer: "釣りの仕掛け、将棋" },
    { questionId: "recentNews" as const, question: "", answer: "大学で建築を勉強している" },
    { questionId: "ngTopics" as const, question: "", answer: "就職活動" },
  ];

  it("builds a valid persona whose facts all come from the interview", () => {
    const p = buildPersonaFromAnswers({ relation: "孫", answers });
    expect(personaSchema.safeParse(p).success).toBe(true);
    expect(p.displayName).toBe("村のたかし");
    expect(p.callsUserAs).toBe("じいじ");
    expect(p.speechStyle.catchphrases).toEqual(["まじで"]);
    expect(p.wantsToLearnFromUser).toEqual(["釣りの仕掛け", "将棋"]);
    expect(p.ngTopics).toEqual(["就職活動"]);
    expect([...p.facts, ...p.sharedMemories].every((f) => f.source === "family_interview")).toBe(true);
  });

  it("treats 'なし' as no item", () => {
    expect(splitItems("特になし")).toEqual([]);
  });

  it("applies an approved update with family_update facts", () => {
    const p = buildPersonaFromAnswers({ relation: "孫", answers });
    const next = applyPersonaUpdate(p, { recentNews: { text: "就職先が決まった" }, addFacts: [{ text: "春から設計事務所" }], removeFactIds: ["f1"] });
    expect(next.recentNews?.text).toBe("就職先が決まった");
    expect(next.facts.map((f) => f.text)).toEqual(["春から設計事務所"]);
    expect(next.facts[0]?.source).toBe("family_update");
  });
});

describe("adapters", () => {
  it("falls back to mocks without an API key", () => {
    expect(getAdapter("voice").name).toBe("mock");
    expect(getAdapter("avatar").name).toBe("mock");
    expect(getAdapter("persona").name).toBe("mock");
  });

  it("mock voice records creation and deletion", async () => {
    const mock = new MockVoiceProvider();
    setFamilyAdaptersForTest({ voice: mock });
    const v = await getAdapter("voice").createReplicatedVoice({
      sourceAudio: new Uint8Array([1]),
      sourceMimeType: "audio/wav",
      consentAudio: new Uint8Array([2]),
      consentMimeType: "audio/wav",
      locale: "ja-JP",
      displayName: "村のたかし",
      model: "m",
    });
    const chunks = [];
    for await (const c of getAdapter("voice").synthesizeStream({ voice: v, text: "こんにちは" })) chunks.push(c);
    expect(chunks).toHaveLength(0);
    await getAdapter("voice").deleteVoice(v);
    expect(mock.deleted).toEqual([v.id]);
  });

  it("stores, reads and deletes files", async () => {
    const member = await prisma.familyMember.create({ data: { userId: OWNER, relation: "孫" } });
    const f = await saveFile({ familyMemberId: member.id, kind: "photo", data: new Uint8Array([7, 8, 9]), mimeType: "image/png" });
    expect((await readStoredFile(f.id))?.data).toEqual(new Uint8Array([7, 8, 9]));
    expect(await deleteFilesOf(member.id)).toBe(1);
    expect(await readStoredFile(f.id)).toBeNull();
    expect(await getAdapter("storage").get(f.storageKey)).toBeNull();
  });
});
