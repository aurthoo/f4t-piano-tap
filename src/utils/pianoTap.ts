export const WIDTH = 480;
export const HEIGHT = 640;
export const COLS = 4;
export const COL_W = WIDTH / COLS;
export const CELL_H = 160;
export const GAP = 8;
export const PAD_V = 8;
export const TILE_W = COL_W - PAD_V * 2;
export const TILE_H = CELL_H - GAP;

/** y centre of a tile when it is exactly at its entry position (bottom row). */
export const ENTRY = HEIGHT + CELL_H / 2;
/** scroll offset at which the target has fully passed the top edge. */
export const MISS_AT = ENTRY + CELL_H / 2;

export const TILE_COUNT = 900;
export const START_SPEED = 2.4;
export const MAX_SPEED = 5.2;
export const SPEED_STEP = 0.25;
export const TILES_PER_STEP = 8;

export type Phase = "ready" | "playing" | "over";
export type EndReason = "wrong" | "miss";

export interface Tile {
  col: number;
}

export interface PianoTapState {
  phase: Phase;
  tiles: readonly Tile[];
  nextIndex: number;
  scroll: number;
  score: number;
  reason: EndReason | null;
  shake: number;
}

export function createTileSequence(
  count: number = TILE_COUNT,
  random: () => number = Math.random,
): Tile[] {
  const tiles: Tile[] = [];
  let last = -1;
  while (tiles.length < count) {
    const col = Math.floor(random() * COLS);
    if (col === last) continue;
    tiles.push({ col });
    last = col;
  }
  return tiles;
}

export function createPreviewState(): PianoTapState {
  return {
    phase: "ready",
    tiles: createTileSequence(),
    nextIndex: 0,
    scroll: CELL_H * 4,
    score: 0,
    reason: null,
    shake: 0,
  };
}

export function startRun(): PianoTapState {
  return {
    phase: "playing",
    tiles: createTileSequence(),
    nextIndex: 0,
    scroll: CELL_H,
    score: 0,
    reason: null,
    shake: 0,
  };
}

export function speedFor(score: number): number {
  return Math.min(
    MAX_SPEED,
    START_SPEED + Math.floor(score / TILES_PER_STEP) * SPEED_STEP,
  );
}

export function tileY(index: number, scroll: number): number {
  return ENTRY - scroll + CELL_H * index;
}

export function guideFor(nextIndex: number): number {
  return nextIndex >= 6 ? 0 : 1 - nextIndex / 6;
}

export function advance(
  state: PianoTapState,
  dt: number,
): PianoTapState {
  if (state.phase !== "playing") return state;

  const scroll = state.scroll + speedFor(state.score) * dt;
  if (scroll - CELL_H * state.nextIndex > MISS_AT) {
    return { ...state, scroll, phase: "over", reason: "miss", shake: 16 };
  }
  return { ...state, scroll };
}

export function tapColumn(
  state: PianoTapState,
  col: number,
): PianoTapState {
  if (state.phase === "ready") return startRun();
  if (state.phase !== "playing") return state;
  if (col < 0 || col >= COLS) return state;

  const target = state.tiles[state.nextIndex];
  if (!target) return state;
  if (tileY(state.nextIndex, state.scroll) > ENTRY) return state;

  if (col === target.col) {
    return {
      ...state,
      score: state.score + 1,
      nextIndex: state.nextIndex + 1,
    };
  }

  return { ...state, phase: "over", reason: "wrong", shake: 16 };
}