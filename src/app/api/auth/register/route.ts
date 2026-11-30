import { NextResponse } from "next/server";
import { apiRoute, readJson } from "@/lib/api/handler";
import { getClientIp } from "@/lib/http";
import { registerUser } from "@/lib/services/users";
import { registerSchema } from "@/lib/validation/auth";

export const POST = apiRoute(async (request) => {
  const input = registerSchema.parse(await readJson(request));
  const user = await registerUser(input, getClientIp(request.headers));
  return NextResponse.json({ user: { id: user.id, name: user.name } }, { status: 201 });
});
