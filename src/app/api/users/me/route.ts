import { NextResponse } from "next/server";
import { apiRoute, readJson } from "@/lib/api/handler";
import { requireApiUser } from "@/lib/auth/session";
import { avatarFor } from "@/lib/avatar";
import { updateProfile } from "@/lib/services/users";
import { updateProfileSchema } from "@/lib/validation/auth";

export const GET = apiRoute(async () => {
  const user = await requireApiUser();
  return NextResponse.json({
    user: { id: user.id, name: user.name, email: user.email, avatar: avatarFor(user.id, user.avatar) },
  });
});

export const PATCH = apiRoute(async (request) => {
  const user = await requireApiUser();
  const input = updateProfileSchema.parse(await readJson(request));
  const updated = await updateProfile(user.id, input);
  return NextResponse.json({ user: { ...updated, avatar: avatarFor(updated.id, updated.avatar) } });
});
