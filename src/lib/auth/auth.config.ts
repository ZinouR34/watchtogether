import type { NextAuthConfig } from "next-auth";

/**
 * Database-free Auth.js configuration, shared by the proxy (route guard) and the
 * full server configuration in `./index.ts`.
 */
export const authConfig = {
  pages: {
    signIn: "/login",
    error: "/login",
  },
  session: {
    strategy: "jwt",
    maxAge: 7 * 24 * 60 * 60, // 7 days
    updateAge: 24 * 60 * 60, // refresh the cookie at most daily
  },
  trustHost: process.env.AUTH_TRUST_HOST === "true",
  providers: [],
  callbacks: {
    jwt({ token, user }) {
      if (user?.id) {
        token.uid = user.id;
        token.sv = user.sessionVersion ?? 0;
        token.name = user.name;
      }
      return token;
    },
    session({ session, token }) {
      if (token.uid) {
        session.user.id = token.uid;
        session.user.sv = token.sv ?? 0;
      }
      return session;
    },
  },
} satisfies NextAuthConfig;
