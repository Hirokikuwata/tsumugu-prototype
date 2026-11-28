"use client";

import { NativeSelect } from "@/components/ui/select";
import { AVATAR_OPTIONS, HEADWEAR_TOPS, type AvatarParams } from "@/lib/family/types";
import { FamilyFigure } from "./family-figure";

type Field = keyof typeof AVATAR_OPTIONS;

const CLOTH = {
  navy: "紺",
  blue: "青",
  lightBlue: "水色",
  green: "緑",
  red: "赤",
  pink: "ピンク",
  yellow: "黄",
  gray: "グレー",
  white: "白",
  black: "黒",
  brown: "茶",
  purple: "紫",
  orange: "柿色",
  mustard: "からし色",
};

const LABELS: { [F in Field]: Record<(typeof AVATAR_OPTIONS)[F][number], string> } = {
  top: {
    shortFlat: "短め（ふつう）",
    shortRound: "短め（丸み）",
    shortWaved: "短め（ゆるいくせ毛）",
    shortCurly: "短め（くせ毛）",
    theCaesar: "ごく短い",
    theCaesarAndSidePart: "ごく短い（分け目）",
    sides: "横だけ（頭頂が薄い）",
    bald: "なし",
    frizzle: "立ち上げ",
    shaggy: "ふんわり",
    bob: "ボブ",
    bun: "おだんご",
    curly: "パーマ",
    curvy: "ウェーブ（長め）",
    straight01: "ストレート（長め）",
    straight02: "ストレート（長め・前髪なし）",
    straightAndStrand: "ストレート（後れ毛）",
    longButNotTooLong: "肩くらい",
    bigHair: "ボリュームのある長髪",
    fro: "アフロ",
    miaWallace: "前髪ぱっつん",
    hat: "帽子（つば広）",
    winterHat1: "帽子（耳あて）",
    winterHat02: "ニット帽（ぼんぼり）",
    winterHat03: "ニット帽",
    hijab: "ヒジャブ",
    turban: "ターバン",
  },
  hairColor: { black: "黒", darkBrown: "こげ茶", brown: "茶", auburn: "赤茶", blonde: "金", gray: "グレー", silver: "白髪まじり", white: "白" },
  skinColor: { pale: "明るめ", light: "ふつう", tanned: "日焼け", brown: "褐色", darkBrown: "濃いめ", dark: "とても濃い" },
  eyes: { default: "ふつう", happy: "にっこり", squint: "細め", side: "横目", surprised: "まんまる", wink: "ウインク" },
  eyebrows: {
    defaultNatural: "ふつう",
    flatNatural: "まっすぐ",
    raisedExcitedNatural: "上がり気味",
    sadConcernedNatural: "八の字",
    upDownNatural: "片方上げ",
    frownNatural: "下がり気味",
  },
  mouth: { smile: "にこにこ", default: "ほほえみ", twinkle: "にっこり", serious: "まじめ", concerned: "心配そう" },
  glasses: { none: "なし", prescription01: "細いふち", prescription02: "ふつう", round: "丸め", kurt: "サングラス（大きめ）", wayfarers: "サングラス" },
  facialHair: { none: "なし", beardLight: "うすいひげ", beardMedium: "あごひげ", beardMajestic: "たっぷりのひげ", moustacheFancy: "口ひげ（カール）", moustacheMagnum: "口ひげ（太い）" },
  clothing: {
    shirtCrewNeck: "丸首シャツ",
    shirtScoopNeck: "広い襟ぐり",
    shirtVNeck: "Vネック",
    collarAndSweater: "えり付きセーター",
    blazerAndShirt: "ジャケット",
    blazerAndSweater: "ジャケットとセーター",
    hoodie: "パーカー",
    overall: "オーバーオール",
  },
  clothesColor: CLOTH,
  hatColor: CLOTH,
  headwear: { none: "なし", chefHat: "コック帽", beret: "ベレー帽", cap: "野球帽" },
  accessory: { none: "なし", apron: "エプロン", neckerchief: "スカーフ" },
  accessoryColor: CLOTH,
};

const GROUPS: { title: string; fields: { key: Field; label: string }[] }[] = [
  {
    title: "顔",
    fields: [
      { key: "skinColor", label: "肌の色" },
      { key: "eyes", label: "目" },
      { key: "eyebrows", label: "まゆ" },
      { key: "mouth", label: "口" },
      { key: "glasses", label: "眼鏡" },
      { key: "facialHair", label: "ひげ" },
    ],
  },
  {
    title: "髪と帽子",
    fields: [
      { key: "top", label: "髪型・帽子" },
      { key: "hairColor", label: "髪の色" },
      { key: "headwear", label: "髪の上にかぶるもの" },
      { key: "hatColor", label: "帽子の色" },
    ],
  },
  {
    title: "服",
    fields: [
      { key: "clothing", label: "服" },
      { key: "clothesColor", label: "服の色" },
      { key: "accessory", label: "エプロン・スカーフ" },
      { key: "accessoryColor", label: "エプロン・スカーフの色" },
    ],
  },
];

/** Colour pickers only show when there is something to colour (the chef's hat is always white). */
function isRelevant(key: Field, value: AvatarParams): boolean {
  if (key === "hatColor") return HEADWEAR_TOPS.includes(value.top) || value.headwear === "beret" || value.headwear === "cap";
  if (key === "accessoryColor") return value.accessory !== "none";
  return true;
}

export function AvatarEditor({ value, onChange }: { value: AvatarParams; onChange: (v: AvatarParams) => void }) {
  return (
    <fieldset className="flex flex-col gap-3 rounded-xl border-2 border-border p-4">
      <legend className="px-1 font-bold">見た目</legend>
      <div className="mx-auto w-40">
        <FamilyFigure params={value} state="idle" />
      </div>
      {GROUPS.map((g) => (
        <div key={g.title} className="flex flex-col gap-2">
          <p className="text-sm font-bold text-muted-foreground">{g.title}</p>
          <div className="grid grid-cols-2 gap-3">
            {g.fields
              .filter((f) => isRelevant(f.key, value))
              .map((f) => (
                <label key={f.key} className="flex flex-col gap-1 text-sm font-semibold">
                  {f.label}
                  <NativeSelect value={value[f.key]} onChange={(e) => onChange({ ...value, [f.key]: e.target.value })}>
                    {AVATAR_OPTIONS[f.key].map((o) => (
                      <option key={o} value={o}>
                        {(LABELS[f.key] as Record<string, string>)[o] ?? o}
                      </option>
                    ))}
                  </NativeSelect>
                </label>
              ))}
          </div>
        </div>
      ))}
      <p className="text-xs text-muted-foreground">絵：Avataaars（Pablo Stanley）</p>
    </fieldset>
  );
}
