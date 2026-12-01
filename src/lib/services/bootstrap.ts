import "server-only";
import type { CurrentUser } from "@/lib/auth/session";
import { hub } from "@/lib/realtime/hub";
import type { AppBootstrapDto } from "@/types/api";
import { presenceAudience } from "./audience";
import { listFriends } from "./friends";
import { listGroupsFor } from "./groups";
import { listInvites } from "./invites";
import { toUserDto } from "./users";

/** Everything the app needs on start; afterwards it stays current through /api/events. */
export async function getAppBootstrap(user: CurrentUser): Promise<AppBootstrapDto> {
  const [friends, groups, invites, audience] = await Promise.all([
    listFriends(user.id),
    listGroupsFor(user.id),
    listInvites(user.id),
    presenceAudience(user.id),
  ]);
  return {
    me: { ...toUserDto(user), email: user.email },
    friends: friends.friends,
    requests: friends.requests,
    groups,
    invites,
    online: audience.filter((id) => hub.isOnline(id)),
    voice: hub.voiceStatesForGroups(groups.map((g) => g.id)),
  };
}
