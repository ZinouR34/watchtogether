import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import type { KickReason, MediaEvent } from "../../src/lib/media/protocol.ts";
import { Peer, Room, type PeerLink, type RoomOptions } from "../src/room.ts";

/**
 * Membership rules of a room, with a stand-in for the mediasoup worker (no media
 * flows here; the real thing is covered by tests/media in the app).
 */
function fakeWorker() {
  const state = { routerClosed: false };
  const router = {
    rtpCapabilities: { codecs: [] },
    close: () => {
      state.routerClosed = true;
    },
    createAudioLevelObserver: async () => ({ on: () => undefined, addProducer: async () => undefined }),
  };
  return { worker: { createRouter: async () => router } as never, state };
}

/** Behaves like a Session: a kick ends the connection, which leaves the room at once. */
class FakeLink implements PeerLink {
  events: MediaEvent[] = [];
  kicked: KickReason | null = null;
  room: Room | null = null;
  peer: Peer | null = null;
  send(event: MediaEvent) {
    this.events.push(event);
  }
  kick(reason: KickReason) {
    this.kicked = reason;
    if (this.room && this.peer) this.room.leave(this.peer);
  }
}

function member(room: Room, identity: string) {
  const link = new FakeLink();
  const peer = new Peer({ identity, name: identity, username: identity, avatar: "rose", allowed: new Set(["mic"]), link });
  link.room = room;
  link.peer = peer;
  return { peer, link };
}

describe("room membership", () => {
  let left: string[];
  let closed: number;
  let room: Room;
  let state: { routerClosed: boolean };

  beforeEach(async () => {
    left = [];
    closed = 0;
    const fake = fakeWorker();
    state = fake.state;
    const options: RoomOptions = {
      capacity: 2,
      webRtcServer: {} as never,
      initialOutgoingBitrate: 1,
      maxIncomingBitrate: 1,
      onPeerLeft: (_room, identity) => left.push(identity),
      onClosed: () => {
        closed += 1;
      },
    };
    room = await Room.create("chan", fake.worker, options);
  });

  it("tells members who joined and who was already there", () => {
    const alex = member(room, "alex");
    const sam = member(room, "sam");
    assert.deepEqual(room.join(alex.peer).peers, []);
    const joined = room.join(sam.peer);
    assert.equal(joined.self.identity, "sam");
    assert.deepEqual(joined.peers.map((p) => p.identity), ["alex"]);
    assert.deepEqual(alex.link.events.map((e) => e.type), ["peerJoined"]);
  });

  it("enforces capacity", () => {
    room.join(member(room, "a").peer);
    room.join(member(room, "b").peer);
    assert.throws(() => room.join(member(room, "c").peer), { message: "room_full" });
  });

  it("replaces a second connection of the same person, even alone, without closing the room", () => {
    const first = member(room, "alex");
    const second = member(room, "alex");
    room.join(first.peer);
    room.join(second.peer);
    assert.equal(first.link.kicked, "duplicate");
    assert.equal(room.closed, false);
    assert.equal(state.routerClosed, false);
    assert.deepEqual(room.identities(), ["alex"]);
    assert.deepEqual(left, [], "no 'left' webhook: they are still here");
    // The old connection going away later changes nothing.
    room.leave(first.peer);
    assert.deepEqual(room.identities(), ["alex"]);
  });

  it("reports leavers and closes when the last one leaves", () => {
    const alex = member(room, "alex");
    const sam = member(room, "sam");
    room.join(alex.peer);
    room.join(sam.peer);
    room.leave(sam.peer);
    assert.deepEqual(left, ["sam"]);
    assert.ok(alex.link.events.some((e) => e.type === "peerLeft" && e.identity === "sam"));
    room.leave(alex.peer);
    assert.deepEqual(left, ["sam", "alex"]);
    assert.equal(room.closed, true);
    assert.equal(closed, 1);
  });

  it("kicks one member on request, or everyone when the room is closed", () => {
    const alex = member(room, "alex");
    const sam = member(room, "sam");
    room.join(alex.peer);
    room.join(sam.peer);
    assert.equal(room.kick("sam", "removed"), true);
    assert.equal(sam.link.kicked, "removed");
    assert.equal(room.kick("nobody", "removed"), false);
    room.close("room_closed");
    assert.equal(alex.link.kicked, "room_closed");
    assert.deepEqual(left, ["sam"], "closing a room is the app's own doing: no webhooks");
    assert.equal(state.routerClosed, true);
  });
});
