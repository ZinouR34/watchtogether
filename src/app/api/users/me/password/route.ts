import { NextResponse } from "next/server";
import { apiRoute, readJson } from "@/lib/api/handler";
import { requireApiUser } from "@/lib/auth/session";
import { changePassword } from "@/lib/services/users";
import { changePasswordSchema } from "@/lib/validation/auth";

/** Changes the password; every existing session (including this one) is invalidated. */
export const POST = apiRoute(async (request) => {
  const user = await requireApiUser();
  const input = changePasswordSchema.parse(await readJson(request));
  await changePassword(user.id, input);
  return NextResponse.json({ ok: true });
});
