"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import { Loader2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError, apiFetch } from "@/lib/api/client";
import { useT } from "@/lib/i18n/client";
import { FieldError } from "./auth-card";

type Fields = Partial<Record<"name" | "username" | "email" | "password" | "confirm", string>>;

export function RegisterForm({ callbackUrl }: { callbackUrl: string }) {
  const t = useT();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Fields>({});
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setFields({});
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "");
    const username = String(form.get("username") ?? "").trim().replace(/^@/, "");
    const email = String(form.get("email") ?? "");
    const password = String(form.get("password") ?? "");
    if (password !== String(form.get("confirm") ?? "")) {
      setFields({ confirm: t.auth.passwordsDontMatch });
      return;
    }

    setPending(true);
    try {
      await apiFetch("/api/auth/register", { method: "POST", body: { name, username, email, password } });
      const result = await signIn("credentials", { email, password, redirect: false });
      if (!result || result.error) {
        router.replace(`/login?callbackUrl=${encodeURIComponent(callbackUrl)}`);
        return;
      }
      router.replace(callbackUrl);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === "VALIDATION_ERROR") setFields(err.fields as Fields);
        else if (err.code === "EMAIL_TAKEN") setFields({ email: err.message });
        else if (err.code === "USERNAME_TAKEN") setFields({ username: err.message });
        else setError(err.message);
      } else {
        setError(t.errors.INTERNAL);
      }
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-5" noValidate>
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <div className="flex flex-col gap-2">
        <Label htmlFor="name">{t.auth.name}</Label>
        <Input
          id="name"
          name="name"
          autoComplete="nickname"
          placeholder={t.auth.namePlaceholder}
          required
          maxLength={50}
          aria-invalid={!!fields.name}
          aria-describedby={fields.name ? "name-error" : undefined}
          className="h-10"
        />
        <FieldError id="name-error" message={fields.name} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="username">{t.auth.username}</Label>
        <div className="relative">
          <span className="pointer-events-none absolute inset-y-0 start-3 flex items-center text-sm text-muted-foreground">@</span>
          <Input
            id="username"
            name="username"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            placeholder={t.auth.usernamePlaceholder}
            required
            maxLength={32}
            aria-invalid={!!fields.username}
            aria-describedby={fields.username ? "username-error" : "username-hint"}
            className="h-10 ps-7"
            data-testid="register-username"
          />
        </div>
        {fields.username ? (
          <FieldError id="username-error" message={fields.username} />
        ) : (
          <p id="username-hint" className="text-xs text-muted-foreground">
            {t.auth.usernameHint}
          </p>
        )}
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="email">{t.auth.email}</Label>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder={t.auth.emailPlaceholder}
          required
          aria-invalid={!!fields.email}
          aria-describedby={fields.email ? "email-error" : undefined}
          className="h-10"
        />
        <FieldError id="email-error" message={fields.email} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="password">{t.auth.password}</Label>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          aria-invalid={!!fields.password}
          aria-describedby="password-hint"
          className="h-10"
        />
        {fields.password ? (
          <FieldError id="password-hint" message={fields.password} />
        ) : (
          <p id="password-hint" className="text-[13px] text-muted-foreground">
            {t.auth.passwordHint}
          </p>
        )}
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="confirm">{t.auth.confirmPassword}</Label>
        <Input
          id="confirm"
          name="confirm"
          type="password"
          autoComplete="new-password"
          required
          aria-invalid={!!fields.confirm}
          aria-describedby={fields.confirm ? "confirm-error" : undefined}
          className="h-10"
        />
        <FieldError id="confirm-error" message={fields.confirm} />
      </div>
      <Button type="submit" size="xl" variant="brand" disabled={pending} className="mt-1 w-full">
        {pending && <Loader2 className="animate-spin" data-icon="inline-start" />}
        {pending ? t.auth.submittingRegister : t.auth.submitRegister}
      </Button>
    </form>
  );
}
