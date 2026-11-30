"use client";

import { useMediaDeviceSelect } from "@livekit/components-react";
import { SlidersVertical } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { ControlButton } from "@/components/room/control-button";
import { useRoomUi } from "@/components/room/room-ui-context";
import { useT } from "@/lib/i18n/client";

function DeviceSelect({ kind, label }: { kind: "audioinput" | "audiooutput"; label: string }) {
  const t = useT();
  const { room } = useRoomUi();
  const { devices, activeDeviceId, setActiveMediaDevice } = useMediaDeviceSelect({ kind, room });
  const id = `device-${kind}`;
  const options = devices.filter((d) => d.deviceId);
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Select
        value={activeDeviceId || "default"}
        onValueChange={(v) => void setActiveMediaDevice(v)}
        disabled={options.length === 0}
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue placeholder={t.controls.defaultDevice} />
        </SelectTrigger>
        <SelectContent>
          {options.length === 0 && <SelectItem value="default">{t.controls.defaultDevice}</SelectItem>}
          {options.map((d, i) => (
            <SelectItem key={d.deviceId} value={d.deviceId}>
              {d.label || `${label} ${i + 1}`}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function VolumeSlider({ label, value, onChange, testId }: { label: string; value: number; onChange: (v: number) => void; testId: string }) {
  const id = `vol-${testId}`;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between">
        <Label id={id}>{label}</Label>
        <span className="font-mono text-xs text-muted-foreground tabular">{Math.round(value * 100)}%</span>
      </div>
      <Slider
        aria-labelledby={id}
        min={0}
        max={100}
        step={1}
        value={[Math.round(value * 100)]}
        onValueChange={([v]) => onChange(v / 100)}
        data-testid={testId}
      />
    </div>
  );
}

export function AudioSettingsPopover() {
  const t = useT();
  const { audio, isHost } = useRoomUi();
  // Client-only tree (rendered after the media connection), so feature detection here is safe.
  const canSelectOutput = typeof HTMLMediaElement !== "undefined" && "setSinkId" in HTMLMediaElement.prototype;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <ControlButton label={t.controls.audioSettings} data-testid="audio-settings-button">
          <SlidersVertical />
        </ControlButton>
      </PopoverTrigger>
      <PopoverContent side="top" align="center" className="w-[300px] p-4">
        <div className="flex flex-col gap-5">
          <DeviceSelect kind="audioinput" label={t.controls.microphone} />
          {canSelectOutput && <DeviceSelect kind="audiooutput" label={t.controls.speaker} />}
          {!isHost && (
            <VolumeSlider label={t.controls.movieVolume} value={audio.movieVolume} onChange={audio.setMovieVolume} testId="movie-volume" />
          )}
          <VolumeSlider label={t.controls.voiceVolume} value={audio.voiceVolume} onChange={audio.setVoiceVolume} testId="voice-volume" />
        </div>
      </PopoverContent>
    </Popover>
  );
}
