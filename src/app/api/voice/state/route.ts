import { NextResponse } from "next/server";
import { apiRoute, readJson } from "@/lib/api/handler";
import { requireApiUser } from "@/lib/auth/session";
import { setVoiceState } from "@/lib/services/voice";
import { voiceStateSchema } from "@/lib/validation/social";

/** The app reports which voice channel its user is in (or none) and mute/deafen/share flags. */
export const POST = apiRoute(async (request) => {
  const user = await requireApiUser();
  await setVoiceState(user, voiceStateSchema.parse(await readJson(request)));
  return NextResponse.json({ ok: true });
});
