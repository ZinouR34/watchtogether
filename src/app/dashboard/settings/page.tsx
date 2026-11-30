import type { Metadata } from "next";
import { PasswordForm, ProfileForm, SessionsSection } from "@/components/settings/settings-forms";
import { requireUser } from "@/lib/auth/session";
import { avatarFor } from "@/lib/avatar";
import { getDictionary } from "@/lib/i18n";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const t = getDictionary();
  const user = await requireUser("/dashboard/settings");
  return (
    <div className="max-w-4xl">
      <h1 className="font-display text-3xl font-bold">{t.settings.title}</h1>
      <p className="mt-2 mb-8 text-muted-foreground">{t.settings.subtitle}</p>
      <ProfileForm user={{ id: user.id, name: user.name, avatar: avatarFor(user.id, user.avatar) }} />
      <PasswordForm email={user.email} />
      <SessionsSection />
    </div>
  );
}
