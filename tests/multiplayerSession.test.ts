import { describe, expect, test } from "vitest";
import {
  createFree4TalkTransport,
  parseIncomingEnvelope,
  type Free4TalkTransportBridge,
} from "../src/multiplayer/envelope";
import { createAuthoritativeSession } from "../src/multiplayer/authoritativeSession";
import {
  createRoomBootstrapRequest,
  createRoomBootstrapResponse,
  createRoomSessionId,
  parseRoomBootstrapRequest,
  parseRoomBootstrapResponse,
  PIANO_TAP_GAME_ID,
} from "../src/multiplayer/roomBootstrap";
import {
  createPianoTapMultiplayerState,
  isPianoTapMultiplayerAction,
  isPianoTapMultiplayerState,
  reducePianoTapMultiplayerState,
  resolvePianoTapBatch,
  validatePianoTapMultiplayerAction,
  type PianoTapMultiplayerAction,
  type PianoTapMultiplayerState,
} from "../src/utils/pianoTapMultiplayer";
import type {
  GameEnvelope,
  SessionSnapshot,
} from "../src/multiplayer/envelope";

const OWNER = "owner-1";
const GUEST = "guest-2";
const SESSION_ID = `piano-tap:${encodeURIComponent(OWNER)}:test-session`;

class FakeBridge implements Free4TalkTransportBridge {
  private handlers = new Set<(event: { from: string; data: unknown }) => void>();
  readonly sent: { to: string[]; data: unknown }[] = [];

  constructor(
    private readonly network: FakeNetwork,
    readonly id: string,
  ) {}

  sendTcpMessage(to: string | readonly string[], data: unknown): boolean {
    const recipients = Array.isArray(to) ? [...to] : [to];
    this.sent.push({ to: recipients, data });
    this.network.send(this.id, recipients, data);
    return true;
  }

  sendUdpMessage(to: string | readonly string[], data: unknown): boolean {
    return this.sendTcpMessage(to, data);
  }

  subscribe(handler: (event: { from: string; data: unknown }) => void): () => void {
    this.handlers.add(handler);
    return () => {
      this.handlers.delete(handler);
    };
  }

  receive(from: string, data: unknown): void {
    this.handlers.forEach((handler) => handler({ from, data }));
  }
}

class FakeNetwork {
  readonly bridges = new Map<string, FakeBridge>();

  add(id: string): FakeBridge {
    const bridge = new FakeBridge(this, id);
    this.bridges.set(id, bridge);
    return bridge;
  }

  send(from: string, to: readonly string[], data: unknown): void {
    for (const recipient of new Set(to)) {
      this.bridges.get(recipient)?.receive(from, data);
    }
  }
}

function makeEnvelope(
  senderId: string,
  sequence: number,
  type: string,
  payload: unknown,
  sessionId = SESSION_ID,
): GameEnvelope {
  return {
    protocolVersion: 1,
    sessionId,
    messageId: `${senderId}:${sequence}`,
    sequence,
    senderId,
    type,
    payload,
    sentAt: 0,
  };
}

function makeSnapshot(
  revision: number,
  state: PianoTapMultiplayerState,
): SessionSnapshot<PianoTapMultiplayerState> {
  return {
    sessionId: SESSION_ID,
    revision,
    ownerId: OWNER,
    state,
  };
}

function reduceBatch(
  state: PianoTapMultiplayerState,
  actions: readonly { action: PianoTapMultiplayerAction; senderId: string }[],
  nowMs: number,
): PianoTapMultiplayerState {
  const taps = actions.filter(
    (entry): entry is { action: Extract<PianoTapMultiplayerAction, { type: "TAP" }>; senderId: string } =>
      entry.action.type === "TAP",
  );
  const others = actions.filter(
    (entry) => entry.action.type !== "TAP",
  );
  let next = state;
  if (taps.length > 0) {
    next = resolvePianoTapBatch(
      next,
      taps.map((entry) => ({
        senderId: entry.senderId,
        action: entry.action,
      })),
      nowMs,
    );
  }
  for (const entry of others) {
    next = reducePianoTapMultiplayerState(
      next,
      entry.action,
      entry.senderId,
      nowMs,
    );
  }
  return next;
}

