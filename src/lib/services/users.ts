import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { avatarFor } from "@/lib/avatar";
import { db } from "@/lib/db/client";
import { AppError } from "@/lib/errors";
import { enforceRateLimit, LIMITS } from "@/lib/rate-limit";
import { hub } from "@/lib/realtime/hub";
import type { ChangePasswordInput, RegisterInput, UpdateProfileInput } from "@/lib/validation/auth";
import type { UserDto } from "@/types/api";

/** The public face of a user (what friends and group members see). */
export const userSelect = { id: true, name: true, username: true, avatar: true } as const;

export function toUserDto(row: { id: string; name: string; username: string; avatar: string | null }): UserDto {
  return { id: row.id, name: row.name, username: row.username, avatar: avatarFor(row.id, row.avatar) };
}

function uniqueTarget(error: Prisma.PrismaClientKnownRequestError): string {
  const target = error.meta?.target;
  return Array.isArray(target) ? target.join(",") : String(target ?? error.message);
}

export async function registerUser(input: RegisterInput, ip: string | null) {
  if (ip) await enforceRateLimit(`register:ip:${ip}`, LIMITS.registerPerIp.limit, LIMITS.registerPerIp.windowMs);
  // Per-email limit stops enumeration via repeated sign-up attempts.
  await enforceRateLimit(`register:email:${input.email}`, 5, 60 * 60_000);

  const passwordHash = await hashPassword(input.password);
  try {
    return await db.user.create({
      data: { name: input.name, username: input.username, email: input.email, passwordHash },
      select: { id: true, name: true, username: true, email: true },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new AppError(uniqueTarget(error).includes("username") ? "USERNAME_TAKEN" : "EMAIL_TAKEN");
    }
    throw error;
  }
}

export async function updateProfile(userId: string, input: UpdateProfileInput) {
  await enforceRateLimit(`account:${userId}`, LIMITS.accountUpdatePerUser.limit, LIMITS.accountUpdatePerUser.windowMs);
  return db.user.update({
    where: { id: userId },
    data: { name: input.name, avatar: input.avatar },
    select: { id: true, name: true, avatar: true },
  });
}

/** Changes the password and bumps sessionVersion, signing out every existing session. */
export async function changePassword(userId: string, input: ChangePasswordInput) {
  await enforceRateLimit(`account:${userId}`, LIMITS.accountUpdatePerUser.limit, LIMITS.accountUpdatePerUser.windowMs);
  const user = await db.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
  if (!user) throw new AppError("UNAUTHORIZED");
  if (!(await verifyPassword(input.currentPassword, user.passwordHash))) throw new AppError("INVALID_PASSWORD");

  await db.user.update({
    where: { id: userId },
    data: { passwordHash: await hashPassword(input.newPassword), sessionVersion: { increment: 1 } },
  });
  hub.closeUser(userId);
}

export async function signOutEverywhere(userId: string) {
  await db.user.update({ where: { id: userId }, data: { sessionVersion: { increment: 1 } } });
  hub.closeUser(userId);
}
