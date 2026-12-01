"use client";

import { Settings2 } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import type { ScreenShareController } from "@/hooks/use-screen-share";
import { useDisplayRefreshRate } from "@/lib/desktop/bridge";
import { format, useT } from "@/lib/i18n/client";
import {
  estimatedUploadMbps,
  FRAME_RATES,
  QUALITY_ORDER,
  resolveCodec,
  resolvePreset,
  type CodecPreference,
  usesSimulcast,
  type PreferredSurface,
} from "@/lib/streaming/presets";
import { cn } from "@/lib/utils";
import { ControlButton } from "@/components/room/control-button";

const CODEC_LABEL = { vp8: "VP8", h264: "H.264" } as const;

export function QualityPopover({ share }: { share: ScreenShareController }) {
  const t = useT();

  return (
    <Popover>
      <PopoverTrigger asChild>
        <ControlButton label={t.controls.streamSettings} data-testid="quality-button">
          <Settings2 />
        </ControlButton>
      </PopoverTrigger>
      <PopoverContent side="top" align="center" className="max-h-[min(80dvh,640px)] w-[340px] overflow-y-auto p-4">
        <QualitySettings share={share} />
      </PopoverContent>
    </Popover>
  );
}

/** Rendered only while the popover is open, so the refresh-rate probe runs on demand. */
function QualitySettings({ share }: { share: ScreenShareController }) {
  const t = useT();
  const refreshRate = useDisplayRefreshRate();
  const live = share.status === "live" || share.status === "paused";
  const surfaces: { id: PreferredSurface; label: string }[] = [
    { id: "browser", label: t.controls.sourceTab },
    { id: "monitor", label: t.controls.sourceScreen },
    { id: "window", label: t.controls.sourceWindow },
  ];

  return (
    <div className="flex flex-col gap-5">
      <fieldset>
        <legend className="mb-2 text-sm font-medium">{t.controls.quality}</legend>
        <div className="flex flex-col gap-1.5" role="radiogroup">
          {QUALITY_ORDER.map((id) => {
            const preset = resolvePreset(id, share.fps);
            const selected = share.quality === id;
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={share.switching}
                onClick={() => share.setQuality(id)}
                data-testid={`quality-${id}`}
                className={cn(
                  "flex items-center justify-between rounded-lg border px-3 py-2 text-start transition-colors",
                  selected ? "border-violet/60 bg-violet/10" : "border-white/[0.08] hover:border-white/[0.16]",
                )}
              >
                <span className="text-sm font-medium">{preset.label}</span>
                <span className="font-mono text-[11px] text-muted-foreground">
                  {format(t.controls.uploadNeeded, {
                    mbps: estimatedUploadMbps(preset, true, usesSimulcast(preset, share.effectiveCodec)),
                  })}
                </span>
              </button>
            );
          })}
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-2 text-sm font-medium">{t.controls.frameRate}</legend>
        <div className="grid grid-cols-3 gap-1 rounded-lg bg-white/[0.04] p-1" role="radiogroup">
          {FRAME_RATES.map((fps) => (
            <button
              key={fps}
              type="button"
              role="radio"
              aria-checked={share.fps === fps}
              disabled={share.switching}
              onClick={() => share.setFps(fps)}
              data-testid={`fps-${fps}`}
              className={cn(
                "rounded-md px-2 py-1.5 font-mono text-xs transition-colors disabled:opacity-50",
                share.fps === fps ? "bg-white/[0.1] text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {format(t.controls.fpsOption, { fps })}
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          {refreshRate !== null && refreshRate + 5 < share.fps ? (
            <span className="text-amber-300">{format(t.controls.fpsAboveDisplay, { hz: refreshRate })} </span>
          ) : (
            refreshRate !== null && <span>{format(t.controls.displayRefresh, { hz: refreshRate })} </span>
          )}
          {t.controls.fpsHint}
        </p>
        {live && <p className="mt-2 text-xs text-muted-foreground">{t.controls.applyQualityNote}</p>}
      </fieldset>

      <div className="flex flex-col gap-2">
        <Label htmlFor="codec-select">{t.controls.codec}</Label>
        <Select
          value={share.codec}
          onValueChange={(v) => share.setCodec(v as CodecPreference)}
          disabled={share.switching}
        >
          <SelectTrigger id="codec-select" className="w-full" data-testid="codec-select">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="auto">
              {format(t.controls.codecAuto, { codec: CODEC_LABEL[resolveCodec("auto", share.fps, share.hardwareH264)] })}
            </SelectItem>
            <SelectItem value="vp8">{t.controls.codecVp8}</SelectItem>
            <SelectItem value="h264">{t.controls.codecH264}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {!share.desktop && (
        <>
          <fieldset disabled={live}>
            <legend className="mb-2 text-sm font-medium">{t.controls.preferredSource}</legend>
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-white/[0.04] p-1">
              {surfaces.map((s) => (
                <button
                  data-testid={`source-${s.id}`}
                  key={s.id}
                  type="button"
                  aria-pressed={share.surface === s.id}
                  onClick={() => share.setSurface(s.id)}
                  className={cn(
                    "rounded-md px-2 py-1.5 text-xs transition-colors disabled:opacity-50",
                    share.surface === s.id ? "bg-white/[0.1] text-foreground" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {s.label}
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              {t.controls.sourceTab}: {t.controls.sourceRecommended}
            </p>
          </fieldset>

          <div className="flex items-start justify-between gap-4">
            <div>
              <Label htmlFor="share-audio">{t.controls.shareAudio}</Label>
              <p className="mt-1 text-xs text-muted-foreground">{t.controls.shareAudioHint}</p>
            </div>
            <Switch id="share-audio" checked={share.shareAudio} onCheckedChange={share.setShareAudio} disabled={live} />
          </div>
        </>
      )}
    </div>
  );
}
