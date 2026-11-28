import { AvatarFigure } from "@/components/figure/avatar-figure";
import { DEFAULT_AVATAR, type AvatarParams } from "@/lib/family/types";
import { cn } from "@/lib/utils";

export type FigureState = "idle" | "listening" | "thinking" | "talking";

/** The village characters, drawn with the same parts as the family characters. */
const LOOKS: Record<string, AvatarParams> = {
  moderator: {
    ...DEFAULT_AVATAR,
    top: "shortRound",
    hairColor: "brown",
    eyes: "happy",
    mouth: "smile",
    glasses: "round",
    clothing: "collarAndSweater",
    clothesColor: "navy",
  },
  // The three village characters match the promotional video: Yuta the cook in a
  // chef's hat and apron, Makoto in an orange cap and round glasses, Keiko in an
  // orange beret and neckerchief.
  yuta: {
    ...DEFAULT_AVATAR,
    top: "shortFlat",
    hairColor: "black",
    eyes: "happy",
    eyebrows: "defaultNatural",
    mouth: "smile",
    clothing: "shirtCrewNeck",
    clothesColor: "white",
    headwear: "chefHat",
    accessory: "apron",
    accessoryColor: "green",
  },
  makoto: {
    ...DEFAULT_AVATAR,
    top: "sides",
    hairColor: "silver",
    skinColor: "light",
    eyes: "default",
    eyebrows: "flatNatural",
    mouth: "smile",
    glasses: "round",
    clothing: "collarAndSweater",
    clothesColor: "black",
    headwear: "cap",
    hatColor: "orange",
  },
  keiko: {
    ...DEFAULT_AVATAR,
    top: "bob",
    hairColor: "brown",
    eyes: "default",
    eyebrows: "defaultNatural",
    mouth: "smile",
    clothing: "shirtCrewNeck",
    clothesColor: "mustard",
    headwear: "beret",
    hatColor: "orange",
    accessory: "neckerchief",
    accessoryColor: "orange",
  },
};

/**
 * Village character illustration with light, state-driven motion:
 * gentle idle bob + blinking, head tilt while listening, mouth movement while talking.
 * All motion is disabled under prefers-reduced-motion (see globals.css).
 */
export function CharacterFigure({ characterId, state, className }: { characterId: string; state: FigureState; className?: string }) {
  const look = LOOKS[characterId] ?? LOOKS.yuta!;
  return (
    <div className={cn("relative", className)}>
      {state === "thinking" && (
        <div className="absolute -top-2 right-2 flex gap-1.5 rounded-full bg-card px-3 py-2 shadow" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <span key={i} className="typing-dot size-2.5 rounded-full bg-muted-foreground" style={{ animationDelay: `${i * 0.2}s` }} />
          ))}
        </div>
      )}
      <div className={cn("figure-bob", state === "talking" && "is-talking", state === "listening" && "is-listening")}>
        <AvatarFigure params={look} />
      </div>
      <div className="mx-auto -mt-1 h-3 w-1/2 rounded-full bg-[#2b2a26]/10" aria-hidden="true" />
    </div>
  );
}
