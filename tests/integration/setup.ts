import { afterAll, beforeEach } from "vitest";
import { databaseUrlFor, loadTestEnv } from "../helpers/test-db";
import { media } from "../helpers/media-instance";

loadTestEnv();
// Point every module at the isolated test database BEFORE anything connects.
process.env.DATABASE_URL = databaseUrlFor("test");
process.env.APP_URL = "http://localhost:3000";
process.env.MEDIA_SECRET ||= "test-media-secret-that-is-long-enough-32+";
process.env.MEDIA_API_URL ||= "http://localhost:7879";
process.env.NEXT_PUBLIC_MEDIA_URL ||= "ws://localhost:7880";
process.env.AUTH_SECRET ||= "test-auth-secret-test-auth-secret-0123456789";

const { db, disconnectDb } = await import("@/lib/db/client");
const { setMediaGatewayForTesting } = await import("@/lib/media/gateway");
const { hub } = await import("@/lib/realtime/hub");

setMediaGatewayForTesting(media);

beforeEach(async () => {
  media.reset();
  hub.reset();
  await db.$executeRawUnsafe(
    'TRUNCATE TABLE "ChannelMessage", "Channel", "GroupInvite", "GroupMember", "Group", "Friendship", "User", "RateLimitBucket" RESTART IDENTITY CASCADE',
  );
});

afterAll(async () => {
  await disconnectDb();
});
