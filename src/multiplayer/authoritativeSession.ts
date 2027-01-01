import type {
  GameEnvelope,
  GameTransport,
  MultiplayerDiagnostic,
  SessionSnapshot,
} from "./envelope";
import type { PlayerId } from "../utils/pianoTapMultiplayer";

const ACTION_MESSAGE = "SESSION_ACTION";
const SNAPSHOT_MESSAGE = "SESSION_SNAPSHOT";
const SNAPSHOT_REQUEST_MESSAGE = "SESSION_SNAPSHOT_REQUEST";

export interface AuthoritativeSessionOptions<TState, TAction> {
  readonly initialSnapshot: SessionSnapshot<TState>;
  readonly localPlayerId: PlayerId;
  readonly transport: GameTransport;
  readonly isAction: (value: unknown) => value is TAction;
  readonly isState: (value: unknown) => value is TState;
  readonly validateAction: (
    state: TState,
    action: TAction,
    senderId: PlayerId,
    nowMs: number,
  ) => boolean;
  readonly reduce: (
    state: TState,
    action: TAction,
    senderId: PlayerId,
    nowMs: number,
  ) => TState;
  readonly reduceBatch?: (
    state: TState,
    actions: readonly { action: TAction; senderId: PlayerId }[],
    nowMs: number,
  ) => TState;
  readonly isAuthorizedParticipant: (state: TState, senderId: PlayerId) => boolean;
  readonly now?: () => number;
  readonly snapshotRequestTimeoutMs?: number;
  readonly snapshotRequestMaxAttempts?: number;
  readonly onDiagnostic?: (diagnostic: MultiplayerDiagnostic) => void;
  readonly batchActions?: boolean;
}

export interface AuthoritativeSession<TState, TAction> {
  getSnapshot(): SessionSnapshot<TState>;
  dispatch(action: TAction): void;
  queueAction(action: TAction): void;
  flushActions(): void;
  requestSnapshot(): boolean;
  isSynchronized(): boolean;
  isSynchronizing(): boolean;
  subscribe(listener: (snapshot: SessionSnapshot<TState>) => void): () => void;
  subscribeSynchronization(
    listener: (synchronizing: boolean) => void,
  ): () => void;
  publishState(state: TState): boolean;
  dispose(): void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value);
}

function parseSnapshot<TState>(
  value: unknown,
  expectedSessionId: string,
  expectedOwnerId: PlayerId,
  isState: (value: unknown) => value is TState,
): SessionSnapshot<TState> | null {
  if (!isRecord(value)) return null;
  if (value.sessionId !== expectedSessionId) return null;
  if (value.ownerId !== expectedOwnerId) return null;
  const revision = value.revision;
  if (!isSafeInteger(revision) || revision < 0) {
    return null;
  }
  if (!Object.hasOwn(value, "state") || !isState(value.state)) return null;
  return {
    sessionId: expectedSessionId,
    revision,
    ownerId: expectedOwnerId,
    state: value.state,
  };
}

