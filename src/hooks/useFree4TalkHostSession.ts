import { useSyncExternalStore } from "react";
import type {
  HostParticipant,
  HostSnapshot,
  HostSource,
} from "../multiplayer/pianoTapRoom";

type Free4TalkParticipant = HostParticipant;

const READY_DELAY_MS = 1_000;

/**
 * Bridges the page's Free4Talk event client to the room manager. The participant
 * list from the protocol is remote-only; the room manager synthesizes the local
 * seat, so this snapshot intentionally does not.
 */
class Free4TalkHost implements HostSource {
  private snapshot: HostSnapshot = {
    connected: false,
    ready: false,
    me: null,
    participants: [],
    displayMode: null,
  };
  private listeners = new Set<() => void>();
  private messageListeners = new Set<
    (event: { from: string; data: unknown }) => void
  >();
  private free4Talk: ReturnType<typeof window.Free4Talk> | null = null;
  private readyTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;

  constructor() {
    if (typeof window === "undefined" || typeof window.Free4Talk !== "function") {
      return;
    }
    this.free4Talk = window.Free4Talk();

    window.addEventListener("free4talk:me", this.handleMe);
    window.addEventListener("free4talk:participant-list", this.handleParticipants);
    window.addEventListener("free4talk:display-mode", this.handleDisplayMode);
    window.addEventListener("free4talk:ready", this.handleReady);
    window.addEventListener("free4talk:message", this.handleMessage);

    this.readyTimer = setTimeout(() => {
      this.free4Talk?.sendReady();
    }, READY_DELAY_MS);
  }

  private patch(patch: Partial<HostSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    this.listeners.forEach((listener) => listener());
  }

  private handleMe = (event: Event): void => {
    const data = (
      event as CustomEvent<{ from: string; data: Free4TalkParticipant }>
    ).detail.data;
    this.patch({ me: data, connected: true });
  };

  private handleParticipants = (event: Event): void => {
    const data = (
      event as CustomEvent<{ from: string; data: Free4TalkParticipant[] }>
    ).detail.data;
    this.patch({ participants: data });
  };

  private handleDisplayMode = (event: Event): void => {
    const data = (
      event as CustomEvent<{ from: string; data: "NORMAL" | "MINIMIZED" }>
    ).detail.data;
    this.patch({ displayMode: data });
  };

  private handleReady = (event: Event): void => {
    void event;
    this.patch({ ready: true, connected: true });
  };

  private handleMessage = (event: Event): void => {
    const detail = (
      event as CustomEvent<{ from: string; data: unknown }>
    ).detail;
    this.messageListeners.forEach((listener) =>
      listener({ from: detail.from, data: detail.data }),
    );
  };

  getSnapshot = (): HostSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  sendTcpMessage = (
    to: string | readonly string[],
    data: unknown,
  ): boolean => {
    const recipients: string | string[] =
      typeof to === "string" ? to : [...to];
    return this.free4Talk?.sendTcpMessage(recipients, data) ?? false;
  };

  sendUdpMessage = (
    to: string | readonly string[],
    data: unknown,
  ): boolean => {
    const recipients: string | string[] =
      typeof to === "string" ? to : [...to];
    return this.free4Talk?.sendUdpMessage(recipients, data) ?? false;
  };

  subscribeMessages = (
    handler: (event: { from: string; data: unknown }) => void,
  ): (() => void) => {
    this.messageListeners.add(handler);
    return () => {
      this.messageListeners.delete(handler);
    };
  };

  dispose = (): void => {
    if (this.disposed) return;
    this.disposed = true;
    if (this.readyTimer !== null) clearTimeout(this.readyTimer);
    window.removeEventListener("free4talk:me", this.handleMe);
    window.removeEventListener(
      "free4talk:participant-list",
      this.handleParticipants,
    );
    window.removeEventListener("free4talk:display-mode", this.handleDisplayMode);
    window.removeEventListener("free4talk:ready", this.handleReady);
    window.removeEventListener("free4talk:message", this.handleMessage);
    this.listeners.clear();
    this.messageListeners.clear();
  };
}

let hostInstance: Free4TalkHost | null = null;

function getHost(): Free4TalkHost {
  hostInstance ??= new Free4TalkHost();
  return hostInstance;
}

export function useFree4TalkHostSession(): {
  host: HostSource;
  snapshot: HostSnapshot;
} {
  const host = getHost();
  const snapshot = useSyncExternalStore(
    host.subscribe,
    host.getSnapshot,
    host.getSnapshot,
  );
  return { host, snapshot };
}
