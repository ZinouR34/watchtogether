"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { signIn, signOut } from "next-auth/react";
import { Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { FieldError } from "@/components/auth/auth-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { UserAvatar } from "@/components/user-avatar";
import { ApiError, apiFetch } from "@/lib/api/client";
import { AVATAR_GRADIENTS, AVATAR_KEYS, type AvatarKey } from "@/lib/avatar";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-6 border-t border-white/[0.07] py-8 md:grid-cols-[220px_1fr]">
      <h2 className="font-semibold">{title}</h2>
      <div className="max-w-md">{children}</div>
    </section>
  );
}

export function ProfileForm({ user }: { user: { id: string; name: string; username: string; avatar: AvatarKey } }) {
  const t = useT();
  const router = useRouter();
  const [name, setName] = useState(user.name);
  const [avatar, setAvatar] = useState<AvatarKey>(user.avatar);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(undefined);
    try {
      await apiFetch("/api/users/me", { method: "PATCH", body: { name, avatar } });
      toast.success(t.settings.profileSaved);
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? (err.fields.name ?? err.message) : t.errors.INTERNAL);
    } finally {
      setPending(false);
    }
  }

  return (
    <Section title={t.settings.profileSection}>
      <form onSubmit={onSubmit} className="flex flex-col gap-6">
        <div className="flex items-center gap-4">
          <UserAvatar userId={user.id} name={name || user.name} avatar={avatar} size="lg" />
          <div className="flex flex-1 flex-col gap-2">
            <Label htmlFor="display-name">{t.settings.displayName}</Label>
            <Input
              id="display-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={50}
              aria-invalid={!!error}
              className="h-10"
            />
          </div>
        </div>
        <FieldError id="display-name-error" message={error} />
        <div className="flex flex-col gap-2">
          <Label htmlFor="username">{t.settings.username}</Label>
          <Input id="username" value={`@${user.username}`} readOnly className="h-10 font-mono text-muted-foreground" />
        </div>
        <fieldset>
          <legend className="mb-3 text-sm font-medium">{t.settings.avatar}</legend>
          <div className="flex flex-wrap gap-2.5">
            {AVATAR_KEYS.map((key) => (
              <label key={key} className="relative cursor-pointer">
                <input
                  type="radio"
                  name="avatar"
                  value={key}
                  checked={avatar === key}
                  onChange={() => setAvatar(key)}
                  className="peer sr-only"
                  aria-label={key}
                />
                <span
                  className={cn(
                    "flex size-9 items-center justify-center rounded-full bg-gradient-to-br ring-offset-2 ring-offset-ink transition peer-focus-visible:ring-2 peer-focus-visible:ring-ring",
                    AVATAR_GRADIENTS[key],
                    avatar === key && "ring-2 ring-white",
                  )}
                >
                  {avatar === key && <Check className="size-4 text-white" />}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <div>
          <Button type="submit" variant="brand" size="lg" className="px-4" disabled={pending}>
            {pending && <Loader2 className="animate-spin" data-icon="inline-start" />}
            {pending ? t.common.saving : t.common.save}
          </Button>
        </div>
      </form>
    </Section>
  );
}

export function PasswordForm({ email }: { email: string }) {
  const t = useT();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [fields, setFields] = useState<Record<string, string>>({});

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formEl = event.currentTarget;
    const form = new FormData(formEl);
    const currentPassword = String(form.get("currentPassword") ?? "");
    const newPassword = String(form.get("newPassword") ?? "");
    setPending(true);
    setFields({});
    try {
      await apiFetch("/api/users/me/password", { method: "POST", body: { currentPassword, newPassword } });
      // Every session was invalidated server-side; sign this device back in with the new password.
      await signIn("credentials", { email, password: newPassword, redirect: false });
      formEl.reset();
      toast.success(t.settings.passwordChanged);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === "INVALID_PASSWORD") setFields({ currentPassword: err.message });
        else if (Object.keys(err.fields).length) setFields(err.fields);
        else toast.error(err.message);
      } else toast.error(t.errors.INTERNAL);
    } finally {
      setPending(false);
    }
  }

  return (
    <Section title={t.settings.securitySection}>
      <form onSubmit={onSubmit} className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <Label htmlFor="currentPassword">{t.settings.currentPassword}</Label>
          <Input
            id="currentPassword"
            name="currentPassword"
            type="password"
            autoComplete="current-password"
            required
            aria-invalid={!!fields.currentPassword}
            className="h-10"
          />
          <FieldError id="current-password-error" message={fields.currentPassword} />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="newPassword">{t.settings.newPassword}</Label>
          <Input
            id="newPassword"
            name="newPassword"
            type="password"
            autoComplete="new-password"
            required
            aria-invalid={!!fields.newPassword}
            className="h-10"
          />
          {fields.newPassword ? (
            <FieldError id="new-password-error" message={fields.newPassword} />
          ) : (
            <p className="text-[13px] text-muted-foreground">{t.auth.passwordHint}</p>
          )}
        </div>
        <div>
          <Button type="submit" variant="secondary" size="lg" className="px-4" disabled={pending}>
            {pending && <Loader2 className="animate-spin" data-icon="inline-start" />}
            {t.settings.changePassword}
          </Button>
        </div>
      </form>
    </Section>
  );
}

export function SessionsSection() {
  const t = useT();
  const [pending, setPending] = useState(false);

  async function signOutEverywhere() {
    setPending(true);
    try {
      await apiFetch("/api/users/me/sessions", { method: "DELETE" });
      await signOut({ redirectTo: "/login" });
    } catch {
      toast.error(t.errors.INTERNAL);
      setPending(false);
    }
  }

  return (
    <Section title={t.settings.sessionsSection}>
      <p className="text-sm text-muted-foreground">{t.settings.signOutEverywhereHint}</p>
      <Button variant="destructive" size="lg" className="mt-4 px-4" onClick={signOutEverywhere} disabled={pending}>
        {pending && <Loader2 className="animate-spin" data-icon="inline-start" />}
        {t.settings.signOutEverywhere}
      </Button>
    </Section>
  );
}