function createPair(network: FakeNetwork) {
  const ownerBridge = network.add(OWNER);
  const guestBridge = network.add(GUEST);
  const ownerTransport = createFree4TalkTransport({
    bridge: ownerBridge,
    localPlayerId: OWNER,
    getRecipients: () => [GUEST],
  });
  const guestTransport = createFree4TalkTransport({
    bridge: guestBridge,
    localPlayerId: GUEST,
    getRecipients: () => [OWNER],
  });

  const common = {
    isAction: isPianoTapMultiplayerAction,
    isState: isPianoTapMultiplayerState,
    validateAction: validatePianoTapMultiplayerAction,
    reduce: reducePianoTapMultiplayerState,
    reduceBatch,
    isAuthorizedParticipant: (_state: PianoTapMultiplayerState, senderId: string) =>
      senderId === OWNER || senderId === GUEST,
  };

  const owner = createAuthoritativeSession<PianoTapMultiplayerState, PianoTapMultiplayerAction>({
    ...common,
    initialSnapshot: makeSnapshot(0, createPianoTapMultiplayerState(OWNER)),
    localPlayerId: OWNER,
    transport: ownerTransport,
    batchActions: true,
  });

  const guest = createAuthoritativeSession<PianoTapMultiplayerState, PianoTapMultiplayerAction>({
    ...common,
    initialSnapshot: makeSnapshot(0, createPianoTapMultiplayerState(OWNER)),
    localPlayerId: GUEST,
    transport: guestTransport,
  });

  return { owner, guest, ownerTransport, guestTransport, ownerBridge, guestBridge };
}

describe("envelope parsing", () => {
  test("uses the authenticated sender and ignores a payload sender id", () => {
    const envelope = makeEnvelope("fake", 3, "SESSION_ACTION", {
      type: "READY",
    });
    const parsed = parseIncomingEnvelope(envelope, GUEST);
    expect(parsed).not.toBeNull();
    expect(parsed?.senderId).toBe(GUEST);
  });

  test("rejects malformed envelopes", () => {
    expect(parseIncomingEnvelope(null, GUEST)).toBeNull();
    expect(
      parseIncomingEnvelope({ ...makeEnvelope(GUEST, 1, "SESSION_ACTION", {}), protocolVersion: 2 }, GUEST),
    ).toBeNull();
    expect(
      parseIncomingEnvelope({ ...makeEnvelope(GUEST, 1, "SESSION_ACTION", {}), sequence: -1 }, GUEST),
    ).toBeNull();
    expect(
      parseIncomingEnvelope({ ...makeEnvelope(GUEST, 1, "SESSION_ACTION", {}), sentAt: Number.NaN }, GUEST),
    ).toBeNull();
  });
});

