import { useEffect } from "react";
import "./App.css";
import PianoTap from "./components/PianoTap";
import MultiplayerPianoTap from "./components/MultiplayerPianoTap";
import { useFree4TalkHostSession } from "./hooks/useFree4TalkHostSession";
import { usePianoTapMultiplayer } from "./hooks/usePianoTapMultiplayer";
import { useFree4TalkStore } from "./store/free4talkStore";
import { usePianoTapStore } from "./store/pianoTapStore";

function App() {
  const best = usePianoTapStore((state) => state.best);
  const { host, snapshot: hostSnapshot } = useFree4TalkHostSession();
  const room = usePianoTapMultiplayer(host);
  const inRoom = Boolean(hostSnapshot.me && hostSnapshot.ready);

  useEffect(() => {
    // Keep the legacy store in sync for consumers/tests that read it.
    useFree4TalkStore.getState().setMe(hostSnapshot.me);
    useFree4TalkStore
      .getState()
      .setParticipantList([...hostSnapshot.participants]);
    useFree4TalkStore.getState().setDisplayMode(hostSnapshot.displayMode);
    useFree4TalkStore.getState().setReady(hostSnapshot.ready);
  }, [hostSnapshot]);

  useEffect(() => {
    // Sync game best score to Free4Talk store
    useFree4TalkStore.getState().setMyBestScore(best);
  }, [best]);

  useEffect(() => {
    // The app must be silent while the room window is minimized.
    if (hostSnapshot.displayMode === "MINIMIZED") {
      usePianoTapStore.getState().setMuted(true);
    }
  }, [hostSnapshot.displayMode]);

  return (
    <>
      <main>{inRoom ? <MultiplayerPianoTap room={room} /> : <PianoTap />}</main>
      <div className="footer">Made by Aurtho · v1.1.0</div>
    </>
  );
}

export default App;
