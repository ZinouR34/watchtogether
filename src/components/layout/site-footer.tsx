import { getDictionary } from "@/lib/i18n";
import { Logo } from "./logo";

export function SiteFooter() {
  const t = getDictionary();
  return (
    <footer className="border-t border-white/[0.06]">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-5 py-10 text-sm text-muted-foreground md:flex-row md:items-center md:justify-between">
        <div className="flex flex-col gap-2">
          <Logo />
          <p>{t.landing.footerTagline}</p>
        </div>
        <div className="flex flex-col gap-1 md:items-end">
          <p>{t.landing.footerLegal}</p>
          <p className="font-mono text-xs">© {new Date().getFullYear()} WatchTogether</p>
        </div>
      </div>
    </footer>
  );
}
