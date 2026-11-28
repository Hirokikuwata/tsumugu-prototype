import { notFound, redirect } from "next/navigation";
import { SetupWizard } from "@/components/family/setup-wizard";
import { isFamilyBridgeEnabled } from "@/lib/family/flags";
import { memberView } from "@/lib/family/http";
import { SetupError, getMember } from "@/lib/family/setup";
import { getCurrentUserId } from "@/lib/user";

export const dynamic = "force-dynamic";

export default async function SetupPage({ params }: { params: Promise<{ id: string }> }) {
  if (!isFamilyBridgeEnabled()) notFound();
  const { id } = await params;
  const member = await getMember(await getCurrentUserId(), id).catch((e: unknown) => {
    if (e instanceof SetupError) notFound();
    throw e;
  });
  if (member.status === "active" || member.status === "paused") redirect(`/family/${member.id}`);
  return (
    <main className="mx-auto flex max-w-xl flex-col gap-5 px-4 pt-8 pb-28">
      <h1 className="text-2xl font-bold">家族のセットアップ</h1>
      <SetupWizard initial={await memberView(member)} />
    </main>
  );
}
