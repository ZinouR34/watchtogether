import Link from "next/link";
import { getDictionary } from "@/lib/i18n";
import { Logo } from "./logo";
import { UserMenu } from "./user-menu";

export function AppHeader({ user }: { user: { id: string; name: string; email: string; avatar: string | null } }) {
  const t = getDictionary();
  return (
    <header className="sticky top-0 z-40 border-b border-white/[0.06] bg-ink/75 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5">
        <div className="flex items-center gap-8">
          <Logo href="/dashboard" />
          <nav aria-label="App" className="hidden text-sm text-muted-foreground sm:block">
            <Link href="/dashboard" className="transition-colors hover:text-foreground">
              {t.nav.dashboard}
            </Link>
          </nav>
        </div>
        <UserMenu user={user} />
      </div>
    </header>
  );
}
