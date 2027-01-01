import { useEffect, useMemo, useSyncExternalStore } from "react";
import {
  createPianoTapRoomManager,
  type HostSource,
  type PianoTapRoomManager,
  type PianoTapRoomState,
} from "../multiplayer/pianoTapRoom";
import type { SessionSnapshot } from "../multiplayer/envelope";
import type {
  PianoTapMultiplayerAction,
  PianoTapMultiplayerState,
} from "../utils/pianoTapMultiplayer";

export interface UsePianoTapMultiplayerResult extends PianoTapRoomState {
  dispatch(action: PianoTapMultiplayerAction): void;
  queueLocalAction(action: PianoTapMultiplayerAction): void;
  flush(): void;
  retry(): void;
  subscribeSnapshot(
    listener: (snapshot: SessionSnapshot<PianoTapMultiplayerState> | null) => void,
  ): () => void;
  getSnapshot(): SessionSnapshot<PianoTapMultiplayerState> | null;
}

export function usePianoTapMultiplayer(
  host: HostSource,
): UsePianoTapMultiplayerResult {
  const room = useMemo<PianoTapRoomManager>(
    () => createPianoTapRoomManager({ host }),
    [host],
  );

  useEffect(() => () => room.dispose(), [room]);

  const ui = useSyncExternalStore(
    room.subscribeUi,
    room.getUiState,
    room.getUiState,
  );

  return {
    ...ui,
    dispatch: room.dispatch,
    queueLocalAction: room.queueLocalAction,
    flush: room.flush,
    retry: room.retry,
    subscribeSnapshot: room.subscribeSnapshot,
    getSnapshot: room.getSnapshot,
  };
}
