import { afterEach, describe, expect, it, vi } from "vitest";
import { listCharacters } from "@/lib/characters";
import { hasReachedDailyLimit } from "@/lib/limits";
import { complete, isLiveMode } from "@/lib/llm";
import { logUsage } from "@/lib/usage";
import { getCurrentUserId } from "@/lib/user";
import { PERSONAS } from "@/lib/personas";
import { POST } from "./route";

vi.mock("@/lib/characters");
vi.mock("@/lib/limits");
vi.mock("@/lib/llm");
vi.mock("@/lib/usage");
vi.mock("@/lib/user");

function send(message: string, history: { role: string; content: string }[] = []) {
  return POST(new Request("http://localhost/api/chat/moderator", {
    method: "POST",
    body: JSON.stringify({ message, history }),
  }));
}

describe("moderator chat", () => {
  afterEach(() => vi.resetAllMocks());

  it("switches by name in demo mode and asks when more than one person is named", async () => {
    vi.mocked(listCharacters).mockResolvedValue(PERSONAS);
    vi.mocked(isLiveMode).mockReturnValue(false);

    expect(await (await send("ゆうたと話したい")).json()).toEqual({ reply: "かしこまりました。ユウタにつなぎますね。", switchTo: "yuta", audio: null });
    expect(await (await send("ユウタか恵子さん")).json()).toEqual({ reply: "たとえば、ユウタ、恵子さんとお話しできます。どなたにしますか？", switchTo: null, audio: null });
    expect(complete).not.toHaveBeenCalled();
  });

  it("follows up on a topic-based suggestion in demo mode", async () => {
    vi.mocked(listCharacters).mockResolvedValue(PERSONAS);
    vi.mocked(isLiveMode).mockReturnValue(false);

    const suggestion = await (await send("野球の話をしたい")).json();
    expect(suggestion).toMatchObject({ reply: expect.stringContaining("誠さんと話してみますか？"), switchTo: null });
    expect(await (await send("はい", [{ role: "assistant", content: suggestion.reply }])).json()).toMatchObject({ switchTo: "makoto" });
  });

  it("limits live selections to characters the current user can access", async () => {
    vi.mocked(getCurrentUserId).mockResolvedValue("current-user");
    vi.mocked(listCharacters).mockResolvedValue(PERSONAS);
    vi.mocked(isLiveMode).mockReturnValue(true);
    vi.mocked(complete).mockResolvedValue({
      content: JSON.stringify({ reply: "誰と話しますか？", switchTo: "other-users-family" }),
      usage: null,
    });

    expect(await (await send("誰と話せますか？")).json()).toEqual({ reply: "誰と話しますか？", switchTo: null, audio: null });
    expect(listCharacters).toHaveBeenCalledWith("current-user");
    expect(logUsage).toHaveBeenCalledWith(expect.objectContaining({ userId: "current-user", success: true }));
  });

  it("confirms a valid live selection before the handoff", async () => {
    vi.mocked(listCharacters).mockResolvedValue(PERSONAS);
    vi.mocked(isLiveMode).mockReturnValue(true);
    vi.mocked(complete).mockResolvedValue({ content: JSON.stringify({ reply: "はい。", switchTo: "yuta" }), usage: null });

    expect(await (await send("ユウタと話したい")).json()).toEqual({ reply: "かしこまりました。ユウタにつなぎますね。", switchTo: "yuta", audio: null });
  });

  it("does not call the provider after reaching the daily limit", async () => {
    vi.mocked(listCharacters).mockResolvedValue(PERSONAS);
    vi.mocked(isLiveMode).mockReturnValue(true);
    vi.mocked(hasReachedDailyLimit).mockResolvedValue(true);

    expect((await send("ユウタに会いたい")).status).toBe(429);
    expect(complete).not.toHaveBeenCalled();
  });
});
