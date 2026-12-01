import { NextResponse } from "next/server";
import { apiRoute, readJson } from "@/lib/api/handler";
import { requireApiUser } from "@/lib/auth/session";
import { createGroup, listGroupsFor } from "@/lib/services/groups";
import { createGroupSchema } from "@/lib/validation/social";

export const GET = apiRoute(async () => {
  const user = await requireApiUser();
  return NextResponse.json({ groups: await listGroupsFor(user.id) });
});

export const POST = apiRoute(async (request) => {
  const user = await requireApiUser();
  const input = createGroupSchema.parse(await readJson(request));
  return NextResponse.json({ group: await createGroup(user, input) }, { status: 201 });
});
