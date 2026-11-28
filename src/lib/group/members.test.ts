import { describe, expect, it } from "vitest";
import { stageLayout } from "./layout";
import { MAX_GROUP_MEMBERS, normalizeMemberIds, parseMemberParam, toMemberKey } from "./members";

describe("group members", () => {
  it("maps the same combination to the same key regardless of order", () => {
    expect(toMemberKey(["yuta", "keiko"])).toBe(toMemberKey(["keiko", "yuta", "keiko"]));
    expect(toMemberKey(["yuta", "keiko"])).not.toBe(toMemberKey(["yuta", "keiko", "makoto"]));
  });

  it("accepts 2 to 4 unique members", () => {
    expect(normalizeMemberIds(["yuta"])).toBeNull();
    expect(normalizeMemberIds(["yuta", "yuta"])).toBeNull();
    expect(normalizeMemberIds(["yuta", "keiko"])).toEqual(["keiko", "yuta"]);
    expect(normalizeMemberIds(["a", "b", "c", "d"])).toHaveLength(MAX_GROUP_MEMBERS);
    expect(normalizeMemberIds(["a", "b", "c", "d", "e"])).toBeNull();
    expect(normalizeMemberIds(["yuta", "../x"])).toBeNull();
  });

  it("parses the ids query parameter", () => {
    expect(parseMemberParam("yuta, keiko,,")).toEqual(["yuta", "keiko"]);
    expect(parseMemberParam(null)).toEqual([]);
  });

  it("shrinks figures as more members join", () => {
    expect(stageLayout(2).columns).toBe("grid-cols-2");
    expect(stageLayout(4).columns).toBe("grid-cols-4");
    expect(stageLayout(9)).toEqual(stageLayout(4));
  });
});