describe("authoritative session", () => {
  test("guest requests a snapshot and the owner replies", () => {
    const network = new FakeNetwork();
    const { owner, guest } = createPair(network);

    expect(owner.isSynchronized()).toBe(true);
    expect(guest.isSynchronized()).toBe(false);
    expect(guest.requestSnapshot()).toBe(true);
    expect(guest.isSynchronized()).toBe(true);
    expect(guest.getSnapshot().revision).toBe(0);
    expect(guest.getSnapshot().state.phase).toBe("lobby");
    expect(owner.getSnapshot().revision).toBe(0);
  });

  test("guest join is applied by the owner and reaches the guest", () => {
    const network = new FakeNetwork();
    const { owner, guest } = createPair(network);
    guest.requestSnapshot();

    guest.dispatch({ type: "JOIN" });
    owner.flushActions();

    expect(owner.getSnapshot().state.guestId).toBe(GUEST);
    expect(owner.getSnapshot().revision).toBe(1);
    expect(guest.getSnapshot().revision).toBe(1);
    expect(guest.getSnapshot().state.guestId).toBe(GUEST);
  });

  test("guest cannot start before both players are ready", () => {
    const network = new FakeNetwork();
    const { owner, guest } = createPair(network);
    guest.requestSnapshot();

    guest.dispatch({ type: "JOIN" });
    owner.flushActions();
    owner.dispatch({ type: "READY" });
    guest.dispatch({ type: "READY" });
    owner.flushActions();
    guest.dispatch({ type: "READY" });
    owner.flushActions();

    // Guest still cannot start; owner must start.
    guest.dispatch({ type: "START" });
    owner.flushActions();
    expect(owner.getSnapshot().state.phase).toBe("lobby");

    owner.dispatch({ type: "START" });
    expect(owner.getSnapshot().state.phase).toBe("playing");
    expect(guest.getSnapshot().state.phase).toBe("playing");
  });

  test("two taps on one tile in one batch both score and advance once", () => {
    const network = new FakeNetwork();
    const { owner, guest } = createPair(network);
    guest.requestSnapshot();
    guest.dispatch({ type: "JOIN" });
    owner.flushActions();
    owner.dispatch({ type: "READY" });
    guest.dispatch({ type: "READY" });
    owner.flushActions();
    guest.dispatch({ type: "READY" });
    owner.flushActions();
    owner.dispatch({ type: "START" });

    const snapshot = owner.getSnapshot();
    const col = snapshot.state.tiles[snapshot.state.nextIndex].col;
    const targetIndex = snapshot.state.nextIndex;

    owner.queueAction({ type: "TAP", col, targetIndex });
    guest.dispatch({ type: "TAP", col, targetIndex });
    owner.flushActions();

    expect(owner.getSnapshot().state.players[0].score).toBe(1);
    expect(owner.getSnapshot().state.players[1].score).toBe(1);
    expect(owner.getSnapshot().state.nextIndex).toBe(targetIndex + 1);
    expect(guest.getSnapshot().state.players[0].score).toBe(1);
    expect(guest.getSnapshot().state.players[1].score).toBe(1);
    expect(guest.getSnapshot().state.nextIndex).toBe(targetIndex + 1);
  });

  test("stale guest tap is ignored without changing the owner revision", () => {
    const network = new FakeNetwork();
    const { owner, guest } = createPair(network);
    guest.requestSnapshot();
    guest.dispatch({ type: "JOIN" });
    owner.flushActions();
    owner.dispatch({ type: "READY" });
    guest.dispatch({ type: "READY" });
    owner.flushActions();
    guest.dispatch({ type: "READY" });
    owner.flushActions();
    owner.dispatch({ type: "START" });

    const before = owner.getSnapshot();
    const col = before.state.tiles[before.state.nextIndex].col;
    guest.dispatch({ type: "TAP", col, targetIndex: before.state.nextIndex + 1 });
    owner.flushActions();

    expect(owner.getSnapshot().revision).toBe(before.revision);
    expect(owner.getSnapshot().state.players[1].score).toBe(0);
  });

  test("wrong guest tap eliminates the guest and reaches the owner", () => {
    const network = new FakeNetwork();
    const { owner, guest } = createPair(network);
    guest.requestSnapshot();
    guest.dispatch({ type: "JOIN" });
    owner.flushActions();
    owner.dispatch({ type: "READY" });
    guest.dispatch({ type: "READY" });
    owner.flushActions();
    guest.dispatch({ type: "READY" });
    owner.flushActions();
    owner.dispatch({ type: "START" });

    const snapshot = owner.getSnapshot();
    const col = snapshot.state.tiles[snapshot.state.nextIndex].col;
    const wrongCol = (col + 1) % 4;

    guest.dispatch({ type: "TAP", col: wrongCol, targetIndex: snapshot.state.nextIndex });
    owner.flushActions();

    expect(owner.getSnapshot().state.phase).toBe("finished");
    expect(owner.getSnapshot().state.players[1].alive).toBe(false);
    expect(owner.getSnapshot().state.players[1].endReason).toBe("wrong");
    expect(guest.getSnapshot().state.phase).toBe("finished");
  });

  test("guest action with a stale sequence is ignored", () => {
    const network = new FakeNetwork();
    const { owner, guest, ownerBridge } = createPair(network);
    guest.requestSnapshot();
    guest.dispatch({ type: "JOIN" });
    owner.flushActions();

    const before = owner.getSnapshot();
    const envelope = makeEnvelope(GUEST, 0, "SESSION_ACTION", {
      type: "START",
    });
    ownerBridge.receive(GUEST, envelope);
    owner.flushActions();

    expect(owner.getSnapshot().revision).toBe(before.revision);
    expect(owner.getSnapshot().state.phase).toBe("lobby");
  });

  test("stale owner snapshot is ignored by the guest", () => {
    const network = new FakeNetwork();
    const { owner, guest, guestBridge } = createPair(network);
    guest.requestSnapshot();
    guest.dispatch({ type: "JOIN" });
    owner.flushActions();

    const before = guest.getSnapshot();
    const staleState = before.state;
    const envelope = makeEnvelope(
      OWNER,
      99_999,
      "SESSION_SNAPSHOT",
      makeSnapshot(0, staleState),
    );
    guestBridge.receive(OWNER, envelope);

    expect(guest.getSnapshot().revision).toBe(before.revision);
    expect(guest.getSnapshot().state).toBe(before.state);
  });

  test("owner publishState reaches the guest", () => {
    const network = new FakeNetwork();
    const { owner, guest } = createPair(network);
    guest.requestSnapshot();
    guest.dispatch({ type: "JOIN" });
    owner.flushActions();
    owner.dispatch({ type: "READY" });
    guest.dispatch({ type: "READY" });
    owner.flushActions();
    guest.dispatch({ type: "READY" });
    owner.flushActions();
    owner.dispatch({ type: "START" });

    const current = owner.getSnapshot().state;
    const nextState: PianoTapMultiplayerState = {
      ...current,
      scroll: current.scroll + 10,
    };
    expect(owner.publishState(nextState)).toBe(true);
    expect(guest.getSnapshot().revision).toBe(owner.getSnapshot().revision);
    expect(guest.getSnapshot().state.scroll).toBe(current.scroll + 10);
  });
});

