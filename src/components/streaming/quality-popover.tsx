"use client";

import { Settings2 } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import type { ScreenShareController } from "@/hooks/use-screen-share";
import { format, useT } from "@/lib/i18n/client";
import {
  estimatedUploadMbps,
  QUALITY_ORDER,
  QUALITY_PRESETS,
  type PreferredSurface,
  type VideoCodecId,
} from "@/lib/streaming/presets";
import { cn } from "@/lib/utils";
import { ControlButton } from "@/components/room/control-button";

export function QualityPopover({ share }: { share: ScreenShareController }) {
  const t = useT();
  const live = share.status === "live" || share.status === "paused";
  const surfaces: { id: PreferredSurface; label: string }[] = [
    { id: "browser", label: t.controls.sourceTab },
    { id: "monitor", label: t.controls.sourceScreen },
    { id: "window", label: t.controls.sourceWindow },
  ];

  return (
    <Popover>
      <PopoverTrigger asChild>
        <ControlButton label={t.controls.streamSettings} data-testid="quality-button">
          <Settings2 />
        </ControlButton>
      </PopoverTrigger>
      <PopoverContent side="top" align="center" className="w-[320px] p-4">
        <div className="flex flex-col gap-5">
          <fieldset>
            <legend className="mb-2 text-sm font-medium">{t.controls.quality}</legend>
            <div className="flex flex-col gap-1.5" role="radiogroup">
              {QUALITY_ORDER.map((id) => {
                const preset = QUALITY_PRESETS[id];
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
                      {format(t.controls.uploadNeeded, { mbps: estimatedUploadMbps(preset) })}
                    </span>
                  </button>
                );
              })}
            </div>
            {live && <p className="mt-2 text-xs text-muted-foreground">{t.controls.applyQualityNote}</p>}
          </fieldset>

          <div className="flex flex-col gap-2">
            <Label htmlFor="codec-select">{t.controls.codec}</Label>
            <Select value={share.codec} onValueChange={(v) => share.setCodec(v as VideoCodecId)} disabled={share.switching}>
              <SelectTrigger id="codec-select" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="vp8">VP8 — most compatible</SelectItem>
                <SelectItem value="h264">H.264 — hardware encoding, lower CPU</SelectItem>
              </SelectContent>
            </Select>
          </div>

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
        </div>
      </PopoverContent>
    </Popover>
  );
}
