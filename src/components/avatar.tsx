import { ChefHat, Music, Radio, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

const ICONS: Record<string, LucideIcon> = { yuta: ChefHat, makoto: Radio, keiko: Music };

interface AvatarProps {
  characterId: string;
  name: string;
  color: string;
  size: "sm" | "md" | "lg";
}

const SIZES = {
  sm: { box: "size-10", text: "text-base", badge: "size-4 p-0.5" },
  md: { box: "size-14", text: "text-xl", badge: "size-5 p-0.5" },
  lg: { box: "size-24", text: "text-4xl", badge: "size-8 p-1.5" },
} as const;

/** Placeholder illustration: initial on the character colour with a hobby icon. */
export function Avatar({ characterId, name, color, size }: AvatarProps) {
  const Icon = ICONS[characterId];
  const s = SIZES[size];
  return (
    <div className="relative h-fit shrink-0" aria-hidden="true">
      <div className={cn("flex items-center justify-center rounded-full font-bold text-white", s.box, s.text)} style={{ backgroundColor: color }}>
        {Array.from(name)[0]}
      </div>
      {Icon && (
        <span className="absolute -right-0.5 -bottom-0.5 rounded-full border-2 border-white bg-card text-foreground">
          <Icon className={s.badge} />
        </span>
      )}
    </div>
  );
}