describe("room bootstrap", () => {
  test("request and response round-trip", () => {
    const request = createRoomBootstrapRequest(
      PIANO_TAP_GAME_ID,
      "request-1",
      OWNER,
      GUEST,
    );
    const sessionId = createRoomSessionId(PIANO_TAP_GAME_ID, OWNER);
    const response = createRoomBootstrapResponse(request, sessionId);

    expect(parseRoomBootstrapRequest(request, PIANO_TAP_GAME_ID, OWNER)).toEqual({
      requestId: "request-1",
      guestId: GUEST,
    });
    expect(
      parseRoomBootstrapResponse(
        response,
        PIANO_TAP_GAME_ID,
        "request-1",
        OWNER,
        GUEST,
      ),
    ).toEqual({
      kind: request.kind,
      requestId: "request-1",
      ownerId: OWNER,
      guestId: GUEST,
      sessionId,
    });
  });

  test("bootstrap rejects mismatched or forged identities", () => {
    const request = createRoomBootstrapRequest(
      PIANO_TAP_GAME_ID,
      "request-1",
      OWNER,
      GUEST,
    );
    const sessionId = createRoomSessionId(PIANO_TAP_GAME_ID, OWNER);
    const response = createRoomBootstrapResponse(request, sessionId);

    expect(
      parseRoomBootstrapResponse(
        response,
        PIANO_TAP_GAME_ID,
        "request-2",
        OWNER,
        GUEST,
      ),
    ).toBeNull();
    expect(
      parseRoomBootstrapResponse(
        response,
        PIANO_TAP_GAME_ID,
        "request-1",
        "other-owner",
        GUEST,
      ),
    ).toBeNull();
    expect(
      parseRoomBootstrapResponse(
        response,
        PIANO_TAP_GAME_ID,
        "request-1",
        OWNER,
        "other-guest",
      ),
    ).toBeNull();
    expect(
      parseRoomBootstrapRequest(
        { ...request, ownerId: "other-owner" },
        PIANO_TAP_GAME_ID,
        OWNER,
      ),
    ).toBeNull();
    expect(
      parseRoomBootstrapRequest(
        { ...request, extra: true },
        PIANO_TAP_GAME_ID,
        OWNER,
      ),
    ).toBeNull();
  });

  test("session ids are prefixed and unique", () => {
    const first = createRoomSessionId(PIANO_TAP_GAME_ID, OWNER);
    const second = createRoomSessionId(PIANO_TAP_GAME_ID, OWNER);
    expect(first.startsWith(`piano-tap:${encodeURIComponent(OWNER)}:`)).toBe(true);
    expect(first).not.toBe(second);
  });
});
