import { NextResponse } from "next/server";
import { apiRoute, readJson } from "@/lib/api/handler";
import { requireApiUser } from "@/lib/auth/session";
import { deleteGroup, getGroupDetails, updateGroup } from "@/lib/services/groups";
import { idSchema, updateGroupSchema } from "@/lib/validation/social";

type Params = { groupId: string };

export const GET = apiRoute<Params>(async (_request, { params }) => {
  const user = await requireApiUser();
  return NextResponse.json({ group: await getGroupDetails(user, idSchema.parse((await params).groupId)) });
});

/** Owner: rename / change icon. */
export const PATCH = apiRoute<Params>(async (request, { params }) => {
  const user = await requireApiUser();
  const groupId = idSchema.parse((await params).groupId);
  await updateGroup(user, groupId, updateGroupSchema.parse(await readJson(request)));
  return NextResponse.json({ ok: true });
});

/** Owner: delete the group with all its channels and messages. */
export const DELETE = apiRoute<Params>(async (_request, { params }) => {
  const user = await requireApiUser();
  await deleteGroup(user, idSchema.parse((await params).groupId));
  return NextResponse.json({ ok: true });
});
