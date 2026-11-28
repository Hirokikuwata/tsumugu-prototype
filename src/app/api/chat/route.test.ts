import { beforeEach, describe, expect, it, vi } from "vitest";
import { getCharacter, listCharacters } from "@/lib/characters";
import { hasReachedDailyLimit } from "@/lib/limits";
import { PERSONAS } from "@/lib/personas";
import { parseSseStream } from "@/lib/sse";
import { getCurrentUserId } from "@/lib/user";
import { POST } from "./route";

vi.mock("@/lib/characters");
vi.mock("@/lib/limits");
vi.mock("@/lib/user");

function send(message: string) {
  return POST(new Request("http://localhost/api/chat", {
    method: "POST",
    body: JSON.stringify({ characterId: "yuta", message }),
  }));
}

async function readEvents(response: Response): Promise<unknown[]> {
  expect(response.status).toBe(200);
  const events = [];
  for await (const event of parseSseStream(response.body!)) events.push(event);
  return events;
}

describe("switching from a character chat", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getCurrentUserId).mockResolvedValue("current-user");
    vi.mocked(getCharacter).mockResolvedValue(PERSONAS[0]!);
    vi.mocked(listCharacters).mockResolvedValue(PERSONAS);
    vi.mocked(hasReachedDailyLimit).mockResolvedValue(true);
  });

  it.each(["次は誠さんと話したいです。", "まことに代わって", "じゃあ誠さんを呼んでもらえますか？"])(
    "switches to the named character for %s",
    async (message) => {
      expect(await readEvents(await send(message))).toEqual([
        { type: "handoff", characterId: "makoto", text: "わかりました。誠さんにつなぎますね。" },
      ]);
      expect(listCharacters).toHaveBeenCalledWith("current-user");
      expect(hasReachedDailyLimit).not.toHaveBeenCalled();
    },
  );

  it("returns to reception when the user asks for another person without naming one", async () => {
    expect(await readEvents(await send("別の人と話したい"))).toEqual([
      { type: "handoff", characterId: null, text: "わかりました。受付にお戻りくださいね。" },
    ]);
  });

  it.each(["誠さんの話がしたい", "誠さんと話したいわけではない", "ユウタと話したい", "リストにいない人と話したい"])(
    "uses normal chat processing for %s",
    async (message) => {
      expect((await send(message)).status).toBe(429);
      expect(hasReachedDailyLimit).toHaveBeenCalledWith("current-user");
    },
  );
});
