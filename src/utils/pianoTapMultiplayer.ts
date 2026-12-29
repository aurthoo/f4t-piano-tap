import {
  CELL_H,
  COLS,
  ENTRY,
  MISS_AT,
  TILE_COUNT,
  createTileSequence,
  tileY,
  speedFor,
  type Tile,
} from "./pianoTap";

export type PlayerId = string;

export type MultiplayerPhase = "lobby" | "playing" | "paused" | "finished";

export type EndReason = "wrong" | "miss" | "left";

export type PauseReason = "host-minimized" | "opponent-left" | "player-left";

export type ResultReason =
  | "last-standing"
  | "score"
  | "both-out"
  | "player-left"
  | "aborted";

export interface PlayerSeatState {
  readonly seat: 1 | 2;
  readonly id: PlayerId | null;
  readonly score: number;
  readonly alive: boolean;
  readonly ready: boolean;
  readonly lastTargetIndex: number;
  readonly endReason: EndReason | null;
}

export interface PianoTapResult {
  readonly winnerId: PlayerId | null;
  readonly reason: ResultReason;
  readonly finalScores: Readonly<Record<PlayerId, number>>;
}

export interface PianoTapMultiplayerState {
  readonly ownerId: PlayerId;
  readonly guestId: PlayerId | null;
  readonly phase: MultiplayerPhase;
  readonly players: readonly [PlayerSeatState, PlayerSeatState];
  readonly tiles: readonly Tile[];
  readonly nextIndex: number;
  readonly scroll: number;
  readonly startedAtMs: number | null;
  readonly result: PianoTapResult | null;
  readonly pauseReason: PauseReason | null;
}

export type PianoTapMultiplayerAction =
  | { readonly type: "JOIN" }
  | { readonly type: "READY" }
  | { readonly type: "UNREADY" }
  | { readonly type: "START" }
  | { readonly type: "TAP"; readonly col: number; readonly targetIndex: number }
  | { readonly type: "PAUSE" }
  | { readonly type: "RESUME" }
  | { readonly type: "RESUME_PLAYER"; readonly playerId: PlayerId }
  | { readonly type: "PLAYER_LEFT"; readonly playerId: PlayerId }
  | { readonly type: "END_ROUND" }
  | { readonly type: "REMATCH" }
  | { readonly type: "BACK_TO_LOBBY" };

