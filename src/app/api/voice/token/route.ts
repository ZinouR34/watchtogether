import { NextResponse } from "next/server";
import { apiRoute, readJson } from "@/lib/api/handler";
import { requireApiUser } from "@/lib/auth/session";
import { issueVoiceToken } from "@/lib/services/voice";
import { voiceTokenSchema } from "@/lib/validation/social";

/**
 * Short-lived media server token for one voice channel. Membership and capacity are
 * decided server-side; the client only names the channel it wants to join.
 */
export const POST = apiRoute(async (request) => {
  const user = await requireApiUser();
  const { channelId } = voiceTokenSchema.parse(await readJson(request));
  return NextResponse.json(await issueVoiceToken(user, channelId));
});
