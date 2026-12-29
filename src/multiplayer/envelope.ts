import type { PlayerId } from "../utils/pianoTapMultiplayer";

export interface GameEnvelope<TPayload = unknown> {
  readonly protocolVersion: 1;
  readonly sessionId: string;
  readonly messageId: string;
  readonly sequence: number;
  readonly senderId: PlayerId;
  readonly type: string;
  readonly payload: TPayload;
  readonly sentAt: number;
}

export interface GameTransport {
  sendReliable<T>(message: GameEnvelope<T>, to?: readonly PlayerId[]): boolean;
  sendEphemeral<T>(message: GameEnvelope<T>, to?: readonly PlayerId[]): boolean;
  subscribe(handler: (message: GameEnvelope) => void): () => void;
}

export interface SessionSnapshot<TState> {
  readonly sessionId: string;
  readonly revision: number;
  readonly ownerId: PlayerId;
  readonly state: TState;
}

export interface MultiplayerDiagnostic {
  readonly code: string;
  readonly level: "warning" | "error";
  readonly details?: Readonly<Record<string, string | number | boolean>>;
}

export interface Free4TalkTransportBridge {
  sendTcpMessage(to: string | readonly string[], data: unknown): boolean;
  sendUdpMessage(to: string | readonly string[], data: unknown): boolean;
  subscribe(handler: (event: { from: string; data: unknown }) => void): () => void;
}

export interface Free4TalkTransportOptions {
  readonly bridge: Free4TalkTransportBridge;
  readonly localPlayerId: PlayerId;
  readonly getRecipients: () => readonly PlayerId[];
  readonly onDiagnostic?: (diagnostic: MultiplayerDiagnostic) => void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value);
}

function report(
  onDiagnostic: Free4TalkTransportOptions["onDiagnostic"],
  code: string,
  level: MultiplayerDiagnostic["level"],
  details?: Record<string, string | number | boolean>,
): void {
  onDiagnostic?.({ code, level, details });
}

/**
 * Parses an app envelope and replaces any sender id inside the payload with the
 * host-authenticated `from` identity. A payload cannot choose its sender.
 */
export function parseIncomingEnvelope(
  value: unknown,
  authenticatedSenderId: PlayerId,
): GameEnvelope | null {
  if (!isRecord(value) || !authenticatedSenderId.trim()) return null;
  if (value.protocolVersion !== 1) return null;
  if (typeof value.sessionId !== "string" || value.sessionId.length === 0) {
    return null;
  }
  if (typeof value.messageId !== "string" || value.messageId.length === 0) {
    return null;
  }
  if (!Number.isSafeInteger(value.sequence) || (value.sequence as number) < 0) {
    return null;
  }
  if (typeof value.type !== "string" || value.type.length === 0) return null;
  if (typeof value.sentAt !== "number" || !Number.isFinite(value.sentAt)) {
    return null;
  }
  if (!Object.hasOwn(value, "payload")) return null;

  const sequence = value.sequence;
  if (!isSafeInteger(sequence) || sequence < 0) return null;
  return {
    protocolVersion: 1,
    sessionId: value.sessionId,
    messageId: value.messageId,
    sequence,
    senderId: authenticatedSenderId,
    type: value.type,
    payload: value.payload,
    sentAt: value.sentAt,
  };
}

export function createFree4TalkTransport(
  options: Free4TalkTransportOptions,
): GameTransport {
  const recipients = (explicit?: readonly PlayerId[]): PlayerId[] => {
    const source = explicit ?? options.getRecipients();
    return [
      ...new Set(
        source.filter(
          (id) => id.trim().length > 0 && id !== options.localPlayerId,
        ),
      ),
    ];
  };

  const send = <T>(
    message: GameEnvelope<T>,
    protocol: "TCP" | "UDP",
    to?: readonly PlayerId[],
  ): boolean => {
    if (message.senderId !== options.localPlayerId) {
      report(options.onDiagnostic, "transport.sender_mismatch", "warning", {
        reason: "sender_mismatch",
      });
      return false;
    }
    const targetIds = recipients(to);
    if (targetIds.length === 0) {
      report(options.onDiagnostic, "transport.no_recipients", "warning", {
        protocol,
      });
      return false;
    }
    const sent =
      protocol === "TCP"
        ? options.bridge.sendTcpMessage(targetIds, message)
        : options.bridge.sendUdpMessage(targetIds, message);
    if (!sent) {
      report(options.onDiagnostic, "transport.send_failed", "error", {
        protocol,
        recipientCount: targetIds.length,
      });
    }
    return sent;
  };

  return {
    sendReliable<T>(message: GameEnvelope<T>, to?: readonly PlayerId[]) {
      return send(message, "TCP", to);
    },
    sendEphemeral<T>(message: GameEnvelope<T>, to?: readonly PlayerId[]) {
      return send(message, "UDP", to);
    },
    subscribe(handler) {
      return options.bridge.subscribe((event) => {
        if (!event.from || event.data === undefined) return;
        const envelope = parseIncomingEnvelope(event.data, event.from);
        if (!envelope) {
          report(options.onDiagnostic, "transport.invalid_envelope", "warning", {
            reason: "invalid_envelope",
          });
          return;
        }
        handler(envelope);
      });
    },
  };
}
