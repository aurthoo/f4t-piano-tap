import { create } from "zustand";
import { persist } from "zustand/middleware";

interface PianoTapStore {
  best: number;
  muted: boolean;
  setBest: (best: number) => void;
  setMuted: (muted: boolean) => void;
  toggleMuted: () => void;
}

export const usePianoTapStore = create<PianoTapStore>()(
  persist(
    (set) => ({
      best: 0,
      muted: false,
      setBest: (best) => set({ best }),
      setMuted: (muted) => set({ muted }),
      toggleMuted: () => set((state) => ({ muted: !state.muted })),
    }),
    { name: "piano-tap-store" },
  ),
);