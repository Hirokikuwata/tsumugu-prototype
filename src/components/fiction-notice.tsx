import { Info } from "lucide-react";

export function FictionNotice({ name, kind = "builtin" }: { name: string; kind?: "builtin" | "family" }) {
  return (
    <p className="flex items-start gap-2 text-sm text-muted-foreground">
      <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>
        {kind === "family"
          ? `${name}は、本物の家族と話した内容をもとにしたAIのキャラクターです。本物の家族ではありません。本物の家族の声は「本人の声」と表示されます。`
          : `${name}はAIが演じる架空のキャラクターです。「物語の中」と書かれた出来事は、現実に起きたことではありません。`}
      </span>
    </p>
  );
}
