import Link from "next/link";
import { Gauge, Lock, MessageSquareText, Mic, MonitorUp, SlidersHorizontal, ArrowRight } from "lucide-react";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { Theater } from "@/components/marketing/theater";
import { Button } from "@/components/ui/button";
import { getCurrentUser } from "@/lib/auth/session";
import { MAX_VIEWERS } from "@/lib/constants";
import { format, getDictionary } from "@/lib/i18n";
import { estimatedUploadMbps, FRAME_RATES, QUALITY_ORDER, resolvePreset } from "@/lib/streaming/presets";

const MIN_FPS = FRAME_RATES[0];
const MAX_FPS = FRAME_RATES[FRAME_RATES.length - 1];

const featureIcons = [MonitorUp, Lock, Mic, MessageSquareText, Gauge, SlidersHorizontal];

export default async function LandingPage() {
  const t = getDictionary();
  const user = await getCurrentUser();

  return (
    <>
      <SiteHeader signedIn={!!user} />
      <main id="main" className="flex-1 overflow-x-clip">
        {/* Hero */}
        <section className="relative px-5 pt-16 pb-24 sm:pt-24">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[520px] bg-[radial-gradient(60%_60%_at_50%_0%,rgb(109_93_252/0.16),transparent)]" />
          <div className="relative mx-auto max-w-3xl text-center">
            <p className="rise-in inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1 text-xs text-muted-foreground">
              <span className="tally-dot size-1.5 rounded-full bg-tally" />
              {t.landing.badge}
            </p>
            <h1
              className="rise-in font-display mt-6 text-[2.6rem] leading-[1.02] font-extrabold sm:text-6xl md:text-7xl"
              style={{ animationDelay: "80ms" }}
            >
              {t.landing.heroTitle}
              <br />
              <span className="text-gradient">{t.landing.heroTitleAccent}</span>
            </h1>
            <p
              className="rise-in mx-auto mt-6 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg"
              style={{ animationDelay: "160ms" }}
            >
              {t.landing.heroSubtitle}
            </p>
            <div
              className="rise-in mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row"
              style={{ animationDelay: "240ms" }}
            >
              <Button asChild size="xl" variant="brand" className="w-full sm:w-auto">
                <Link href="/dashboard?create=1">
                  {t.landing.ctaCreate}
                  <ArrowRight data-icon="inline-end" />
                </Link>
              </Button>
              <Button asChild size="xl" variant="outline" className="w-full sm:w-auto">
                <Link href="/dashboard?join=1">{t.landing.ctaJoin}</Link>
              </Button>
            </div>
          </div>
          <div className="rise-in relative mt-16 sm:mt-20" style={{ animationDelay: "320ms" }}>
            <Theater />
          </div>
        </section>

        {/* Features */}
        <section id="features" className="scroll-mt-20 border-t border-white/[0.06] px-5 py-24">
          <div className="mx-auto max-w-6xl">
            <div className="max-w-2xl">
              <h2 className="font-display text-3xl font-bold sm:text-4xl">{t.landing.featuresTitle}</h2>
              <p className="mt-4 text-muted-foreground">{t.landing.featuresSubtitle}</p>
            </div>
            <ul className="mt-12 grid gap-px overflow-hidden rounded-2xl border border-white/[0.07] bg-white/[0.07] sm:grid-cols-2 lg:grid-cols-3">
              {t.landing.features.map((feature, i) => {
                const Icon = featureIcons[i];
                return (
                  <li key={feature.title} className="bg-charcoal p-7 transition-colors hover:bg-[#13131c]">
                    <span className="inline-flex size-10 items-center justify-center rounded-xl border border-violet/25 bg-violet/10 text-[#a99fff]">
                      <Icon className="size-5" />
                    </span>
                    <h3 className="mt-5 font-semibold">{feature.title}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{feature.body}</p>
                  </li>
                );
              })}
            </ul>
          </div>
        </section>

        {/* How it works — a real sequence, so it is numbered */}
        <section id="how-it-works" className="scroll-mt-20 border-t border-white/[0.06] px-5 py-24">
          <div className="mx-auto max-w-6xl">
            <h2 className="font-display text-3xl font-bold sm:text-4xl">{t.landing.howTitle}</h2>
            <ol className="mt-12 grid gap-10 md:grid-cols-3 md:gap-8">
              {t.landing.howSteps.map((step, i) => (
                <li key={step.title} className="relative">
                  <span className="font-display text-5xl font-extrabold text-white/[0.08]">{i + 1}</span>
                  <h3 className="mt-2 text-lg font-semibold">{step.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{step.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Quality */}
        <section id="quality" className="scroll-mt-20 border-t border-white/[0.06] px-5 py-24">
          <div className="mx-auto grid max-w-6xl gap-12 lg:grid-cols-[1fr_1.3fr] lg:items-start">
            <div>
              <h2 className="font-display text-3xl font-bold sm:text-4xl">{t.landing.qualityTitle}</h2>
              <p className="mt-4 text-muted-foreground">{t.landing.qualitySubtitle}</p>
              <p className="mt-4 text-sm text-muted-foreground/80">{t.landing.qualityNote}</p>
            </div>
            <div className="overflow-x-auto rounded-2xl border border-white/[0.07] bg-charcoal">
              <table className="w-full min-w-[480px] text-left text-sm">
                <thead className="border-b border-white/[0.07] text-xs uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-5 py-3.5 font-medium">{t.landing.tablePreset}</th>
                    <th scope="col" className="px-5 py-3.5 font-medium">{t.landing.tableResolution}</th>
                    <th scope="col" className="px-5 py-3.5 font-medium">{t.landing.tableUpload}</th>
                    <th scope="col" className="px-5 py-3.5 font-medium">{t.landing.tableBestFor}</th>
                  </tr>
                </thead>
                <tbody className="font-mono text-[13px]">
                  {QUALITY_ORDER.map((id) => {
                    const low = resolvePreset(id, MIN_FPS);
                    const high = resolvePreset(id, MAX_FPS);
                    return (
                      <tr key={id} className="border-b border-white/[0.05] last:border-0">
                        <td className="px-5 py-4 font-sans font-semibold">{low.label}</td>
                        <td className="tabular px-5 py-4 text-muted-foreground">
                          {low.width}×{low.height} @ {MIN_FPS}–{MAX_FPS}
                        </td>
                        <td className="tabular px-5 py-4 text-muted-foreground">
                          ~{estimatedUploadMbps(low)}–{estimatedUploadMbps(high)} Mbps
                        </td>
                        <td className="px-5 py-4 font-sans text-muted-foreground">{low.bestFor}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <p className="border-t border-white/[0.05] px-5 py-3 text-xs text-muted-foreground">
                {format(t.landing.tableFootnote, { max: MAX_VIEWERS })}
              </p>
            </div>
          </div>
        </section>

        <section className="border-t border-white/[0.06] px-5 py-24">
          <div className="mx-auto flex max-w-3xl flex-col items-center text-center">
            <h2 className="font-display text-3xl font-bold sm:text-4xl">{t.landing.closingTitle}</h2>
            <p className="mt-4 text-muted-foreground">{t.landing.closingBody}</p>
            <Button asChild size="xl" variant="brand" className="mt-8">
              <Link href="/dashboard?create=1">
                {t.landing.ctaCreate}
                <ArrowRight data-icon="inline-end" />
              </Link>
            </Button>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
