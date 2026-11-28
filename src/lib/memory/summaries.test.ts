import { describe, expect, it } from "vitest";
import {
  buildEpisodePrompt,
  buildPortraitPrompt,
  cleanPortrait,
  demoPortrait,
  endedSessions,
  needsPortraitRefresh,
  parseEpisodeSegments,
  portraitState,
  PORTRAIT_MAX_CHARS,
  selectEpisodes,
  splitSessions,
  type EpisodeRecord,
} from "./summaries";

const at = (hhmm: string, day = 1) => new Date(2026, 10, day, Number(hhmm.slice(0, 2)), Number(hhmm.slice(3)));
const msg = (id: string, role: string, time: Date) => ({ id, role, content: id, createdAt: time });

describe("splitSessions", () => {
  it("splits on gaps of 30 minutes or more", () => {
    const sessions = splitSessions([msg("a", "user", at("10:00")), msg("b", "assistant", at("10:10")), msg("c", "user", at("10:35")), msg("d", "user", at("11:30"))]);
    expect(sessions.map((s) => s.map((m) => m.id))).toEqual([["a", "b", "c"], ["d"]]);
  });
});

describe("endedSessions", () => {
  const messages = [
    msg("a", "user", at("10:00")),
    msg("b", "user", at("10:05")),
    msg("c", "user", at("12:00")),
    msg("d", "user", at("12:05")),
  ];

  it("keeps the last session open while it is still recent", () => {
    expect(endedSessions(messages, at("12:10")).map((s) => s[0]?.id)).toEqual(["a"]);
  });

  it("treats the last session as ended after a quiet gap or when the user left", () => {
    expect(endedSessions(messages, at("13:00")).map((s) => s[0]?.id)).toEqual(["a", "c"]);
    expect(endedSessions(messages, at("12:10"), { includeLast: true }).map((s) => s[0]?.id)).toEqual(["a", "c"]);
  });

  it("skips sessions with too few user turns", () => {
    const short = [msg("a", "user", at("10:00")), msg("b", "assistant", at("10:01"))];
    expect(endedSessions(short, at("12:00"))).toEqual([]);
  });
});

describe("portraitState", () => {
  it("reports missing, unsafe and usable portraits", () => {
    expect(portraitState(null, ["a"])).toEqual({ status: "missing" });
    expect(portraitState(["a", "gone"], ["a", "b"])).toEqual({ status: "unsafe" });
    expect(portraitState(["a"], ["a", "b", "c"])).toEqual({ status: "usable", newCount: 2 });
  });

  it("refreshes when missing, unsafe or several memories behind", () => {
    expect(needsPortraitRefresh({ status: "missing" }, 1)).toBe(true);
    expect(needsPortraitRefresh({ status: "missing" }, 0)).toBe(false);
    expect(needsPortraitRefresh({ status: "unsafe" }, 2)).toBe(true);
    expect(needsPortraitRefresh({ status: "usable", newCount: 2 }, 5)).toBe(false);
    expect(needsPortraitRefresh({ status: "usable", newCount: 3 }, 5)).toBe(true);
  });
});

describe("portrait text", () => {
  it("builds a prompt that forbids adding guesses", () => {
    const prompt = buildPortraitPrompt({ characterName: "ユウタ", memories: [{ content: "趣味は家庭菜園", createdAt: at("10:00") }] });
    expect(prompt).toContain("- 趣味は家庭菜園（11月1日に聞いた）");
    expect(prompt).toContain("推測で情報を足さない");
  });

  it("cleans and truncates LLM output", () => {
    expect(cleanPortrait("  ")).toBeNull();
    expect(cleanPortrait("```\n家庭菜園が好きな元教師。\n```")).toBe("家庭菜園が好きな元教師。");
    expect(cleanPortrait("あ".repeat(PORTRAIT_MAX_CHARS + 50))?.length).toBe(PORTRAIT_MAX_CHARS + 1);
  });

  it("falls back to the most important facts", () => {
    expect(demoPortrait([{ content: "趣味は家庭菜園", importance: 0.4 }, { content: "名前は佐藤", importance: 0.9 }])).toBe("名前は佐藤。趣味は家庭菜園。");
    expect(demoPortrait([])).toBeNull();
  });
});

describe("episode segments", () => {
  it("builds a dated prompt", () => {
    const prompt = buildEpisodePrompt({ characterName: "ユウタ", date: at("10:00", 3), transcript: [{ role: "user", content: "肉じゃがの話" }] });
    expect(prompt).toContain("11月3日");
    expect(prompt).toContain("ユーザー: 肉じゃがの話");
  });

  it("parses segments and drops invalid ones", () => {
    const raw = JSON.stringify({ segments: [{ title: "肉じゃがのコツ", summary: "煮崩れしないコツを教わった" }, { title: "", summary: "x" }] });
    expect(parseEpisodeSegments(raw)).toEqual([{ title: "肉じゃがのコツ", summary: "煮崩れしないコツを教わった", keywords: [] }]);
    expect(parseEpisodeSegments("not json")).toBeNull();
    expect(parseEpisodeSegments("{}")).toBeNull();
  });
});

describe("selectEpisodes", () => {
  const ep = (id: string, day: number, content: string): EpisodeRecord => ({ id, title: null, content, keywords: [], coveredTo: at("10:00", day), createdAt: at("10:00", day) });
  const episodes = [ep("old-garden", 1, "家庭菜園のトマトの話"), ep("mid", 2, "野球観戦の話"), ep("latest", 3, "孫の運動会の話")];

  it("always includes the latest and adds related ones, oldest first", () => {
    expect(selectEpisodes(episodes, "家庭菜園のトマトが赤くなった", 3).map((e) => e.id)).toEqual(["old-garden", "latest"]);
  });

  it("returns only the latest when nothing is related", () => {
    expect(selectEpisodes(episodes, "こんにちは", 3).map((e) => e.id)).toEqual(["latest"]);
    expect(selectEpisodes([], "x", 3)).toEqual([]);
  });
});
