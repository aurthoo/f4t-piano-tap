import { describe, expect, test } from "vitest";
import {
  CELL_H,
  COLS,
  ENTRY,
  HEIGHT,
  MAX_SPEED,
  MISS_AT,
  START_SPEED,
  TILE_COUNT,
  advance,
  createPreviewState,
  createTileSequence,
  guideFor,
  speedFor,
  startRun,
  tapColumn,
  tileY,
  type PianoTapState,
} from "../src/utils/pianoTap";

function stateWith(
  cols: number[],
  overrides: Partial<PianoTapState> = {},
): PianoTapState {
  return {
    phase: "playing",
    tiles: cols.map((col) => ({ col })),
    nextIndex: 0,
    scroll: CELL_H,
    score: 0,
    reason: null,
    shake: 0,
    ...overrides,
  };
}

describe("tile sequence", () => {
  test("builds 900 tiles with valid columns and no adjacent repeats", () => {
    for (let run = 0; run < 20; run++) {
      const tiles = createTileSequence();
      expect(tiles).toHaveLength(TILE_COUNT);
      for (const tile of tiles) {
        expect(tile.col).toBeGreaterThanOrEqual(0);
        expect(tile.col).toBeLessThan(COLS);
      }
      for (let i = 1; i < tiles.length; i++) {
        expect(tiles[i].col).not.toBe(tiles[i - 1].col);
      }
    }
  });

  test("honours a seeded random source", () => {
    let value = 0;
    const tiles = createTileSequence(10, () => {
      const current = value;
      value = (value + 1) % 4;
      return current / 4;
    });
    expect(tiles.map((tile) => tile.col)).toEqual([0, 1, 2, 3, 0, 1, 2, 3, 0, 1]);
  });
});

describe("run states", () => {
  test("preview is ready with four cells of scroll", () => {
    const state = createPreviewState();
    expect(state.phase).toBe("ready");
    expect(state.score).toBe(0);
    expect(state.nextIndex).toBe(0);
    expect(state.scroll).toBe(CELL_H * 4);
    expect(state.tiles).toHaveLength(TILE_COUNT);
  });

  test("startRun resets score and scroll and generates a fresh sequence", () => {
    const first = startRun();
    const second = startRun();
    expect(first.phase).toBe("playing");
    expect(first.score).toBe(0);
    expect(first.nextIndex).toBe(0);
    expect(first.scroll).toBe(CELL_H);
    expect(first.tiles).toHaveLength(TILE_COUNT);
    expect(first.tiles[0].col).not.toBe(first.tiles[1].col);
    expect(second.tiles).not.toBe(first.tiles);
  });

  test("tapping while ready starts the run without scoring", () => {
    const state = tapColumn(createPreviewState(), 0);
    expect(state.phase).toBe("playing");
    expect(state.score).toBe(0);
    expect(state.scroll).toBe(CELL_H);
  });
});

describe("tapping", () => {
  test("a correct tap scores and advances the target", () => {
    const state = stateWith([2, 0, 1]);
    const next = tapColumn(state, 2);
    expect(next.score).toBe(1);
    expect(next.nextIndex).toBe(1);
    expect(next.phase).toBe("playing");

    const after = tapColumn(next, 0);
    expect(after.score).toBe(2);
    expect(after.nextIndex).toBe(2);
  });

  test("a wrong tap ends the run with the wrong reason", () => {
    const next = tapColumn(stateWith([1, 2]), 0);
    expect(next.phase).toBe("over");
    expect(next.reason).toBe("wrong");
    expect(next.shake).toBe(16);
    expect(next.score).toBe(0);
  });

  test("a target below the bottom line is ignored", () => {
    const state = stateWith([0, 1], { scroll: -100 });
    expect(tileY(0, state.scroll)).toBeGreaterThan(ENTRY);
    const next = tapColumn(state, 0);
    expect(next).toBe(state);
  });

  test("out-of-range columns are ignored", () => {
    const state = stateWith([0, 1]);
    expect(tapColumn(state, -1)).toBe(state);
    expect(tapColumn(state, COLS)).toBe(state);
  });

  test("tapping while over is ignored", () => {
    const state = { ...stateWith([0, 1]), phase: "over" as const, reason: "wrong" as const };
    expect(tapColumn(state, 1)).toBe(state);
  });
});

describe("scrolling and missing", () => {
  test("the target sits on the bottom row at the start scroll", () => {
    expect(tileY(0, CELL_H)).toBe(HEIGHT - CELL_H / 2);
    expect(tileY(1, CELL_H)).toBe(HEIGHT + CELL_H / 2);
  });

  test("advancing scrolls and does not end before the miss threshold", () => {
    const state = stateWith([0, 1], { scroll: 790 });
    const next = advance(state, 0.1);
    expect(next.phase).toBe("playing");
    expect(next.scroll).toBeCloseTo(790 + START_SPEED * 0.1, 5);
  });

  test("advancing past the miss threshold ends the run with the miss reason", () => {
    const state = stateWith([0, 1], { scroll: 799 });
    const next = advance(state, 1);
    expect(next.phase).toBe("over");
    expect(next.reason).toBe("miss");
    expect(next.shake).toBe(16);
  });

  test("the miss threshold accounts for already tapped tiles", () => {
    const state = stateWith([0, 1, 2], {
      nextIndex: 2,
      scroll: MISS_AT + CELL_H * 2 + 1,
    });
    expect(advance(state, 0.001).phase).toBe("over");
  });

  test("advancing while over returns the same state", () => {
    const state = { ...stateWith([0, 1]), phase: "over" as const, reason: "wrong" as const };
    expect(advance(state, 1)).toBe(state);
  });
});

describe("speed and guide", () => {
  test("speed steps every 8 tiles and caps at 5.2", () => {
    expect(speedFor(0)).toBe(START_SPEED);
    expect(speedFor(7)).toBe(START_SPEED);
    expect(speedFor(8)).toBeCloseTo(2.65, 5);
    expect(speedFor(95)).toBeCloseTo(5.15, 5);
    expect(speedFor(96)).toBe(MAX_SPEED);
    expect(speedFor(1000)).toBe(MAX_SPEED);
  });

  test("the guide fades over the first six tiles", () => {
    expect(guideFor(0)).toBe(1);
    expect(guideFor(3)).toBe(0.5);
    expect(guideFor(5)).toBeCloseTo(1 / 6, 5);
    expect(guideFor(6)).toBe(0);
    expect(guideFor(100)).toBe(0);
  });
});