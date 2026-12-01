import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { requireApiUser } from "@/lib/auth/session";
import { getAppBootstrap } from "@/lib/services/bootstrap";

/** Full app state (used after the live event stream reconnects). */
export const GET = apiRoute(async () => {
  const user = await requireApiUser();
  return NextResponse.json(await getAppBootstrap(user));
});
