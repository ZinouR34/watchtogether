import { randomBytes } from "node:crypto";
import { db } from "@/lib/db/client";
import { createRoom } from "@/lib/services/rooms";
import { registerUser } from "@/lib/services/users";
import { createRoomSchema } from "@/lib/validation/room";

let counter = 0;

export async function makeUser(name = "User") {
  counter += 1;
  const email = `${name.toLowerCase().replace(/\W/g, "")}${counter}-${randomBytes(3).toString("hex")}@example.test`;
  const user = await registerUser({ name: `${name} ${counter}`, email, password: "secret123abc" }, null);
  return { id: user.id, name: user.name, email, avatar: null as string | null };
}

export async function makeRoom(host: { id: string; name: string; avatar: string | null }, overrides: Partial<Parameters<typeof createRoom>[1]> = {}) {
  // Same validation/normalisation path as POST /api/rooms.
  const input = createRoomSchema.parse({ name: "Movie night", ...overrides });
  const room = await createRoom(host, input);
  const row = await db.room.findUniqueOrThrow({ where: { id: room.id }, select: { inviteCode: true } });
  return { ...room, inviteCode: row.inviteCode };
}
