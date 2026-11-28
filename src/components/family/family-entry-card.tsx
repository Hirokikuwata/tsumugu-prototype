import Link from "next/link";
import { ChevronRight, Users } from "lucide-react";
import { Card } from "@/components/ui/card";

/** Shown in settings when FAMILY_BRIDGE_ENABLED is on. */
export function FamilyEntryCard() {
  return (
    <Link href="/family">
      <Card className="flex items-center justify-between gap-3 p-5 hover:bg-secondary">
        <span className="flex items-start gap-3">
          <Users className="mt-0.5 size-6 shrink-0 text-primary" aria-hidden="true" />
          <span className="flex flex-col">
            <span className="text-lg font-bold">家族のキャラクター（家族の方向け）</span>
            <span className="text-sm text-muted-foreground">家族の声や人となりをもとに、村に「AIの家族」を迎えます。伝言の返事もここから。</span>
          </span>
        </span>
        <ChevronRight aria-hidden="true" />
      </Card>
    </Link>
  );
}
