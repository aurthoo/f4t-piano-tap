import {
  advancePianoTapMultiplayer,
  createPianoTapMultiplayerState,
  isPianoTapMultiplayerAction,
  isPianoTapMultiplayerState,
  reducePianoTapMultiplayerState,
  resolvePianoTapBatch,
  validatePianoTapMultiplayerAction,
  type PlayerId,
  type PianoTapMultiplayerAction,
  type PianoTapMultiplayerState,
} from "../utils/pianoTapMultiplayer";
import {
  createAuthoritativeSession,
  type AuthoritativeSession,
} from "./authoritativeSession";
import {
  createFree4TalkTransport,
  type GameTransport,
  type MultiplayerDiagnostic,
  type SessionSnapshot,
} from "./envelope";
import {
  createRoomBootstrapRequest,
  createRoomBootstrapResponse,
  createRoomSessionId,
  parseRoomBootstrapRequest,
  parseRoomBootstrapResponse,
  PIANO_TAP_GAME_ID,
  PIANO_TAP_ROOM_BOOTSTRAP_KIND,
  type RoomBootstrapRequest,
} from "./roomBootstrap";

export interface HostParticipant {
  readonly id: string;
  readonly role: "OWNER" | "GUEST";
}

export interface HostSnapshot {
  readonly connected: boolean;
  readonly ready: boolean;
  readonly me: HostParticipant | null;
  readonly participants: readonly HostParticipant[];
  readonly displayMode: "NORMAL" | "MINIMIZED" | null;
}

export interface HostSource {
  getSnapshot(): HostSnapshot;
  subscribe(listener: () => void): () => void;
  sendTcpMessage(to: string | readonly string[], data: unknown): boolean;
  sendUdpMessage(to: string | readonly string[], data: unknown): boolean;
  subscribeMessages(
    handler: (event: { from: string; data: unknown }) => void,
  ): () => void;
}

export type RoomStatus =
  | "connecting"
  | "synchronizing"
  | "lobby"
  | "playing"
  | "paused"
  | "finished"
  | "host-lost"
  | "error";

export interface PianoTapRoomState {
  readonly status: RoomStatus;
  readonly snapshot: SessionSnapshot<PianoTapMultiplayerState> | null;
  readonly local: HostParticipant | null;
  readonly participants: readonly HostParticipant[];
  readonly isOwner: boolean;
  readonly seat: 1 | 2 | null;
  readonly isSeated: boolean;
  readonly error: string | null;
  readonly sessionId: string | null;
}

export interface PianoTapRoomManager {
  getState(): PianoTapRoomState;
  getSnapshot(): SessionSnapshot<PianoTapMultiplayerState> | null;
  dispatch(action: PianoTapMultiplayerAction): void;
  queueLocalAction(action: PianoTapMultiplayerAction): void;
  flush(): void;
  retry(): void;
  dispose(): void;
  subscribe(listener: () => void): () => void;
  subscribeStatus(listener: (status: RoomStatus) => void): () => void;
  subscribeSnapshot(
    listener: (snapshot: SessionSnapshot<PianoTapMultiplayerState> | null) => void,
  ): () => void;
  subscribeUi(listener: () => void): () => void;
  getUiState(): PianoTapRoomState;
}

export interface PianoTapRoomManagerOptions {
  readonly host: HostSource;
  readonly now?: () => number;
  readonly onDiagnostic?: (diagnostic: MultiplayerDiagnostic) => void;
}

type RoomSession = AuthoritativeSession<
  PianoTapMultiplayerState,
  PianoTapMultiplayerAction
>;

function buildRoster(
  local: HostParticipant | null,
  remote: readonly HostParticipant[],
): HostParticipant[] {
  const roster = new Map<string, HostParticipant>();
  if (local) roster.set(local.id, local);
  for (const participant of remote) {
    if (!roster.has(participant.id)) roster.set(participant.id, participant);
  }
  return [...roster.values()];
}

