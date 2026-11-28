import { OPEN_MOUTHS, avatarDataUri } from "@/lib/family/avatar-render";
import { MOUTH_OPEN_THRESHOLD } from "@/lib/mouth-signal";
import type { AvatarParams } from "@/lib/family/types";
import { cn } from "@/lib/utils";

/**
 * Character figure drawn with Avataaars (Pablo Stanley, via DiceBear). Shared by the
 * village characters and the family characters so they share one look.
 *
 * Motion uses three stacked frames of the same face: idle, eyes closed (blink) and
 * mouth open (talking). CSS (globals.css) shows the blink frame briefly and flips the
 * talking frame while `.is-talking`; with `mouthOpen` (0–1 from the audio volume)
 * the talking frame follows the voice instead.
 */

export function AvatarFigure({ params, mouthOpen }: { params: AvatarParams; mouthOpen?: number }) {
  const volumeDriven = typeof mouthOpen === "number";
  // With audio: the mouth is open while the voice is loud. The talking frame is the
  // closed mouth for open-mouthed faces, so it shows when the voice is quiet.
  const loud = (mouthOpen ?? 0) > MOUTH_OPEN_THRESHOLD;
  const showTalkFrame = OPEN_MOUTHS.has(params.mouth) ? !loud : loud;
  const layer = "pointer-events-none absolute inset-0 h-full w-full select-none object-contain";
  return (
    <div className="avatar-head relative h-full w-full">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={avatarDataUri(params)} alt="" className="h-full w-full select-none object-contain" draggable={false} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={avatarDataUri(params, "talk")}
        alt=""
        draggable={false}
        className={cn(layer, volumeDriven ? (showTalkFrame ? "opacity-100" : "opacity-0") : "avatar-talk")}
      />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={avatarDataUri(params, "blink")} alt="" draggable={false} className={cn(layer, "avatar-blink")} />
    </div>
  );
}
