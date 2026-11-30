import Link from "next/link";
import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getDictionary } from "@/lib/i18n";

export function RoomUnavailable({ title, message }: { title: string; message: string }) {
  const t = getDictionary();
  return (
    <div className="mx-auto flex w-full max-w-md flex-col items-center rounded-3xl border border-white/[0.08] bg-charcoal p-8 text-center rise-in">
      <span className="inline-flex size-12 items-center justify-center rounded-2xl bg-tally/10 text-tally">
        <TriangleAlert className="size-6" />
      </span>
      <h1 className="font-display mt-4 text-xl font-bold">{title}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{message}</p>
      <Button asChild variant="secondary" size="xl" className="mt-6 w-full">
        <Link href="/dashboard">{t.common.goToDashboard}</Link>
      </Button>
    </div>
  );
}
