/** Stage layout for the figures, sized so 2-4 members fit side by side on a phone. */
export interface StageLayout {
  /** Tailwind grid column class (static strings so Tailwind keeps them). */
  columns: string;
  /** Figure height for the member who is speaking / everyone else. */
  activeHeight: string;
  restHeight: string;
}

const LAYOUTS: Record<number, StageLayout> = {
  1: { columns: "grid-cols-1", activeHeight: "h-[min(30vh,240px)]", restHeight: "h-[min(30vh,240px)]" },
  2: { columns: "grid-cols-2", activeHeight: "h-[min(28vh,220px)]", restHeight: "h-[min(23vh,180px)]" },
  3: { columns: "grid-cols-3", activeHeight: "h-[min(24vh,180px)]", restHeight: "h-[min(19vh,145px)]" },
  4: { columns: "grid-cols-4", activeHeight: "h-[min(20vh,150px)]", restHeight: "h-[min(16vh,118px)]" },
};

export function stageLayout(count: number): StageLayout {
  return LAYOUTS[Math.min(Math.max(count, 1), 4)]!;
}
