"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Link2, Loader2, Lock } from "lucide-react";
import { toast } from "sonner";
import { FieldError } from "@/components/auth/auth-card";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { ApiError, apiFetch } from "@/lib/api/client";
import { DEFAULT_ROOM_DURATION_HOURS, MAX_VIEWERS, ROOM_DURATION_OPTIONS, ROOM_NAME_MAX_LENGTH } from "@/lib/constants";
import { format, useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";
import type { RoomDetailsDto } from "@/types/api";

export function CreateRoomDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useT();
  const router = useRouter();
  const [name, setName] = useState("");
  const [isPrivate, setIsPrivate] = useState(true);
  const [capacity, setCapacity] = useState(MAX_VIEWERS);
  const [duration, setDuration] = useState<number>(DEFAULT_ROOM_DURATION_HOURS);
  const [pending, setPending] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setFieldErrors({});
    try {
      const { room } = await apiFetch<{ room: RoomDetailsDto }>("/api/rooms", {
        method: "POST",
        body: { name, isPrivate, maxParticipants: capacity, durationHours: duration },
      });
      router.push(`/room/${room.id}`);
    } catch (error) {
      setPending(false);
      if (error instanceof ApiError && error.code === "VALIDATION_ERROR" && Object.keys(error.fields).length) {
        setFieldErrors(error.fields);
      } else {
        toast.error(error instanceof ApiError ? error.message : t.errors.INTERNAL);
      }
    }
  }

  const privacyOptions = [
    { value: true, icon: Lock, label: t.createRoom.privacyPrivate, hint: t.createRoom.privacyPrivateHint },
    { value: false, icon: Link2, label: t.createRoom.privacyLink, hint: t.createRoom.privacyLinkHint },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[480px]">
        <form onSubmit={onSubmit} className="flex flex-col gap-6" noValidate>
          <DialogHeader>
            <DialogTitle className="font-display text-xl">{t.createRoom.title}</DialogTitle>
            <DialogDescription>{t.createRoom.description}</DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-2">
            <Label htmlFor="room-name">{t.createRoom.name}</Label>
            <Input
              id="room-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t.createRoom.namePlaceholder}
              maxLength={ROOM_NAME_MAX_LENGTH}
              required
              autoFocus
              aria-invalid={!!fieldErrors.name}
              className="h-10"
            />
            <FieldError id="room-name-error" message={fieldErrors.name} />
          </div>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-medium">{t.createRoom.privacy}</legend>
            <div className="grid gap-2">
              {privacyOptions.map((option) => (
                <label
                  key={String(option.value)}
                  className={cn(
                    "flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors",
                    isPrivate === option.value
                      ? "border-violet/60 bg-violet/10"
                      : "border-white/[0.08] hover:border-white/[0.16]",
                  )}
                >
                  <input
                    type="radio"
                    name="privacy"
                    className="sr-only"
                    checked={isPrivate === option.value}
                    onChange={() => setIsPrivate(option.value)}
                  />
                  <option.icon className="mt-0.5 size-4 shrink-0 text-[#a99fff]" />
                  <span>
                    <span className="block text-sm font-medium">{option.label}</span>
                    <span className="block text-[13px] text-muted-foreground">{option.hint}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="grid gap-6 sm:grid-cols-2">
            <div className="flex flex-col gap-3">
              <div className="flex items-baseline justify-between">
                <Label id="capacity-label">{t.createRoom.capacity}</Label>
                <span className="font-mono text-sm tabular">{capacity}</span>
              </div>
              <Slider
                aria-labelledby="capacity-label"
                min={1}
                max={MAX_VIEWERS}
                step={1}
                value={[capacity]}
                onValueChange={([v]) => setCapacity(v)}
              />
              <p className="text-xs text-muted-foreground">{format(t.createRoom.capacityHint, { max: MAX_VIEWERS })}</p>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="room-duration">{t.createRoom.duration}</Label>
              <Select value={String(duration)} onValueChange={(v) => setDuration(Number(v))}>
                <SelectTrigger id="room-duration" className="h-10 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ROOM_DURATION_OPTIONS.map((h) => (
                    <SelectItem key={h} value={String(h)}>
                      {h === 1 ? t.createRoom.durationHour : format(t.createRoom.durationHours, { count: h })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="ghost" size="lg" onClick={() => onOpenChange(false)}>
              {t.common.cancel}
            </Button>
            <Button type="submit" variant="brand" size="lg" className="px-4" disabled={pending || !name.trim()}>
              {pending && <Loader2 className="animate-spin" data-icon="inline-start" />}
              {pending ? t.createRoom.submitting : t.createRoom.submit}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
