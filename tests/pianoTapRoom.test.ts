import { describe, expect, test, vi } from "vitest";
import { createPianoTapRoomManager, type HostSource, type HostParticipant } from "../src/multiplayer/pianoTapRoom";
import {
  createRoomBootstrapResponse,
  PIANO_TAP_ROOM_BOOTSTRAP_KIND,
} from "../src/multiplayer/roomBootstrap";


const OWNER = "owner-1";
const GUEST = "guest-2";
const SPECTATOR = "spectator-3";

interface HostSnapshotLike {
  connected: boolean;
  ready: boolean;
  me: HostParticipant | null;
  participants: readonly HostParticipant[];
  displayMode: "NORMAL" | "MINIMIZED" | null;
}

class FakeHostSource implements HostSource {
  private listeners = new Set<() => void>();
  private messageListeners = new Set<
    (event: { from: string; data: unknown }) => void
  >();

  constructor(
    private readonly network: FakeNetwork,
    readonly me: HostParticipant,
    private participants: readonly HostParticipant[],
    private displayMode: "NORMAL" | "MINIMIZED" = "NORMAL",
  ) {}

  readonly sent: { to: string | readonly string[]; data: unknown }[] = [];

  getSnapshot(): HostSnapshotLike {
    return {
      connected: true,
      ready: true,
      me: this.me,
      participants: this.participants,
      displayMode: this.displayMode,
    };
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  sendTcpMessage(to: string | readonly string[], data: unknown): boolean {
    this.sent.push({ to, data });
    this.network.send(this.me.id, to, data);
    return true;
  }

  sendUdpMessage(to: string | readonly string[], data: unknown): boolean {
    return this.sendTcpMessage(to, data);
  }

  subscribeMessages(
    handler: (event: { from: string; data: unknown }) => void,
  ): () => void {
    this.messageListeners.add(handler);
    return () => {
      this.messageListeners.delete(handler);
    };
  }

  receiveMessage(from: string, data: unknown): void {
    this.messageListeners.forEach((handler) => handler({ from, data }));
  }

  setParticipants(participants: readonly HostParticipant[]): void {
    this.participants = participants;
    this.notify();
  }

  setDisplayMode(displayMode: "NORMAL" | "MINIMIZED"): void {
    this.displayMode = displayMode;
    this.notify();
  }

  private notify(): void {
    this.listeners.forEach((listener) => listener());
  }
}

class FakeNetwork {
  private hosts = new Map<string, FakeHostSource>();

  add(host: FakeHostSource): void {
    this.hosts.set(host.me.id, host);
  }