function reducePianoTapRoomBatch(
  state: PianoTapMultiplayerState,
  actions: readonly { action: PianoTapMultiplayerAction; senderId: PlayerId }[],
  nowMs: number,
): PianoTapMultiplayerState {
  const taps = actions.filter(
    (entry): entry is {
      action: Extract<PianoTapMultiplayerAction, { type: "TAP" }>;
      senderId: PlayerId;
    } => entry.action.type === "TAP",
  );
  const others = actions.filter((entry) => entry.action.type !== "TAP");

  let next = state;
  if (taps.length > 0) {
    next = resolvePianoTapBatch(next, taps, nowMs);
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

export function createPianoTapRoomManager(
  options: PianoTapRoomManagerOptions,
): PianoTapRoomManager {
  const { host } = options;
  const now = options.now ?? (() => Date.now());
  const listeners = new Set<() => void>();
  const statusListeners = new Set<(status: RoomStatus) => void>();

  let state: PianoTapRoomState = {
    status: "connecting",
    snapshot: null,
    local: null,
    participants: [],
    isOwner: false,
    seat: null,
    isSeated: false,
    error: null,
    sessionId: null,
  };

  let roster: HostParticipant[] = [];

  function ensureRosterParticipant(
    id: string,
    role: "OWNER" | "GUEST",
  ): void {
    if (roster.some((participant) => participant.id === id)) return;
    roster = [...roster, { id, role }];
    patch({ participants: roster });
  }
  let ownerId: string | null = null;
  let ownerSession: RoomSession | null = null;
  let guestSession: RoomSession | null = null;
  let bootstrapRequestId: string | null = null;
  let bootstrapAttempts = 0;
  let bootstrapTimer: ReturnType<typeof setInterval> | null = null;
  let simulationTimer: ReturnType<typeof setInterval> | null = null;
  let lastFrameMs = 0;
  let lastPublishMs = 0;
  let unsubscribeHost: (() => void) | null = null;
  let unsubscribeMessages: (() => void) | null = null;
  let disposed = false;

  const snapshotListeners = new Set<
    (snapshot: SessionSnapshot<PianoTapMultiplayerState> | null) => void
  >();
  const uiListeners = new Set<() => void>();
  let uiState: PianoTapRoomState = state;
  let uiSignature = "";
  let lastNotifiedSnapshot: SessionSnapshot<PianoTapMultiplayerState> | null =
    state.snapshot;

  function snapshotUiSignature(
    snapshot: SessionSnapshot<PianoTapMultiplayerState> | null,
  ): string {
    if (!snapshot) return "none";
    const s = snapshot.state;
    return [
      s.phase,
      s.pauseReason ?? "",
      s.result?.winnerId ?? "",
      s.result?.reason ?? "",
      ...s.players.map(
        (player) =>
          `${player.id ?? "-"}:${player.score}:${player.ready ? 1 : 0}:${player.alive ? 1 : 0}:${player.endReason ?? ""}`,
      ),
    ].join("|");
  }

  function recomputeUi() {
    const signature = [
      state.status,
      state.local?.id ?? "",
      state.participants.map((participant) => `${participant.id}:${participant.role}`).join("|"),
      state.isOwner ? 1 : 0,
      state.seat ?? 0,
      state.isSeated ? 1 : 0,
      state.error ?? "",
      state.sessionId ?? "",
      snapshotUiSignature(state.snapshot),
    ].join("|");
    if (signature === uiSignature) return;
    uiSignature = signature;
    uiState = state;
    uiListeners.forEach((listener) => listener());
  }

  const patch = (next: Partial<PianoTapRoomState>) => {
    state = { ...state, ...next };
    if (
      Object.prototype.hasOwnProperty.call(next, "snapshot") &&
      next.snapshot !== lastNotifiedSnapshot
    ) {
      lastNotifiedSnapshot = next.snapshot ?? null;
      snapshotListeners.forEach((listener) => listener(lastNotifiedSnapshot));
    }
    recomputeUi();
  };

  const setStatus = (status: RoomStatus) => {
    if (state.status === status) return;
    patch({ status });
    statusListeners.forEach((listener) => listener(status));
  };

  const clearBootstrapTimer = () => {
    if (bootstrapTimer !== null) {
      clearInterval(bootstrapTimer);
      bootstrapTimer = null;
    }
  };

  const createTransport = (localPlayerId: string): GameTransport =>
    createFree4TalkTransport({
      bridge: {
        sendTcpMessage: (to, data) => host.sendTcpMessage(to, data),
        sendUdpMessage: (to, data) => host.sendUdpMessage(to, data),
        subscribe: (handler) => host.subscribeMessages(handler),
      },
      localPlayerId,
      getRecipients: () =>
        roster.filter((participant) => participant.id !== localPlayerId).map(
          (participant) => participant.id,
        ),
      onDiagnostic: options.onDiagnostic,
    });

  const syncFromSession = () => {
    if (disposed) return;
    const session = ownerSession ?? guestSession;
    if (!session) return;

    if (!session.isSynchronized()) {
      patch({
        snapshot: null,
        sessionId: session.getSnapshot().sessionId,
        status:
          state.local && state.local.id !== ownerId
            ? "synchronizing"
            : "connecting",
      });
      return;
    }

    const snapshot = session.getSnapshot();
    const local = state.local;
    const seat =
      snapshot.state.players[0].id === local?.id
        ? 1
        : snapshot.state.players[1].id === local?.id
          ? 2
          : null;

    patch({
      snapshot,
      sessionId: snapshot.sessionId,
      isOwner: local?.id === snapshot.ownerId,
      seat,
      isSeated: seat !== null,
      status: snapshot.state.phase,
      error: null,
    });
  };

  const teardownSessions = () => {
    ownerSession?.dispose();
    guestSession?.dispose();
    ownerSession = null;
    guestSession = null;
    clearBootstrapTimer();
    bootstrapRequestId = null;
    bootstrapAttempts = 0;
    patch({
      snapshot: null,
      sessionId: null,
      isOwner: false,
      seat: null,
      isSeated: false,
    });
  };

  const startSimulation = () => {
    if (simulationTimer !== null) return;
    lastFrameMs = now();
    lastPublishMs = now();
    simulationTimer = setInterval(() => {
      if (disposed) return;
      if (!ownerSession) {
        lastFrameMs = now();
        return;
      }

      const before = ownerSession.getSnapshot();
      ownerSession.flushActions();
      const after = ownerSession.getSnapshot();
      const nowMs = now();
      const dt = Math.min((nowMs - lastFrameMs) / (1000 / 60), 2.5);
      lastFrameMs = nowMs;

      if (after.state.phase === "playing") {
        const next = advancePianoTapMultiplayer(after.state, dt, nowMs);
        const shouldPublish =
          after !== before ||
          nowMs - lastPublishMs >= 16 ||
          next.phase === "finished";
        if (shouldPublish) {
          ownerSession.publishState(next === after.state ? after.state : next);
          lastPublishMs = nowMs;
        }
        return;
      }

      // Lobby/paused transitions still need to publish queued actions
      // (JOIN, READY, START) instead of waiting for the next round.
      if (after !== before) {
        ownerSession.publishState(after.state);
        lastPublishMs = nowMs;
      }
    }, 1000 / 60);
  };

  const startOwnerSession = (ownerIdValue: string) => {
    const sessionIdValue = createRoomSessionId(PIANO_TAP_GAME_ID, ownerIdValue);
    const session = createAuthoritativeSession({
      initialSnapshot: {
        sessionId: sessionIdValue,
        revision: 0,
        ownerId: ownerIdValue,
        state: createPianoTapMultiplayerState(ownerIdValue),
      },
      localPlayerId: ownerIdValue,
      transport: createTransport(ownerIdValue),
      isAction: isPianoTapMultiplayerAction,
      isState: isPianoTapMultiplayerState,
      validateAction: validatePianoTapMultiplayerAction,
      reduce: reducePianoTapMultiplayerState,
      reduceBatch: reducePianoTapRoomBatch,
      isAuthorizedParticipant: (_current, senderId) =>
        roster.some((participant) => participant.id === senderId),
      batchActions: true,
      now,
      onDiagnostic: options.onDiagnostic,
    });

    ownerSession = session;
    lastFrameMs = now();
    lastPublishMs = now();
    patch({
      snapshot: null,
      sessionId: sessionIdValue,
      isOwner: true,
      seat: null,
      isSeated: false,
      error: null,
    });
    setStatus("lobby");
    session.subscribe(() => syncFromSession());
    startSimulation();
    syncFromSession();
  };

  const sendBootstrapRequest = (ownerIdValue: string) => {
    if (!bootstrapRequestId || !state.local) return;
    const request: RoomBootstrapRequest = createRoomBootstrapRequest(
      PIANO_TAP_GAME_ID,
      bootstrapRequestId,
      ownerIdValue,
      state.local.id,
    );
    host.sendTcpMessage(ownerIdValue, request);
  };

  const scheduleBootstrapRetry = () => {
    clearBootstrapTimer();
    bootstrapTimer = setInterval(() => {
      if (disposed || !bootstrapRequestId || !ownerId) return;
      bootstrapAttempts += 1;
      if (bootstrapAttempts > 5) {
        clearBootstrapTimer();
        bootstrapRequestId = null;
        setStatus("error");
        patch({ error: "Timed out waiting for the room host." });
        return;
      }
      sendBootstrapRequest(ownerId);
    }, 2_000);
  };

  const startGuestBootstrap = (ownerIdValue: string) => {
    if (!state.local) return;
    bootstrapRequestId = `bootstrap-${now()}-${Math.random().toString(36).slice(2)}`;
    bootstrapAttempts = 0;
    setStatus("synchronizing");
    sendBootstrapRequest(ownerIdValue);
    scheduleBootstrapRetry();
  };

  const startGuestSession = (sessionIdValue: string) => {
    if (!state.local || !ownerId) return;
    clearBootstrapTimer();
    bootstrapRequestId = null;
    bootstrapAttempts = 0;

    const session = createAuthoritativeSession({
      initialSnapshot: {
        sessionId: sessionIdValue,
        revision: 0,
        ownerId,
        state: createPianoTapMultiplayerState(ownerId),
      },
      localPlayerId: state.local.id,
      transport: createTransport(state.local.id),
      isAction: isPianoTapMultiplayerAction,
      isState: isPianoTapMultiplayerState,
      validateAction: validatePianoTapMultiplayerAction,
      reduce: reducePianoTapMultiplayerState,
      isAuthorizedParticipant: (_current, senderId) =>
        roster.some((participant) => participant.id === senderId),
      now,
      onDiagnostic: options.onDiagnostic,
    });

    guestSession = session;
    patch({
      snapshot: null,
      sessionId: sessionIdValue,
      isOwner: false,
      seat: null,
      isSeated: false,
      error: null,
    });
    setStatus("synchronizing");
    session.subscribe(() => syncFromSession());
    session.requestSnapshot();
    syncFromSession();
  };

  const handleRosterChanges = () => {
    if (!ownerSession) return;
    const snapshot = ownerSession.getSnapshot();
    const currentState = snapshot.state;
    const present = new Set(roster.map((participant) => participant.id));

    for (let index = 0; index < currentState.players.length; index += 1) {
      const seat = currentState.players[index];
      if (!seat.id || present.has(seat.id)) continue;
      if (seat.alive) {
        ownerSession.dispatch({ type: "PLAYER_LEFT", playerId: seat.id });
      }
    }

    if (
      currentState.phase === "paused" &&
      (currentState.pauseReason === "opponent-left" ||
        currentState.pauseReason === "player-left")
    ) {
      for (const seat of currentState.players) {
        if (
          seat.id &&
          !seat.alive &&
          seat.endReason === "left" &&
          present.has(seat.id)
        ) {
          ownerSession.dispatch({ type: "RESUME_PLAYER", playerId: seat.id });
        }
      }
    }
  };

  const handleDisplayMode = (hostSnapshot: HostSnapshot) => {
    if (!ownerSession || state.local?.id !== ownerId) return;
    const snapshot = ownerSession.getSnapshot();

    if (
      hostSnapshot.displayMode === "MINIMIZED" &&
      snapshot.state.phase === "playing"
    ) {
      ownerSession.dispatch({ type: "PAUSE" });
      return;
    }

    if (
      hostSnapshot.displayMode === "NORMAL" &&
      snapshot.state.phase === "paused" &&
      snapshot.state.pauseReason === "host-minimized"
    ) {
      const bothAlive = snapshot.state.players.every(
        (player) => player.id !== null && player.alive,
      );
      if (bothAlive) ownerSession.dispatch({ type: "RESUME" });
    }
  };

  const handleMessage = (event: { from: string; data: unknown }) => {
    if (disposed) return;
    if (ownerSession && state.local?.id === ownerId) {
      const request = parseRoomBootstrapRequest(
        event.data,
        PIANO_TAP_GAME_ID,
        ownerId,
      );
      if (request) {
        if (request.guestId !== event.from) return;
        ensureRosterParticipant(event.from, "GUEST");
        const sessionIdValue = ownerSession.getSnapshot().sessionId;
        const response = createRoomBootstrapResponse(
          {
            kind: PIANO_TAP_ROOM_BOOTSTRAP_KIND,
            type: "REQUEST",
            requestId: request.requestId,
            ownerId: ownerId,
            guestId: event.from,
          },
          sessionIdValue,
        );
        host.sendTcpMessage(event.from, response);
      }
      return;
    }

    if (guestSession) return;
    if (!bootstrapRequestId || !state.local || !ownerId) return;

    const response = parseRoomBootstrapResponse(
      event.data,
      PIANO_TAP_GAME_ID,
      bootstrapRequestId,
      ownerId,
      state.local.id,
    );
    if (response) startGuestSession(response.sessionId);
  };

  const syncFromHost = () => {
    if (disposed) return;
    const hostSnapshot = host.getSnapshot();
    const local = hostSnapshot.me;
    const nextRoster = buildRoster(local, hostSnapshot.participants);
    const owners = nextRoster.filter((participant) => participant.role === "OWNER");
    const currentOwnerId = owners[0]?.id ?? null;

    if (local) {
      roster = nextRoster;
      patch({ local, participants: nextRoster, error: null });
    }

    if (!local || !hostSnapshot.connected || !hostSnapshot.ready) {
      if (ownerSession || guestSession || bootstrapRequestId) {
        teardownSessions();
      }
      setStatus("connecting");
      return;
    }

    if (owners.length === 0) {
      setStatus("host-lost");
      teardownSessions();
      return;
    }

    if (owners.length > 1) {
      setStatus("error");
      patch({ error: "Multiple OWNER participants were found." });
      teardownSessions();
      return;
    }

    const identityChanged =
      !ownerId ||
      ownerId !== currentOwnerId ||
      state.local?.id !== local?.id;

    if (identityChanged) {
      teardownSessions();
      ownerId = currentOwnerId;
      if (local.id === currentOwnerId) startOwnerSession(currentOwnerId);
      else startGuestBootstrap(currentOwnerId);
      return;
    }

    if (local.id === currentOwnerId) {
      if (!ownerSession) startOwnerSession(currentOwnerId);
      handleRosterChanges();
      handleDisplayMode(hostSnapshot);
    } else if (!guestSession && !bootstrapRequestId) {
      startGuestBootstrap(currentOwnerId);
    }

    syncFromSession();
  };

  unsubscribeHost = host.subscribe(syncFromHost);
  unsubscribeMessages = host.subscribeMessages(handleMessage);
  syncFromHost();

  const dispatch = (action: PianoTapMultiplayerAction) => {
    if (disposed) return;
    if (state.local?.id === ownerId && action.type === "TAP") {
      ownerSession?.queueAction(action);
      return;
    }
    (ownerSession ?? guestSession)?.dispatch(action);
  };

  const queueLocalAction = (action: PianoTapMultiplayerAction) => {
    if (state.local?.id === ownerId) ownerSession?.queueAction(action);
    else (ownerSession ?? guestSession)?.dispatch(action);
  };

  const flush = () => {
    ownerSession?.flushActions();
  };

  const retry = () => {
    if (disposed) return;
    if (guestSession) {
      if (!guestSession.isSynchronized()) guestSession.requestSnapshot();
      return;
    }
    if (ownerSession) {
      ownerSession.requestSnapshot();
      return;
    }
    if (ownerId && state.local) startGuestBootstrap(ownerId);
  };

  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  const subscribeStatus = (listener: (status: RoomStatus) => void) => {
    statusListeners.add(listener);
    return () => {
      statusListeners.delete(listener);
    };
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    clearBootstrapTimer();
    if (simulationTimer !== null) clearInterval(simulationTimer);
    simulationTimer = null;
    ownerSession?.dispose();
    guestSession?.dispose();
    ownerSession = null;
    guestSession = null;
    unsubscribeHost?.();
    unsubscribeMessages?.();
    unsubscribeHost = null;
    unsubscribeMessages = null;
    listeners.clear();
    statusListeners.clear();
  };

  return {
    getState: () => state,
    getSnapshot: () => ownerSession?.getSnapshot() ?? guestSession?.getSnapshot() ?? null,
    dispatch,
    queueLocalAction,
    flush,
    retry,
    dispose,
    subscribe,
    subscribeStatus,
    subscribeSnapshot: (listener) => {
      snapshotListeners.add(listener);
      return () => {
        snapshotListeners.delete(listener);
      };
    },
    subscribeUi: (listener) => {
      uiListeners.add(listener);
      return () => {
        uiListeners.delete(listener);
      };
    },
    getUiState: () => uiState,
  };
}
