"use client";

import { useEffect } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/client";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useT();
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main id="main" className="flex min-h-dvh flex-col items-center justify-center px-5 text-center">
      <h1 className="font-display text-2xl font-bold">{t.pages.errorTitle}</h1>
      <p className="mt-2 max-w-sm text-muted-foreground">{t.pages.errorBody}</p>
      {error.digest && <p className="mt-2 font-mono text-xs text-muted-foreground/70">ref {error.digest}</p>}
      <div className="mt-8 flex gap-2">
        <Button variant="brand" size="xl" onClick={reset}>
          {t.common.retry}
        </Button>
        <Button asChild variant="outline" size="xl">
          <Link href="/">{t.common.goHome}</Link>
        </Button>
      </div>
    </main>
  );
}
