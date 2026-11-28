import { useSyncExternalStore } from "react";
import type { FigureState } from "@/components/chat/character-figure";
import { AvatarFigure } from "@/components/figure/avatar-figure";
import { cn } from "@/lib/utils";
import type { AvatarParams } from "@/lib/family/types";
import type { MouthSignal } from "@/lib/mouth-signal";

const CLOSED: MouthSignal = { get: () => 0, subscribe: () => () => {} };

/**
 * Avatar for family characters, in the same style as the village characters.
 * `mouth` (while audio plays) drives lip movement from the voice's volume; it is
 * read here so only the figure re-renders when the mouth opens or closes.
 * The "AI" tag is always visible so the character is never mistaken for the real person.
 */
export function FamilyFigure({ params, state, mouth, className }: { params: AvatarParams; state: FigureState; mouth?: MouthSignal; className?: string }) {
  const signal = mouth ?? CLOSED;
  const mouthOpen = useSyncExternalStore(signal.subscribe, signal.get, CLOSED.get);
  const volumeDriven = !!mouth;

  return (
    <div className={cn("relative", className)}>
      <span className="absolute top-0 left-0 z-10 rounded-full bg-[#5b5a8c] px-2.5 py-0.5 text-sm font-bold text-white shadow" aria-label="AIのキャラクター">
        AI
      </span>
      {state === "thinking" && (
        <div className="absolute -top-2 right-2 flex gap-1.5 rounded-full bg-card px-3 py-2 shadow" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <span key={i} className="typing-dot size-2.5 rounded-full bg-muted-foreground" style={{ animationDelay: `${i * 0.2}s` }} />
          ))}
        </div>
      )}
      <div className={cn("figure-bob", state === "talking" && !volumeDriven && "is-talking", state === "listening" && "is-listening")}>
        <AvatarFigure params={params} mouthOpen={volumeDriven ? mouthOpen : undefined} />
      </div>
      <div className="mx-auto -mt-1 h-3 w-1/2 rounded-full bg-[#2b2a26]/10" aria-hidden="true" />
    </div>
  );
}
