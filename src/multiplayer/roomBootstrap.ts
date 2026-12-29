import type { PlayerId } from "../utils/pianoTapMultiplayer";

export const PIANO_TAP_GAME_ID = "piano-tap";

export const PIANO_TAP_ROOM_BOOTSTRAP_KIND =
  "FREE4TALK_PIANOTAP_ROOM_BOOTSTRAP_V1";

export interface RoomBootstrap {
  readonly kind: string;
  readonly requestId: string;
  readonly ownerId: PlayerId;
  readonly guestId: PlayerId;
  readonly sessionId: string;
}

export interface RoomBootstrapRequest {
  readonly kind: string;
  readonly type: "REQUEST";
  readonly requestId: string;
  readonly ownerId: PlayerId;
  readonly guestId: PlayerId;
}

export interface RoomBootstrapResponse extends RoomBootstrap {
  readonly type: "RESPONSE";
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

function randomToken(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (value) =>
      value.toString(16).padStart(2, "0"),
    ).join("");
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function assertGameId(gameId: string): void {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(gameId)) {
    throw new Error("A room session requires a valid game ID.");
  }
}

function bootstrapKind(gameId: string, kind?: string): string {
  assertGameId(gameId);
  if (kind !== undefined) {
    if (!kind.trim()) throw new Error("A room bootstrap requires a message kind.");
    return kind;
  }
  if (gameId === PIANO_TAP_GAME_ID) return PIANO_TAP_ROOM_BOOTSTRAP_KIND;
  return `FREE4TALK_${gameId.replaceAll("-", "_").toUpperCase()}_ROOM_BOOTSTRAP_V1`;
}

/** Creates an OWNER-generated identity unique to this live room session. */
export function createRoomSessionId(gameId: string, ownerId: PlayerId): string {
  assertGameId(gameId);
  if (!ownerId.trim()) throw new Error("A room session requires an OWNER identity.");
  return `${gameId}:${encodeURIComponent(ownerId)}:${randomToken()}`;
}

export function createRoomBootstrapRequest(
  gameId: string,
  requestId: string,
  ownerId: PlayerId,
  guestId: PlayerId,
  kind?: string,
): RoomBootstrapRequest {
  if (!requestId.trim()) throw new Error("A bootstrap request requires a request id.");
  if (!ownerId.trim()) throw new Error("A bootstrap request requires an owner id.");
  if (!guestId.trim()) throw new Error("A bootstrap request requires a guest id.");
  return {
    kind: bootstrapKind(gameId, kind),
    type: "REQUEST",
    requestId,
    ownerId,
    guestId,
  };
}

export function parseRoomBootstrapRequest(
  value: unknown,
  gameId: string,
  expectedOwnerId: PlayerId,
  kind?: string,
): { requestId: string; guestId: PlayerId } | null {
  if (!isRecord(value)) return null;
  if (value.kind !== bootstrapKind(gameId, kind)) return null;
  if (value.type !== "REQUEST") return null;
  if (!hasOnlyKeys(value, ["kind", "type", "requestId", "ownerId", "guestId"])) {
    return null;
  }
  if (value.ownerId !== expectedOwnerId) return null;
  if (!isPlayerId(value.requestId) || !isPlayerId(value.guestId)) return null;
  return { requestId: value.requestId, guestId: value.guestId };
}

export function createRoomBootstrapResponse(
  request: RoomBootstrapRequest,
  sessionId: string,
): RoomBootstrapResponse {
  if (!sessionId.trim()) throw new Error("A bootstrap response requires a session id.");
  return {
    kind: request.kind,
    type: "RESPONSE",
    requestId: request.requestId,
    ownerId: request.ownerId,
    guestId: request.guestId,
    sessionId,
  };
}

export function parseRoomBootstrapResponse(
  value: unknown,
  gameId: string,
  expectedRequestId: string,
  expectedOwnerId: PlayerId,
  expectedGuestId: PlayerId,
  kind?: string,
): RoomBootstrap | null {
  if (!isRecord(value)) return null;
  const expectedKind = bootstrapKind(gameId, kind);
  if (
    value.kind !== expectedKind ||
    value.type !== "RESPONSE" ||
    value.requestId !== expectedRequestId ||
    value.ownerId !== expectedOwnerId ||
    value.guestId !== expectedGuestId ||
    typeof value.sessionId !== "string" ||
    value.sessionId.length === 0 ||
    !value.sessionId.startsWith(
      `${gameId}:${encodeURIComponent(expectedOwnerId)}:`,
    ) ||
    !hasOnlyKeys(value, [
      "kind",
      "type",
      "requestId",
      "ownerId",
      "guestId",
      "sessionId",
    ])
  ) {
    return null;
  }
  return {
    kind: expectedKind,
    requestId: expectedRequestId,
    ownerId: expectedOwnerId,
    guestId: expectedGuestId,
    sessionId: value.sessionId,
  };
}