  send(from: string, to: string | readonly string[], data: unknown): void {
    for (const id of new Set(Array.isArray(to) ? to : [to])) {
      this.hosts.get(id)?.receiveMessage(from, data);
    }
  }
}

interface Pair {
  network: FakeNetwork;
  ownerHost: FakeHostSource;
  guestHost: FakeHostSource;
  ownerRoom: ReturnType<typeof createPianoTapRoomManager>;
  guestRoom: ReturnType<typeof createPianoTapRoomManager>;
}

function createPair(): Pair {
  const network = new FakeNetwork();
  const ownerHost = new FakeHostSource(
    network,
    { id: OWNER, role: "OWNER" },
    [{ id: GUEST, role: "GUEST" }],
  );
  const guestHost = new FakeHostSource(
    network,
    { id: GUEST, role: "GUEST" },
    [{ id: OWNER, role: "OWNER" }],
  );
  network.add(ownerHost);
  network.add(guestHost);
  const ownerRoom = createPianoTapRoomManager({ host: ownerHost });
  const guestRoom = createPianoTapRoomManager({ host: guestHost });
  return { network, ownerHost, guestHost, ownerRoom, guestRoom };
}

function startMatch(
  ownerRoom: ReturnType<typeof createPianoTapRoomManager>,
  guestRoom: ReturnType<typeof createPianoTapRoomManager>,
): void {
  guestRoom.dispatch({ type: "JOIN" });
  ownerRoom.flush();
  ownerRoom.dispatch({ type: "READY" });
  guestRoom.dispatch({ type: "READY" });
  ownerRoom.flush();
  guestRoom.dispatch({ type: "READY" });
  ownerRoom.flush();
  ownerRoom.dispatch({ type: "START" });
}

function ids(participants: readonly HostParticipant[]): string[] {
  return participants.map((participant) => participant.id);
}

describe("PianoTap room manager", () => {
  test("roster synthesis includes local when the remote list omits self", () => {
    const { ownerRoom, guestRoom } = createPair();

    expect(ownerRoom.getState().local?.id).toBe(OWNER);
    expect(guestRoom.getState().local?.id).toBe(GUEST);
    expect(ids(ownerRoom.getState().participants)).toEqual(
      expect.arrayContaining([OWNER, GUEST]),
    );
    expect(ids(guestRoom.getState().participants)).toEqual(
      expect.arrayContaining([OWNER, GUEST]),
    );
  });

  test("guest bootstraps, joins, readies, and the owner starts the shared board", () => {
    const { ownerRoom, guestRoom } = createPair();

    expect(ownerRoom.getState().status).toBe("lobby");
    expect(ownerRoom.getState().isOwner).toBe(true);
    expect(ownerRoom.getState().seat).toBe(1);
    expect(guestRoom.getState().status).toBe("lobby");
    expect(guestRoom.getState().isOwner).toBe(false);
    expect(guestRoom.getState().isSeated).toBe(false);

    guestRoom.dispatch({ type: "JOIN" });
    ownerRoom.flush();

    expect(ownerRoom.getState().snapshot?.state.guestId).toBe(GUEST);
    expect(guestRoom.getState().snapshot?.state.guestId).toBe(GUEST);
    expect(guestRoom.getState().seat).toBe(2);
    expect(guestRoom.getState().isSeated).toBe(true);

    ownerRoom.dispatch({ type: "READY" });
    guestRoom.dispatch({ type: "READY" });
    ownerRoom.flush();
    guestRoom.dispatch({ type: "READY" });
    ownerRoom.flush();

    ownerRoom.dispatch({ type: "START" });

    expect(ownerRoom.getState().snapshot?.state.phase).toBe("playing");
    expect(guestRoom.getState().snapshot?.state.phase).toBe("playing");
    expect(ownerRoom.getState().snapshot?.state.players[0].score).toBe(0);
    expect(guestRoom.getState().snapshot?.state.players[1].score).toBe(0);
  });

  test("seated guest removal pauses without reseating and a new join is rejected", () => {
    const { network, ownerHost, ownerRoom, guestRoom } = createPair();
    startMatch(ownerRoom, guestRoom);

    ownerHost.setParticipants([]);

    expect(ownerRoom.getState().snapshot?.state.phase).toBe("paused");
    expect(ownerRoom.getState().snapshot?.state.pauseReason).toBe("opponent-left");
    expect(ownerRoom.getState().snapshot?.state.players[1].id).toBe(GUEST);
    expect(ownerRoom.getState().snapshot?.state.players[1].alive).toBe(false);
    expect(ownerRoom.getState().snapshot?.state.players[1].endReason).toBe("left");

    const guest3Host = new FakeHostSource(
      network,
      { id: "guest-3", role: "GUEST" },
      [{ id: OWNER, role: "OWNER" }],
    );
    network.add(guest3Host);
    const guest3Room = createPianoTapRoomManager({ host: guest3Host });
    guest3Room.dispatch({ type: "JOIN" });
    ownerRoom.flush();

    expect(ownerRoom.getState().snapshot?.state.phase).toBe("paused");
    expect(ownerRoom.getState().snapshot?.state.guestId).toBe(GUEST);
    expect(ownerRoom.getState().snapshot?.state.players[1].id).toBe(GUEST);
  });

  test("owner departure sets host-lost for a guest", () => {
    const { guestHost, guestRoom } = createPair();

    guestHost.setParticipants([]);

    expect(guestRoom.getState().status).toBe("host-lost");
    expect(guestRoom.getState().snapshot).toBeNull();
  });

  test("duplicate bootstrap response is ignored when a guest session exists", () => {
    const { guestHost, guestRoom } = createPair();
    const before = guestRoom.getState().snapshot;
    expect(before).not.toBeNull();

    const response = createRoomBootstrapResponse(
      {
        kind: PIANO_TAP_ROOM_BOOTSTRAP_KIND,
        type: "REQUEST",
        requestId: "duplicate-request",
        ownerId: OWNER,
        guestId: GUEST,
      },
      before!.sessionId,
    );
    guestHost.receiveMessage(OWNER, response);

    expect(guestRoom.getState().snapshot).toBe(before);
    expect(guestRoom.getState().sessionId).toBe(before!.sessionId);
  });

  test("owner minimized pauses and resumes only with both seats alive", () => {
    const { ownerHost, ownerRoom, guestRoom } = createPair();
    startMatch(ownerRoom, guestRoom);

    ownerHost.setDisplayMode("MINIMIZED");
    expect(ownerRoom.getState().snapshot?.state.phase).toBe("paused");
    expect(ownerRoom.getState().snapshot?.state.pauseReason).toBe("host-minimized");

    ownerHost.setParticipants([]);
    expect(ownerRoom.getState().snapshot?.state.pauseReason).toBe("opponent-left");

    ownerHost.setDisplayMode("NORMAL");
    expect(ownerRoom.getState().snapshot?.state.phase).toBe("paused");

    ownerHost.setParticipants([{ id: GUEST, role: "GUEST" }]);
    expect(ownerRoom.getState().snapshot?.state.phase).toBe("playing");
  });

  test("guest minimizing does not pause the shared round", () => {
    const { guestHost, ownerRoom, guestRoom } = createPair();
    startMatch(ownerRoom, guestRoom);

    guestHost.setDisplayMode("MINIMIZED");

    expect(ownerRoom.getState().snapshot?.state.phase).toBe("playing");
    expect(guestRoom.getState().snapshot?.state.phase).toBe("playing");
  });

test("guest bootstraps automatically and syncs to the owner lobby", () => {
  const { ownerRoom, guestRoom } = createPair();

  expect(ownerRoom.getState().status).toBe("lobby");
  expect(ownerRoom.getState().isOwner).toBe(true);
  expect(ownerRoom.getState().seat).toBe(1);

  expect(guestRoom.getState().status).toBe("lobby");
  expect(guestRoom.getState().isOwner).toBe(false);
  expect(guestRoom.getState().seat).toBeNull();
  expect(guestRoom.getState().sessionId).toBe(ownerRoom.getState().sessionId);
  expect(guestRoom.getState().snapshot?.revision).toBe(0);

  guestRoom.dispatch({ type: "JOIN" });
  ownerRoom.flush();

  expect(guestRoom.getState().seat).toBe(2);
  expect(guestRoom.getState().snapshot?.state.guestId).toBe(GUEST);
  expect(ownerRoom.getState().snapshot?.state.guestId).toBe(GUEST);
});

test("guest can JOIN before the owner roster includes them (bootstrap lags)", () => {
  const network = new FakeNetwork();
  const ownerHost = new FakeHostSource(
    network,
    { id: OWNER, role: "OWNER" },
    [],
  );
  const guestHost = new FakeHostSource(
    network,
    { id: GUEST, role: "GUEST" },
    [{ id: OWNER, role: "OWNER" }],
  );
  network.add(ownerHost);
  network.add(guestHost);
  const ownerRoom = createPianoTapRoomManager({ host: ownerHost });
  const guestRoom = createPianoTapRoomManager({ host: guestHost });

  expect(guestRoom.getState().status).toBe("lobby");
  // The bootstrap itself must authorize the guest before the external
  // participant list catches up.
  expect(ids(ownerRoom.getState().participants)).toEqual([OWNER, GUEST]);

  guestRoom.dispatch({ type: "JOIN" });
  ownerRoom.flush();

  expect(ownerRoom.getState().snapshot?.state.guestId).toBe(GUEST);
  expect(guestRoom.getState().seat).toBe(2);
  expect(guestRoom.getState().isSeated).toBe(true);
});

  test("owner flushes lobby actions on its own tick", () => {
  vi.useFakeTimers();
  try {
    const { ownerRoom, guestRoom } = createPair();

    guestRoom.dispatch({ type: "JOIN" });
    vi.advanceTimersByTime(200);

    expect(ownerRoom.getState().snapshot?.state.guestId).toBe(GUEST);
    expect(guestRoom.getState().seat).toBe(2);
    expect(guestRoom.getState().isSeated).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});

test("spectator cannot dispatch seat actions through the room manager", () => {
    const { network, ownerHost, ownerRoom, guestRoom } = createPair();
    ownerHost.setParticipants([
      { id: GUEST, role: "GUEST" },
      { id: SPECTATOR, role: "GUEST" },
    ]);
    startMatch(ownerRoom, guestRoom);

    const spectatorHost = new FakeHostSource(
      network,
      { id: SPECTATOR, role: "GUEST" },
      [
        { id: OWNER, role: "OWNER" },
        { id: GUEST, role: "GUEST" },
      ],
    );
    network.add(spectatorHost);
    const spectatorRoom = createPianoTapRoomManager({ host: spectatorHost });

    expect(spectatorRoom.getState().isSeated).toBe(false);

    const before = ownerRoom.getState().snapshot;
    spectatorRoom.dispatch({ type: "READY" });
    spectatorRoom.dispatch({
      type: "TAP",
      col: 0,
      targetIndex: before!.state.nextIndex,
    });
    spectatorRoom.dispatch({ type: "START" });
    ownerRoom.flush();

    expect(ownerRoom.getState().snapshot).toBe(before);
  });
});
