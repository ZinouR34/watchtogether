"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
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
import { ApiError, apiFetch } from "@/lib/api/client";
import { useT } from "@/lib/i18n/client";
import { extractInviteCode } from "@/lib/validation/room";

export function JoinRoomDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useT();
  const router = useRouter();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(undefined);
    const code = extractInviteCode(value);
    if (!code) {
      setError(t.errors.INVITE_INVALID);
      return;
    }
    setPending(true);
    try {
      const { roomId } = await apiFetch<{ roomId: string }>("/api/rooms/join", { method: "POST", body: { invite: code } });
      router.push(`/room/${roomId}`);
    } catch (err) {
      setPending(false);
      setError(err instanceof ApiError ? err.message : t.errors.INTERNAL);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[440px]">
        <form onSubmit={onSubmit} className="flex flex-col gap-6" noValidate>
          <DialogHeader>
            <DialogTitle className="font-display text-xl">{t.join.title}</DialogTitle>
            <DialogDescription>{t.join.description}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Label htmlFor="invite">{t.join.inputLabel}</Label>
            <Input
              id="invite"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={t.join.inputPlaceholder}
              autoComplete="off"
              autoFocus
              aria-invalid={!!error}
              aria-describedby={error ? "invite-error" : undefined}
              className="h-10 font-mono text-[13px]"
            />
            <FieldError id="invite-error" message={error} />
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" size="lg" onClick={() => onOpenChange(false)}>
              {t.common.cancel}
            </Button>
            <Button type="submit" variant="brand" size="lg" className="px-4" disabled={pending || !value.trim()}>
              {pending && <Loader2 className="animate-spin" data-icon="inline-start" />}
              {pending ? t.join.submitting : t.join.submit}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