export interface TapInput {
  readonly senderId: PlayerId;
  readonly action: Extract<PianoTapMultiplayerAction, { type: "TAP" }>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(
  value: Record<string, unknown>,
  keys: readonly string[],
): boolean {
  return Object.keys(value).every((key) => keys.includes(key));
}

function isPlayerId(value: unknown): value is PlayerId {
  return typeof value === "string" && value.trim().length > 0;
}

function isSeat(value: unknown): value is 1 | 2 {
  return value === 1 || value === 2;
}

function isEndReason(value: unknown): value is EndReason {
  return value === "wrong" || value === "miss" || value === "left";
}

function isPauseReason(value: unknown): value is PauseReason {
  return (
    value === "host-minimized" ||
    value === "opponent-left" ||
    value === "player-left"
  );
}

function isResultReason(value: unknown): value is ResultReason {
  return (
    value === "last-standing" ||
    value === "score" ||
    value === "both-out" ||
    value === "player-left" ||
    value === "aborted"
  );
}

function isSeatState(value: unknown): value is PlayerSeatState {
  if (!isRecord(value)) return false;
  return (
    isSeat(value.seat) &&
    (value.id === null || isPlayerId(value.id)) &&
    typeof value.score === "number" &&
    Number.isInteger(value.score) &&
    value.score >= 0 &&
    typeof value.alive === "boolean" &&
    typeof value.ready === "boolean" &&
    typeof value.lastTargetIndex === "number" &&
    Number.isInteger(value.lastTargetIndex) &&
    value.lastTargetIndex >= -1 &&
    (value.endReason === null || isEndReason(value.endReason)) &&
    hasOnlyKeys(value, [
      "seat",
      "id",
      "score",
      "alive",
      "ready",
      "lastTargetIndex",
      "endReason",
    ])
  );
}

function isPianoTapResult(value: unknown): value is PianoTapResult {
  if (!isRecord(value)) return false;
  return (
    (value.winnerId === null || isPlayerId(value.winnerId)) &&
    isResultReason(value.reason) &&
    isRecord(value.finalScores) &&
    Object.values(value.finalScores).every(
      (score) =>
        typeof score === "number" &&
        Number.isInteger(score) &&
        score >= 0,
    ) &&
    hasOnlyKeys(value, ["winnerId", "reason", "finalScores"])
  );
}

function createSeat(
  seat: 1 | 2,
  id: PlayerId | null,
): PlayerSeatState {
  return {
    seat,
    id,
    score: 0,
    alive: id !== null,
    ready: false,
    lastTargetIndex: -1,
    endReason: null,
  };
}

export function createPianoTapMultiplayerState(
  ownerId: PlayerId,
): PianoTapMultiplayerState {
  if (!isPlayerId(ownerId)) {
    throw new Error("Piano Tap multiplayer requires an owner id.");
  }
  return {
    ownerId,
    guestId: null,
    phase: "lobby",
    players: [createSeat(1, ownerId), createSeat(2, null)],
    tiles: [],
    nextIndex: 0,
    scroll: 0,
    startedAtMs: null,
    result: null,
    pauseReason: null,
  };
}

export function isPianoTapMultiplayerAction(
  value: unknown,
): value is PianoTapMultiplayerAction {
  if (!isRecord(value) || typeof value.type !== "string") return false;

  switch (value.type) {
    case "JOIN":
    case "READY":
    case "UNREADY":
    case "START":
    case "PAUSE":
    case "RESUME":
    case "END_ROUND":
    case "REMATCH":
    case "BACK_TO_LOBBY":
      return hasOnlyKeys(value, ["type"]);
    case "TAP":
      return (
        hasOnlyKeys(value, ["type", "col", "targetIndex"]) &&
        typeof value.col === "number" &&
        Number.isInteger(value.col) &&
        value.col >= 0 &&
        value.col < COLS &&
        typeof value.targetIndex === "number" &&
        Number.isInteger(value.targetIndex) &&
        value.targetIndex >= 0
      );
    case "RESUME_PLAYER":
    case "PLAYER_LEFT":
      return (
        hasOnlyKeys(value, ["type", "playerId"]) &&
        isPlayerId(value.playerId)
      );
    default:
      return false;
  }
}

export function isPianoTapMultiplayerState(
  value: unknown,
): value is PianoTapMultiplayerState {
  if (!isRecord(value)) return false;
  if (!isPlayerId(value.ownerId)) return false;
  if (!(value.guestId === null || isPlayerId(value.guestId))) return false;
  if (value.guestId === value.ownerId) return false;
  if (
    value.phase !== "lobby" &&
    value.phase !== "playing" &&
    value.phase !== "paused" &&
    value.phase !== "finished"
  ) {
    return false;
  }
  if (!Array.isArray(value.players) || value.players.length !== 2) return false;

  const players = value.players as unknown[];
  const owner = players[0];
  const guest = players[1];
  if (!isSeatState(owner) || owner.seat !== 1 || owner.id !== value.ownerId) {
    return false;
  }
  if (!isSeatState(guest) || guest.seat !== 2) return false;
  if ((value.guestId === null) !== (guest.id === null)) return false;
  if (value.guestId !== null && guest.id !== value.guestId) return false;

  if (
    !Array.isArray(value.tiles) ||
    !value.tiles.every(
      (tile) =>
        isRecord(tile) &&
        typeof tile.col === "number" &&
        Number.isInteger(tile.col) &&
        tile.col >= 0 &&
        tile.col < COLS,
    )
  ) {
    return false;
  }
  if (
    typeof value.nextIndex !== "number" ||
    !Number.isInteger(value.nextIndex) ||
    value.nextIndex < 0
  ) {
    return false;
  }
  if (typeof value.scroll !== "number" || !Number.isFinite(value.scroll)) {
    return false;
  }
  if (value.startedAtMs !== null && typeof value.startedAtMs !== "number") {
    return false;
  }
  if (value.result !== null && !isPianoTapResult(value.result)) return false;
  if (value.pauseReason !== null && !isPauseReason(value.pauseReason)) {
    return false;
  }

  if (value.phase === "lobby") {
    if (value.tiles.length !== 0) return false;
    if (
      value.nextIndex !== 0 ||
      value.scroll !== 0 ||
      value.startedAtMs !== null ||
      value.result !== null ||
      value.pauseReason !== null
    ) {
      return false;
    }
  } else {
    if (value.tiles.length !== TILE_COUNT) return false;
    if (value.nextIndex > value.tiles.length) return false;
    if (typeof value.startedAtMs !== "number") return false;
    if (value.phase === "playing" && (value.result !== null || value.pauseReason !== null)) {
      return false;
    }
    if (value.phase === "paused" && (value.result !== null || value.pauseReason === null)) {
      return false;
    }
    if (value.phase === "finished" && (value.result === null || value.pauseReason !== null)) {
      return false;
    }
  }

  if (value.result !== null) {
    for (const player of value.players) {
      if (player.id !== null && !(player.id in value.result.finalScores)) {
        return false;
      }
    }
  }

  return true;
}

function findSeat(state: PianoTapMultiplayerState, id: PlayerId): number {
  if (id === state.players[0].id) return 0;
  if (id === state.players[1].id) return 1;
  return -1;
}

function mapPlayers(
  state: PianoTapMultiplayerState,
  fn: (player: PlayerSeatState, index: number) => PlayerSeatState,
): [PlayerSeatState, PlayerSeatState] {
  return [fn(state.players[0], 0), fn(state.players[1], 1)];
}

function isSeatedAlive(
  state: PianoTapMultiplayerState,
  id: PlayerId,
): boolean {
  const index = findSeat(state, id);
  return index >= 0 && state.players[index].alive;
}

function startRound(
  state: PianoTapMultiplayerState,
  nowMs: number,
): PianoTapMultiplayerState {
  return {
    ...state,
    phase: "playing",
    tiles: createTileSequence(TILE_COUNT),
    nextIndex: 0,
    scroll: CELL_H,
    startedAtMs: nowMs,
    result: null,
    pauseReason: null,
    players: mapPlayers(state, (player) =>
      player.id === null
        ? player
        : {
            ...player,
            score: 0,
            alive: true,
            ready: false,
            lastTargetIndex: -1,
            endReason: null,
          },
    ),
  };
}

function finish(
  state: PianoTapMultiplayerState,
  winnerId: PlayerId | null,
  reason: ResultReason,
): PianoTapMultiplayerState {
  const finalScores: Record<PlayerId, number> = {};
  for (const player of state.players) {
    if (player.id !== null) finalScores[player.id] = player.score;
  }
  return {
    ...state,
    phase: "finished",
    result: { winnerId, reason, finalScores },
    pauseReason: null,
  };
}

function maybeFinish(
  state: PianoTapMultiplayerState,
): PianoTapMultiplayerState {
  if (state.phase !== "playing") return state;
  const alive = state.players.filter((player) => player.alive);
  if (alive.length === 2) return state;
  if (alive.length === 1) {
    return finish(state, alive[0].id, "last-standing");
  }

  const [owner, guest] = state.players;
  const ownerScore = owner.id ? owner.score : 0;
  const guestScore = guest.id ? guest.score : 0;
  const winnerId =
    ownerScore > guestScore ? owner.id : guestScore > ownerScore ? guest.id : null;
  return finish(state, winnerId, "both-out");
}

function setReady(
  state: PianoTapMultiplayerState,
  senderId: PlayerId,
  ready: boolean,
): PianoTapMultiplayerState {
  const index = findSeat(state, senderId);
  if (index < 0 || !state.players[index].alive) return state;
  return {
    ...state,
    players: mapPlayers(state, (player, seatIndex) =>
      seatIndex === index ? { ...player, ready } : player,
    ),
  };
}

export function validatePianoTapMultiplayerAction(
  state: PianoTapMultiplayerState,
  action: PianoTapMultiplayerAction,
  senderId: PlayerId,
  nowMs: number,
): boolean {
  if (!isPianoTapMultiplayerAction(action) || !isPlayerId(senderId)) return false;
  if (!Number.isFinite(nowMs)) return false;

  switch (action.type) {
    case "JOIN":
      return (
        state.phase === "lobby" &&
        senderId !== state.ownerId &&
        state.players[1].id === null &&
        state.players[0].id !== senderId &&
        state.players[1].id !== senderId
      );
    case "READY":
    case "UNREADY":
      return state.phase === "lobby" && isSeatedAlive(state, senderId);
    case "START":
      return (
        state.phase === "lobby" &&
        senderId === state.ownerId &&
        state.players[0].id !== null &&
        state.players[1].id !== null &&
        state.players[0].alive &&
        state.players[1].alive &&
        state.players[0].ready &&
        state.players[1].ready
      );
    case "TAP": {
      if (state.phase !== "playing") return false;
      const index = findSeat(state, senderId);
      if (index < 0 || !state.players[index].alive) return false;
      if (action.targetIndex !== state.nextIndex) return false;
      const target = state.tiles[state.nextIndex];
      if (!target) return false;
      if (tileY(state.nextIndex, state.scroll) > ENTRY) return false;
      return true;
    }
    case "PAUSE":
      return state.phase === "playing" && senderId === state.ownerId;
    case "RESUME":
      return (
        state.phase === "paused" &&
        senderId === state.ownerId &&
        state.pauseReason === "host-minimized" &&
        state.players.every(
          (player) => player.id !== null && player.alive,
        )
      );
    case "RESUME_PLAYER":
      return (
        state.phase === "paused" &&
        senderId === state.ownerId &&
        state.players.some(
          (player) =>
            player.id === action.playerId &&
            !player.alive &&
            player.endReason === "left",
        )
      );
    case "PLAYER_LEFT":
      return (
        (state.phase === "playing" || state.phase === "paused") &&
        senderId === state.ownerId &&
        action.playerId !== state.ownerId &&
        state.players.some(
          (player) =>
            player.id === action.playerId && player.alive,
        )
      );
    case "END_ROUND":
      return (
        (state.phase === "paused" || state.phase === "finished") &&
        senderId === state.ownerId
      );
    case "REMATCH":
      return (
        state.phase === "finished" &&
        senderId === state.ownerId &&
        state.players[0].id !== null &&
        state.players[1].id !== null &&
        !state.players.some((player) => player.endReason === "left")
      );
    case "BACK_TO_LOBBY":
      return (
        (state.phase === "paused" || state.phase === "finished") &&
        senderId === state.ownerId
      );
  }
}

export function reducePianoTapMultiplayerState(
  state: PianoTapMultiplayerState,
  action: PianoTapMultiplayerAction,
  senderId: PlayerId,
  nowMs: number,
): PianoTapMultiplayerState {
  if (
    !isPianoTapMultiplayerState(state) ||
    !validatePianoTapMultiplayerAction(state, action, senderId, nowMs)
  ) {
    return state;
  }

  switch (action.type) {
    case "JOIN":
      return {
        ...state,
        guestId: senderId,
        players: [
          state.players[0],
          createSeat(2, senderId),
        ],
      };
    case "READY":
      return setReady(state, senderId, true);
    case "UNREADY":
      return setReady(state, senderId, false);
    case "START":
      return startRound(state, nowMs);
    case "TAP": {
      const index = findSeat(state, senderId);
      if (index < 0) return state;
      const player = state.players[index];
      if (!player.alive) return state;
      const target = state.tiles[state.nextIndex];
      if (!target) return state;
      if (action.targetIndex !== state.nextIndex) return state;
      if (tileY(state.nextIndex, state.scroll) > ENTRY) return state;

      if (action.col === target.col) {
        if (player.lastTargetIndex === state.nextIndex) return state;
        const next: PianoTapMultiplayerState = {
          ...state,
          players: mapPlayers(state, (seat, seatIndex) =>
            seatIndex === index
              ? {
                  ...seat,
                  score: seat.score + 1,
                  lastTargetIndex: state.nextIndex,
                }
              : seat,
          ),
          nextIndex: state.nextIndex + 1,
        };
        return maybeFinish(next);
      }

      const next: PianoTapMultiplayerState = {
        ...state,
        players: mapPlayers(state, (seat, seatIndex) =>
          seatIndex === index
            ? { ...seat, alive: false, endReason: "wrong" }
            : seat,
        ),
      };
      return maybeFinish(next);
    }
    case "PAUSE":
      return {
        ...state,
        phase: "paused",
        pauseReason: "host-minimized",
      };
    case "RESUME":
      return {
        ...state,
        phase: "playing",
        pauseReason: null,
      };
    case "RESUME_PLAYER": {
      const index = findSeat(state, action.playerId);
      if (index < 0) return state;
      const players = mapPlayers(state, (player, seatIndex) =>
        seatIndex === index
          ? { ...player, alive: true, endReason: null }
          : player,
      );
      const bothAlive = players.every(
        (player) => player.id !== null && player.alive,
      );
      return {
        ...state,
        players,
        phase: bothAlive ? "playing" : "paused",
        pauseReason: bothAlive ? null : state.pauseReason,
      };
    }
    case "PLAYER_LEFT": {
      const index = findSeat(state, action.playerId);
      if (index < 0) return state;
      return {
        ...state,
        players: mapPlayers(state, (player, seatIndex) =>
          seatIndex === index
            ? { ...player, alive: false, endReason: "left" }
            : player,
        ),
        phase: "paused",
        pauseReason: index === 1 ? "opponent-left" : "player-left",
      };
    }
    case "END_ROUND": {
      if (state.phase === "finished") return state;
      const alive = state.players.filter((player) => player.alive);
      if (alive.length === 1) {
        return finish(state, alive[0].id, "player-left");
      }
      return finish(state, null, "aborted");
    }
    case "REMATCH":
      return startRound(state, nowMs);
    case "BACK_TO_LOBBY":
      return createPianoTapMultiplayerState(state.ownerId);
  }
}

export function resolvePianoTapBatch(
  state: PianoTapMultiplayerState,
  taps: readonly TapInput[],
  _nowMs: number,
): PianoTapMultiplayerState {
  void _nowMs;
  if (state.phase !== "playing") return state;
  const target = state.tiles[state.nextIndex];
  if (!target) return state;
  if (tileY(state.nextIndex, state.scroll) > ENTRY) return state;

  interface SeatStatus {
    correct: boolean;
    wrong: boolean;
  }

  const statuses = new Map<number, SeatStatus>();
  for (const { senderId, action } of taps) {
    if (action.type !== "TAP") continue;
    if (action.targetIndex !== state.nextIndex) continue;
    if (action.col < 0 || action.col >= COLS) continue;

    const index = findSeat(state, senderId);
    if (index < 0) continue;
    const player = state.players[index];
    if (!player.alive) continue;

    if (action.col === target.col) {
      statuses.set(index, { correct: true, wrong: false });
    } else {
      const existing = statuses.get(index);
      if (existing?.correct) continue;
      statuses.set(index, { correct: false, wrong: true });
    }
  }

  if (statuses.size === 0) return state;

  let anyCorrect = false;
  const players = mapPlayers(state, (player, index) => {
    const status = statuses.get(index);
    if (!status) return player;
    if (status.correct) {
      anyCorrect = true;
      return {
        ...player,
        score: player.score + 1,
        lastTargetIndex: state.nextIndex,
        alive: true,
        endReason: null,
      };
    }
    return { ...player, alive: false, endReason: "wrong" };
  });

  let next: PianoTapMultiplayerState = { ...state, players };
  if (anyCorrect) next = { ...next, nextIndex: state.nextIndex + 1 };
  return maybeFinish(next);
}

export function advancePianoTapMultiplayer(
  state: PianoTapMultiplayerState,
  dt: number,
  _nowMs: number,
): PianoTapMultiplayerState {
  void _nowMs;
  if (state.phase !== "playing") return state;

  const alive = state.players.filter((player) => player.alive);
  if (alive.length === 0) {
    return finish(state, null, "both-out");
  }

  const combinedScore = alive.reduce((sum, player) => sum + player.score, 0);
  const scroll = state.scroll + speedFor(combinedScore) * dt;
  const next: PianoTapMultiplayerState = { ...state, scroll };

  const missed: number[] = [];
  for (let index = 0; index < next.players.length; index++) {
    const player = next.players[index];
    if (!player.alive) continue;
    const targetIndex = player.lastTargetIndex + 1;
    if (targetIndex >= next.tiles.length) {
      missed.push(index);
      continue;
    }
    if (tileY(targetIndex, scroll) > MISS_AT) missed.push(index);
  }

  if (missed.length === 0) return maybeFinish(next);

  return maybeFinish({
    ...next,
    players: mapPlayers(next, (player, index) =>
      missed.includes(index)
        ? { ...player, alive: false, endReason: "miss" }
        : player,
    ),
  });
}
