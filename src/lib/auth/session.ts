import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { db } from "@/lib/db/client";
import { AppError } from "@/lib/errors";
import { auth } from "./index";

export type CurrentUser = {
  id: string;
  name: string;
  username: string;
  email: string;
  avatar: string | null;
  createdAt: Date;
};

/**
 * Data Access Layer entry point: resolves the signed-in user from the session
 * cookie AND the database. Sessions whose version no longer matches the user's
 * `sessionVersion` (password change / sign-out-everywhere) are rejected.
 * Memoised per request with React `cache`.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return null;

  const user = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, username: true, email: true, avatar: true, createdAt: true, sessionVersion: true },
  });
  if (!user || user.sessionVersion !== (session.user.sv ?? 0)) return null;

  return {
    id: user.id,
    name: user.name,
    username: user.username,
    email: user.email,
    avatar: user.avatar,
    createdAt: user.createdAt,
  };
});

/** For Server Components / pages: redirect to login when signed out. */
export async function requireUser(returnTo?: string): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) {
    const target = returnTo ? `/login?callbackUrl=${encodeURIComponent(returnTo)}` : "/login";
    redirect(target);
  }
  return user;
}

/** For Route Handlers: throw a 401 AppError when signed out. */
export async function requireApiUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) throw new AppError("UNAUTHORIZED");
  return user;
}
