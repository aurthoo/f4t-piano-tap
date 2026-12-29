import { useEffect, useMemo, useSyncExternalStore } from "react";
import {
  createPianoTapRoomManager,
  type HostSource,
  type PianoTapRoomManager,
  type PianoTapRoomState,
} from "../multiplayer/pianoTapRoom";
import type { PianoTapMultiplayerAction } from "../utils/pianoTapMultiplayer";

export interface UsePianoTapMultiplayerResult extends PianoTapRoomState {
  dispatch(action: PianoTapMultiplayerAction): void;
  queueLocalAction(action: PianoTapMultiplayerAction): void;
  flush(): void;
  retry(): void;
}

export function usePianoTapMultiplayer(
  host: HostSource,
): UsePianoTapMultiplayerResult {
  const room = useMemo<PianoTapRoomManager>(
    () => createPianoTapRoomManager({ host }),
    [host],
  );

  useEffect(() => () => room.dispose(), [room]);

  const state = useSyncExternalStore(
    room.subscribe,
    room.getState,
    room.getState,
  );

  return {
    ...state,
    dispatch: room.dispatch,
    queueLocalAction: room.queueLocalAction,
    flush: room.flush,
    retry: room.retry,
  };
}
