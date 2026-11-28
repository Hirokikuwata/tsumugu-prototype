/**
 * Group conversation on a real SQLite database (Demo Mode): turn-taking, per-combination
 * conversations and per-combination memories.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { toMemberKey } from "@/lib/group/members";
import { PERSONAS } from "@/lib/personas";
import { parseSseStream } from "@/lib/sse";
import type { GroupStreamEvent } from "@/lib/types";
import { getCurrentUserId } from "@/lib/user";
import { GET, POST } from "./route";

vi.mock("@/lib/user");

const USER = "group-user";
/** Characters this file created; removed afterwards so other test files can seed their own. */
const created: string[] = [];

function post(memberIds: string[], message: string | null) {
  return POST(new Request("http://localhost/api/group", { method: "POST", body: JSON.stringify({ memberIds, message }) }));
}

async function events(response: Response): Promise<GroupStreamEvent[]> {
  expect(response.status).toBe(200);
  const out: GroupStreamEvent[] = [];
  for await (const e of parseSseStream(response.body!)) out.push(e as GroupStreamEvent);
  return out;
}

const spoken = (es: GroupStreamEvent[]) => es.flatMap((e) => (e.type === "done" ? [e.characterId] : []));

beforeAll(async () => {
  vi.mocked(getCurrentUserId).mockResolvedValue(USER);
  await prisma.user.upsert({ where: { id: USER }, update: {}, create: { id: USER } });
  for (const p of PERSONAS) {
    const data = {
      name: p.name,
      age: p.age,
      role: p.role,
      appearance: p.appearance,
      intro: p.intro,
      personality: JSON.stringify(p.personality),
      interests: JSON.stringify(p.interests),
      speakingStyle: p.speakingStyle,
      relationshipType: p.relationshipType,
      learningGoals: JSON.stringify(p.learningGoals),
      systemPrompt: p.systemPrompt,
      knowledgeDomain: p.knowledgeDomain,
      notebookName: p.notebookName,
      stageLabels: JSON.stringify(p.stageLabels),
      avatarColor: p.avatarColor,
      sortOrder: p.sortOrder,
    };
    if (await prisma.character.findUnique({ where: { id: p.id } })) continue;
    await prisma.character.create({ data: { id: p.id, ...data } });
    created.push(p.id);
  }
});

afterAll(async () => {
  await prisma.user.delete({ where: { id: USER } });
  await prisma.character.deleteMany({ where: { id: { in: created } } });
});

describe("POST /api/group", () => {
  const trio = ["yuta", "makoto", "keiko"];

  it("rejects too few or unknown members", async () => {
    expect((await post(["yuta"], "こんにちは")).status).toBe(400);
    expect((await post(["yuta", "nobody"], "こんにちは")).status).toBe(400);
  });

  it("answers the addressed member first and saves every line", async () => {
    const es = await events(await post(trio, "誠さん、野球は好きですか？"));
    const speakers = spoken(es);
    expect(speakers[0]).toBe("makoto");
    expect(speakers).toHaveLength(2);
    const conversation = await prisma.groupConversation.findUniqueOrThrow({
      where: { userId_memberKey: { userId: USER, memberKey: toMemberKey(trio) } },
      include: { messages: true },
    });
    expect(conversation.messages.filter((m) => m.role === "assistant")).toHaveLength(2);
  });

  it("lets the member who has not spoken yet continue while the user listens", async () => {
    const es = await events(await post(trio, null));
    // makoto (addressed) and keiko answered first; yuta has not spoken yet.
    expect(spoken(es)).toEqual(["yuta"]);
  });

  it("keeps memories per member combination", async () => {
    // Long message → extraction runs right away.
    const es = await events(await post(trio, "わたしの趣味は家庭菜園で、毎朝トマトやきゅうりの世話をしているんですよ。今年はたくさん実がなってうれしかったです。"));
    expect(es.some((e) => e.type === "learned" && e.items.length > 0)).toBe(true);

    const trioMemories = await prisma.groupMemory.findMany({ where: { userId: USER, memberKey: toMemberKey(trio) } });
    expect(trioMemories.some((m) => m.content.includes("家庭菜園"))).toBe(true);
    const pairMemories = await prisma.groupMemory.findMany({ where: { userId: USER, memberKey: toMemberKey(["yuta", "makoto"]) } });
    expect(pairMemories).toHaveLength(0);
    // One-on-one memories are untouched.
    expect(await prisma.memory.count({ where: { userId: USER } })).toBe(0);
  });

  it("returns only this combination's conversation", async () => {
    const res = await GET(new Request(`http://localhost/api/group?ids=${["yuta", "makoto"].join(",")}`));
    expect(((await res.json()) as { messages: unknown[] }).messages).toEqual([]);
    const trioRes = await GET(new Request(`http://localhost/api/group?ids=${trio.join(",")}`));
    expect(((await trioRes.json()) as { messages: unknown[] }).messages.length).toBeGreaterThan(0);
  });
});
