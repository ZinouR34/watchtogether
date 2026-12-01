"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { AppWindow, Film, Globe, Loader2, Monitor, Play } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import type { ScreenShareController } from "@/hooks/use-screen-share";
import { useDisplayRefreshRate, type DesktopBridge, type DesktopSource, type TheaterInfo } from "@/lib/desktop/bridge";
import { format, useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

/**
 * Desktop app only: the share picker that replaces the browser's. Offers the
 * Theater (a movie file or website played inside the app and captured
 * directly — the smooth, echo-free path) and every screen and window.
 */
export function DesktopSharePicker({ share }: { share: ScreenShareController }) {
  const t = useT();
  if (!share.desktop) return null;
  return (
    <Dialog open={share.pickerOpen} onOpenChange={share.setPickerOpen}>
      <DialogContent className="flex max-h-[min(88dvh,780px)] flex-col gap-5 sm:max-w-[860px]" data-testid="desktop-share-picker">
        <DialogHeader>
          <DialogTitle>{t.desktop.pickerTitle}</DialogTitle>
          <DialogDescription>{t.desktop.pickerDescription}</DialogDescription>
        </DialogHeader>
        {share.pickerOpen && <PickerBody share={share} desktop={share.desktop} />}
      </DialogContent>
    </Dialog>
  );
}

function PickerBody({ share, desktop }: { share: ScreenShareController; desktop: DesktopBridge }) {
  const t = useT();
  const refreshRate = useDisplayRefreshRate();
  const [sources, setSources] = useState<DesktopSource[] | null>(null);
  const [theater, setTheater] = useState<TheaterInfo | null>(null);
  const [busy, setBusy] = useState<"file" | "web" | "theater" | null>(null);
  const [url, setUrl] = useState("");
  const [webError, setWebError] = useState<string | null>(null);

  // Live thumbnails: refresh the list while the picker is open.
  useEffect(() => {
    let cancelled = false;
    const load = () =>
      desktop
        .getSources()
        .then((list) => !cancelled && setSources(list))
        .catch(() => !cancelled && setSources((prev) => prev ?? []));
    void load();
    void desktop.theater.getState().then((state) => !cancelled && setTheater(state));
    const timer = setInterval(load, 4000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [desktop]);

  const shareTheater = async () => {
    setBusy("theater");
    await share.startDesktop({ kind: "theater" });
  };

  const playFile = async () => {
    setBusy("file");
    try {
      const info = await desktop.theater.openFile();
      if (info) await share.startDesktop({ kind: "theater" });
    } finally {
      setBusy(null);
    }
  };

  const openWebsite = async (event: FormEvent) => {
    event.preventDefault();
    if (!url.trim()) return;
    setBusy("web");
    setWebError(null);
    try {
      await desktop.theater.openUrl(url);
      await share.startDesktop({ kind: "theater" });
    } catch {
      setWebError(t.desktop.theaterFailed);
    } finally {
      setBusy(null);
    }
  };

  const screens = sources?.filter((s) => s.kind === "screen") ?? [];
  const windows = sources?.filter((s) => s.kind === "window") ?? [];
  const maxFps = Math.min(refreshRate ?? 60, 120);

  return (
    <>
      <div className="-mx-1 flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-1 pb-1">
        <section aria-labelledby="picker-theater">
          <div className="mb-2.5 flex items-center gap-2">
            <h3 id="picker-theater" className="text-sm font-medium">
              {t.desktop.theaterSection}
            </h3>
            <Badge variant="secondary" className="font-mono text-[11px]">
              {format(t.desktop.theaterBadge, { fps: maxFps })}
            </Badge>
          </div>

          {theater && (
            <button
              type="button"
              onClick={() => void shareTheater()}
              disabled={!!busy}
              data-testid="share-theater"
              className="mb-2 flex w-full items-center gap-3 rounded-xl border border-violet/50 bg-violet/10 px-4 py-3 text-start transition-colors hover:bg-violet/15 disabled:opacity-60"
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand-gradient text-white">
                {busy === "theater" ? <Loader2 className="size-4 animate-spin" /> : <Play className="size-4" />}
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-medium">{t.desktop.shareTheater}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {format(t.desktop.nowPlaying, { title: theater.title })}
                </span>
              </span>
            </button>
          )}

          <div className="grid gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => void playFile()}
              disabled={!!busy}
              data-testid="theater-file"
              className="flex items-start gap-3 rounded-xl border border-white/[0.08] bg-white/[0.02] p-4 text-start transition-colors hover:border-white/[0.16] hover:bg-white/[0.04] disabled:opacity-60"
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-violet/30 bg-violet/10 text-[#a99fff]">
                {busy === "file" ? <Loader2 className="size-4 animate-spin" /> : <Film className="size-4" />}
              </span>
              <span>
                <span className="block text-sm font-medium">{t.desktop.playFile}</span>
                <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">{t.desktop.playFileHint}</span>
              </span>
            </button>

            <form
              onSubmit={(e) => void openWebsite(e)}
              className="flex flex-col gap-2.5 rounded-xl border border-white/[0.08] bg-white/[0.02] p-4"
            >
              <div className="flex items-start gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-violet/30 bg-violet/10 text-[#a99fff]">
                  {busy === "web" ? <Loader2 className="size-4 animate-spin" /> : <Globe className="size-4" />}
                </span>
                <span>
                  <span className="block text-sm font-medium">{t.desktop.openWebsite}</span>
                  <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">{t.desktop.openWebsiteHint}</span>
                </span>
              </div>
              <div className="flex gap-2">
                <Label htmlFor="theater-url" className="sr-only">
                  {t.desktop.websiteLabel}
                </Label>
                <Input
                  id="theater-url"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder={t.desktop.websitePlaceholder}
                  inputMode="url"
                  spellCheck={false}
                  aria-invalid={!!webError}
                  data-testid="theater-url"
                />
                <Button type="submit" variant="secondary" disabled={!!busy || !url.trim()}>
                  {t.desktop.open}
                </Button>
              </div>
              {webError && (
                <p role="alert" className="text-xs text-[#ff8f9a]">
                  {webError}
                </p>
              )}
            </form>
          </div>
        </section>

        <SourceSection
          id="picker-screens"
          title={t.desktop.screensSection}
          icon={<Monitor className="size-3.5" />}
          sources={screens}
          loading={!sources}
          disabled={!!busy}
          onPick={(s) => void share.startDesktop({ kind: "source", sourceId: s.id, sourceKind: "screen" })}
        />
        <SourceSection
          id="picker-windows"
          title={t.desktop.windowsSection}
          icon={<AppWindow className="size-3.5" />}
          sources={windows}
          loading={!sources}
          disabled={!!busy}
          onPick={(s) => void share.startDesktop({ kind: "source", sourceId: s.id, sourceKind: "window" })}
        />
        {sources && sources.length === 0 && <p className="text-sm text-muted-foreground">{t.desktop.noSources}</p>}
      </div>

      <div className="flex items-start justify-between gap-4 border-t border-white/[0.06] pt-4">
        <div>
          <Label htmlFor="picker-share-audio">{t.desktop.shareSound}</Label>
          <p className="mt-1 text-xs text-muted-foreground">
            {desktop.systemAudio ? t.desktop.shareSoundHint : t.desktop.shareSoundHintNoSystem}
          </p>
        </div>
        <Switch id="picker-share-audio" checked={share.shareAudio} onCheckedChange={share.setShareAudio} />
      </div>
    </>
  );
}

function SourceSection({
  id,
  title,
  icon,
  sources,
  loading,
  disabled,
  onPick,
}: {
  id: string;
  title: string;
  icon: ReactNode;
  sources: DesktopSource[];
  loading: boolean;
  disabled: boolean;
  onPick: (source: DesktopSource) => void;
}) {
  const t = useT();
  if (!loading && sources.length === 0) return null;
  return (
    <section aria-labelledby={id}>
      <h3 id={id} className="mb-2.5 flex items-center gap-1.5 text-sm font-medium text-muted-foreground">
        {icon}
        {title}
      </h3>
      {loading ? (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" aria-label={t.desktop.loadingSources} role="status">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="aspect-video rounded-lg" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {sources.map((source) => (
            <button
              key={source.id}
              type="button"
              onClick={() => onPick(source)}
              disabled={disabled}
              data-testid="desktop-source"
              data-source-kind={source.kind}
              className={cn(
                "group flex min-w-0 flex-col gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.02] p-1.5 text-start transition-colors",
                "hover:border-violet/50 hover:bg-violet/[0.06] focus-visible:border-violet disabled:opacity-60",
              )}
            >
              {/* Data-URL thumbnails from the OS; next/image adds nothing here. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={source.thumbnail} alt="" className="aspect-video w-full rounded-lg bg-black object-contain" />
              <span className="flex min-w-0 items-center gap-1.5 px-1 pb-0.5 text-xs">
                {source.appIcon && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={source.appIcon} alt="" className="size-4 shrink-0" />
                )}
                <span className="truncate">{source.name}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
