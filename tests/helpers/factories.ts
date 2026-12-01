import { randomBytes } from "node:crypto";
import { db } from "@/lib/db/client";
import { acceptFriendRequest, sendFriendRequest } from "@/lib/services/friends";
import { createGroup } from "@/lib/services/groups";
import { registerUser } from "@/lib/services/users";
import { createGroupSchema } from "@/lib/validation/social";

let counter = 0;

export type TestUser = { id: string; name: string; username: string; email: string; avatar: string | null };

export async function makeUser(name = "User"): Promise<TestUser> {
  counter += 1;
  const username = `${name.toLowerCase().replace(/\W/g, "")}${counter}_${randomBytes(3).toString("hex")}`;
  const email = `${username}@example.test`;
  const user = await registerUser({ name: `${name} ${counter}`, username, email, password: "secret123abc" }, null);
  return { id: user.id, name: user.name, username, email, avatar: null };
}

/** a sends a request, b accepts. */
export async function makeFriends(a: TestUser, b: TestUser) {
  await sendFriendRequest(a, b.username);
  const row = await db.friendship.findFirstOrThrow({ where: { requesterId: a.id, addresseeId: b.id } });
  await acceptFriendRequest(b, row.id);
}

/** Same validation path as POST /api/groups. */
export async function makeGroup(owner: TestUser, name = "Movie night") {
  return createGroup(owner, createGroupSchema.parse({ name }));
}
