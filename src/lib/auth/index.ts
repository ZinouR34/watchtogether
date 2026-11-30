import "server-only";
import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { db } from "@/lib/db/client";
import { getClientIp } from "@/lib/http";
import { LIMITS, rateLimit } from "@/lib/rate-limit";
import { loginSchema } from "@/lib/validation/auth";
import { authConfig } from "./auth.config";
import { verifyPassword } from "./password";

class InvalidCredentialsError extends CredentialsSignin {
  code = "invalid_credentials";
}

class RateLimitedError extends CredentialsSignin {
  code = "rate_limited";
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials, request) {
        const parsed = loginSchema.safeParse(credentials);
        if (!parsed.success) throw new InvalidCredentialsError();
        const { email, password } = parsed.data;

        const ip = getClientIp(request.headers);
        const checks = [
          rateLimit(`login:email:${email}`, LIMITS.loginPerEmail.limit, LIMITS.loginPerEmail.windowMs),
        ];
        if (ip) checks.push(rateLimit(`login:ip:${ip}`, LIMITS.loginPerIp.limit, LIMITS.loginPerIp.windowMs));
        const results = await Promise.all(checks);
        if (results.some((r) => !r.success)) throw new RateLimitedError();

        const user = await db.user.findUnique({
          where: { email },
          select: { id: true, name: true, email: true, passwordHash: true, sessionVersion: true },
        });
        const valid = await verifyPassword(password, user?.passwordHash);
        if (!user || !valid) throw new InvalidCredentialsError();

        return { id: user.id, name: user.name, email: user.email, sessionVersion: user.sessionVersion };
      },
    }),
  ],
});
