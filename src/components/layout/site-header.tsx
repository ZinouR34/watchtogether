import Link from "next/link";
import { Button } from "@/components/ui/button";
import { getDictionary } from "@/lib/i18n";
import { Logo } from "./logo";

export function SiteHeader({ signedIn }: { signedIn: boolean }) {
  const t = getDictionary();
  return (
    <header className="sticky top-0 z-40 border-b border-white/[0.06] bg-ink/70 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5">
        <Logo />
        <nav aria-label="Main" className="hidden items-center gap-7 text-sm text-muted-foreground md:flex">
          <a href="#features" className="transition-colors hover:text-foreground">
            {t.nav.features}
          </a>
          <a href="#how-it-works" className="transition-colors hover:text-foreground">
            {t.nav.howItWorks}
          </a>
          <a href="#quality" className="transition-colors hover:text-foreground">
            {t.nav.quality}
          </a>
        </nav>
        <div className="flex items-center gap-2">
          {signedIn ? (
            <Button asChild size="lg" variant="brand" className="px-4">
              <Link href="/dashboard">{t.common.goToDashboard}</Link>
            </Button>
          ) : (
            <>
              <Button asChild size="lg" variant="ghost" className="px-3.5">
                <Link href="/login">{t.common.signIn}</Link>
              </Button>
              <Button asChild size="lg" variant="brand" className="px-4">
                <Link href="/register">{t.common.signUp}</Link>
              </Button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