export function createAuthoritativeSession<TState, TAction>(
  options: AuthoritativeSessionOptions<TState, TAction>,
): AuthoritativeSession<TState, TAction> {
  const now = options.now ?? (() => Date.now());
  const requestTimeoutMs =
    options.snapshotRequestTimeoutMs ?? 1_500;
  const maxAttempts = options.snapshotRequestMaxAttempts ?? 5;
  const batchActions = options.batchActions ?? false;

  let snapshot = options.initialSnapshot;
  let outgoingSequence = 0;
  let hasReceivedOwnerSnapshot =
    snapshot.ownerId === options.localPlayerId;
  let awaitingSnapshot = false;
  let snapshotAttempts = 0;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;

  const listeners = new Set<(next: SessionSnapshot<TState>) => void>();
  const synchronizationListeners = new Set<
    (synchronizing: boolean) => void
  >();
  const lastSequenceBySender = new Map<PlayerId, number>();
  const queuedActions: { action: TAction; senderId: PlayerId }[] = [];
    let lastSnapshotAt = now();
    let resyncTimer: ReturnType<typeof setInterval> | null = null;

  const report = (
    code: string,
    level: MultiplayerDiagnostic["level"],
    details?: Record<string, string | number | boolean>,
  ) => options.onDiagnostic?.({ code, level, details });

  const publishSynchronization = () => {
    synchronizationListeners.forEach((listener) => listener(awaitingSnapshot));
  };

  const clearRetryTimer = () => {
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
  };

  const createEnvelope = <T>(type: string, payload: T): GameEnvelope<T> => {
    outgoingSequence += 1;
    return {
      protocolVersion: 1,
      sessionId: snapshot.sessionId,
      messageId: `${options.localPlayerId}:${outgoingSequence}`,
      sequence: outgoingSequence,
      senderId: options.localPlayerId,
      type,
      payload,
      sentAt: now(),
    };
  };

  let lastTcpSnapshotMs = 0;

  const publish = (
    next: SessionSnapshot<TState>,
    urgent = false,
  ) => {
    snapshot = next;
    lastSnapshotAt = now();
    listeners.forEach((listener) => listener(snapshot));

    // Live motion goes out over UDP as a best-effort copy; TCP carries an
    // immediate copy on discrete changes and a periodic heartbeat otherwise.
    const envelope = createEnvelope(SNAPSHOT_MESSAGE, snapshot);
    let udpSent = false;
    try {
      udpSent = options.transport.sendEphemeral(envelope);
    } catch {
      report("transport.udp_threw", "error");
    }
    if (urgent || !udpSent || now() - lastTcpSnapshotMs >= 200) {
      try {
        options.transport.sendReliable(envelope);
        lastTcpSnapshotMs = now();
      } catch {
        report("transport.publish_threw", "error");
      }
    }
  };

  const replySnapshot = (target: PlayerId) => {
    try {
      options.transport.sendReliable(
        createEnvelope(SNAPSHOT_MESSAGE, snapshot),
        [target],
      );
    } catch {
      report("transport.snapshot_reply_threw", "error");
    }
  };

  const applyAction = (action: TAction, senderId: PlayerId): boolean => {
    if (disposed || snapshot.ownerId !== options.localPlayerId) return false;
    if (!options.validateAction(snapshot.state, action, senderId, now())) {
      report("action.rejected", "warning", { senderId });
      return false;
    }
    const nextState = options.reduce(
      snapshot.state,
      action,
      senderId,
      now(),
    );
    if (nextState === snapshot.state) return false;

    publish(
      {
        sessionId: snapshot.sessionId,
        revision: snapshot.revision + 1,
        ownerId: snapshot.ownerId,
        state: nextState,
      },
      true,
    );
    return true;
  };

  const scheduleRetry = () => {
    if (disposed || !awaitingSnapshot) return;
    if (snapshotAttempts >= maxAttempts) {
      awaitingSnapshot = false;
      snapshotAttempts = 0;
      clearRetryTimer();
      publishSynchronization();
      report("snapshot.exhausted", "warning", { attempts: maxAttempts });
      return;
    }
    clearRetryTimer();
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (disposed || !awaitingSnapshot) return;
      snapshotAttempts += 1;
      const sent = options.transport.sendReliable(
        createEnvelope(SNAPSHOT_REQUEST_MESSAGE, {
          knownRevision: snapshot.revision,
        }),
        [snapshot.ownerId],
      );
      if (!sent) {
        report("snapshot.request_failed", "warning");
        scheduleRetry();
      }
    }, requestTimeoutMs);
  };

  const requestSnapshot = (): boolean => {
    if (disposed) return false;
    if (snapshot.ownerId === options.localPlayerId) {
      hasReceivedOwnerSnapshot = true;
      return true;
    }
    if (awaitingSnapshot) return true;

    awaitingSnapshot = true;
    snapshotAttempts = 1;
    publishSynchronization();

    const sent = options.transport.sendReliable(
      createEnvelope(SNAPSHOT_REQUEST_MESSAGE, {
        knownRevision: snapshot.revision,
      }),
      [snapshot.ownerId],
    );
    if (!sent) {
      awaitingSnapshot = false;
      snapshotAttempts = 0;
      publishSynchronization();
      report("snapshot.request_failed", "error");
      return false;
    }
    scheduleRetry();
    return true;
  };

  const queueAction = (action: TAction) => {
    if (disposed || !options.isAction(action)) return;
    if (snapshot.ownerId !== options.localPlayerId) return;
    queuedActions.push({ action, senderId: options.localPlayerId });
  };

  const flushActions = () => {
    if (
      disposed ||
      !batchActions ||
      snapshot.ownerId !== options.localPlayerId ||
      queuedActions.length === 0
    ) {
      return;
    }

    const actions = queuedActions.splice(0, queuedActions.length);
    const current = snapshot.state;
    let nextState: TState;

    if (options.reduceBatch) {
      nextState = options.reduceBatch(current, actions, now());
    } else {
      let working = current;
      for (const { action, senderId } of actions) {
        if (!options.validateAction(working, action, senderId, now())) continue;
        working = options.reduce(working, action, senderId, now());
      }
      nextState = working;
    }

    if (nextState === snapshot.state) return;
    publish(
      {
        sessionId: snapshot.sessionId,
        revision: snapshot.revision + 1,
        ownerId: snapshot.ownerId,
        state: nextState,
      },
      true,
    );
  };
  
  const unsubscribe = options.transport.subscribe((message) => {
    if (disposed) return;
    if (message.sessionId !== snapshot.sessionId) return;

    if (message.type !== SNAPSHOT_MESSAGE) {
      const lastSequence =
        lastSequenceBySender.get(message.senderId) ?? -1;
      if (message.sequence <= lastSequence) {
        report("message.stale_sequence", "warning", {
          senderId: message.senderId,
          sequence: message.sequence,
        });
        return;
      }
      lastSequenceBySender.set(message.senderId, message.sequence);
    }

    if (message.type === SNAPSHOT_REQUEST_MESSAGE) {
      if (snapshot.ownerId !== options.localPlayerId) return;
      if (!options.isAuthorizedParticipant(snapshot.state, message.senderId)) {
        report("snapshot.request_unauthorized", "warning", {
          senderId: message.senderId,
        });
        return;
      }
      const payload = message.payload;
      if (
        !isRecord(payload) ||
        !Number.isSafeInteger(payload.knownRevision) ||
        (payload.knownRevision as number) < 0
      ) {
        report("snapshot.request_invalid", "warning");
        return;
      }
      replySnapshot(message.senderId);
      return;
    }

    if (message.type === ACTION_MESSAGE) {
      if (!options.isAction(message.payload)) {
        report("action.invalid_payload", "warning", {
          senderId: message.senderId,
        });
        return;
      }
      if (snapshot.ownerId !== options.localPlayerId) return;
      if (batchActions) {
        queuedActions.push({
          action: message.payload,
          senderId: message.senderId,
        });
        return;
      }
      applyAction(message.payload, message.senderId);
      return;
    }

    if (message.type === SNAPSHOT_MESSAGE) {
      if (message.senderId !== snapshot.ownerId) {
        report("snapshot.non_owner", "warning", {
          senderId: message.senderId,
        });
        return;
      }
      const next = parseSnapshot(
        message.payload,
        snapshot.sessionId,
        snapshot.ownerId,
        options.isState,
      );
      if (!next) {
        report("snapshot.invalid", "warning");
        return;
      }
      if (
        next.revision < snapshot.revision ||
        (!awaitingSnapshot && next.revision <= snapshot.revision)
      ) {
        report("snapshot.stale", "warning", {
          received: next.revision,
          current: snapshot.revision,
        });
        return;
      }
      awaitingSnapshot = false;
      snapshotAttempts = 0;
      clearRetryTimer();
      hasReceivedOwnerSnapshot = true;
      publishSynchronization();
      publish(next);
      return;
    }

    report("message.unknown_type", "warning", { type: message.type });
  });

  resyncTimer = setInterval(() => {
    if (disposed) return;
    if (snapshot.ownerId === options.localPlayerId) return;
    if (awaitingSnapshot) return;
    if (now() - lastSnapshotAt < 300) return;
    requestSnapshot();
  }, 250);

  const publishState = (state: TState): boolean => {
    if (disposed || snapshot.ownerId !== options.localPlayerId) return false;
    if (!options.isState(state)) {
      report("publish.invalid_state", "error");
      return false;
    }
    publish(
      {
        sessionId: snapshot.sessionId,
        revision: snapshot.revision + 1,
        ownerId: snapshot.ownerId,
        state,
      },
      false,
    );
    return true;
  };

  const dispatch = (action: TAction) => {
    if (disposed || !options.isAction(action)) return;
    if (snapshot.ownerId === options.localPlayerId) {
      applyAction(action, options.localPlayerId);
      return;
    }
    try {
      options.transport.sendReliable(
        createEnvelope(ACTION_MESSAGE, action),
        [snapshot.ownerId],
      );
    } catch {
      report("transport.send_threw", "error");
    }
  };

  const getSnapshot = () => snapshot;

  const isSynchronized = () => hasReceivedOwnerSnapshot;
  const isSynchronizing = () => awaitingSnapshot;

  const subscribe = (listener: (next: SessionSnapshot<TState>) => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };

  const subscribeSynchronization = (
    listener: (synchronizing: boolean) => void,
  ) => {
    synchronizationListeners.add(listener);
    return () => synchronizationListeners.delete(listener);
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    clearRetryTimer();
    unsubscribe();
    queuedActions.length = 0;
    if (resyncTimer !== null) {
      clearInterval(resyncTimer);
      resyncTimer = null;
    }
    listeners.clear();
    synchronizationListeners.clear();
  };

  return {
    getSnapshot,
    dispatch,
    queueAction,
    flushActions,
    requestSnapshot,
    isSynchronized,
    isSynchronizing,
    subscribe,
    subscribeSynchronization,
    publishState,
    dispose,
  };
}
