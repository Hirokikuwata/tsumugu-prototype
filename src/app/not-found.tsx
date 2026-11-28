import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="mx-auto flex max-w-xl flex-col items-center gap-4 px-4 pt-20 text-center">
      <h1 className="text-2xl font-bold">ページが見つかりません</h1>
      <Button asChild>
        <Link href="/">ホームへ戻る</Link>
      </Button>
    </main>
  );
}
