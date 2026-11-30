import Link from "next/link";
import { Logo } from "@/components/layout/logo";
import { Button } from "@/components/ui/button";
import { getDictionary } from "@/lib/i18n";

export default function NotFound() {
  const t = getDictionary();
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="mx-auto flex h-16 w-full max-w-6xl items-center px-5">
        <Logo />
      </header>
      <main id="main" className="flex flex-1 flex-col items-center justify-center px-5 pb-24 text-center">
        <p className="font-display text-7xl font-extrabold text-white/[0.08]">404</p>
        <h1 className="font-display mt-2 text-2xl font-bold">{t.pages.notFoundTitle}</h1>
        <p className="mt-2 max-w-sm text-muted-foreground">{t.pages.notFoundBody}</p>
        <Button asChild variant="secondary" size="xl" className="mt-8">
          <Link href="/">{t.common.goHome}</Link>
        </Button>
      </main>
    </div>
  );
}
