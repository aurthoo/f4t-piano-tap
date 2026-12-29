import { describe, expect, test } from "vitest";
import {
  CELL_H,
  TILE_COUNT,
  createTileSequence,
  tileY,
  speedFor,
} from "../src/utils/pianoTap";
import {
  createPianoTapMultiplayerState,
  isPianoTapMultiplayerAction,
  isPianoTapMultiplayerState,
  reducePianoTapMultiplayerState,
  resolvePianoTapBatch,
  advancePianoTapMultiplayer,
  validatePianoTapMultiplayerAction,
  type PianoTapMultiplayerState,
} from "../src/utils/pianoTapMultiplayer";

const OWNER = "owner-1";
const GUEST = "guest-2";

function lobbyState(): PianoTapMultiplayerState {
  return createPianoTapMultiplayerState(OWNER);
}

function reduce(
  state: PianoTapMultiplayerState,
  action: Parameters<typeof reducePianoTapMultiplayerState>[1],
  senderId: string,
  nowMs = 0,
): PianoTapMultiplayerState {
  return reducePianoTapMultiplayerState(state, action, senderId, nowMs);
}

function startMatch(): PianoTapMultiplayerState {
  let state = lobbyState();
  state = reduce(state, { type: "READY" }, OWNER, 0);
  state = reduce(state, { type: "JOIN" }, GUEST, 0);
  state = reduce(state, { type: "READY" }, GUEST, 0);
  return reduce(state, { type: "START" }, OWNER, 1_000);
}

function matchWith(
  cols: number[],
  scroll = 160,
  nextIndex = 0,
): PianoTapMultiplayerState {
  const state = startMatch();
  const tiles = createTileSequence(TILE_COUNT);
  cols.slice(0, TILE_COUNT).forEach((col, index) => {
    tiles[index] = { col };
  });
  return {
    ...state,
    tiles,
    nextIndex,
    scroll,
    players: state.players.map((player) => ({
      ...player,
      score: 0,
      alive: true,
      ready: false,
      lastTargetIndex: -1,
      endReason: null,
    })),
  };
}

describe("lobby and seats", () => {
  test("owner starts alone in lobby with seat 1 filled and seat 2 empty", () => {
    const state = lobbyState();
    expect(state.phase).toBe("lobby");
    expect(state.ownerId).toBe(OWNER);
    expect(state.guestId).toBeNull();
    expect(state.players).toHaveLength(2);
    expect(state.players[0]).toMatchObject({
      seat: 1,
      id: OWNER,
      alive: true,
      ready: false,
      score: 0,
    });
    expect(state.players[1]).toMatchObject({
      seat: 2,
      id: null,
      alive: false,
      ready: false,
      score: 0,
    });
    expect(state.tiles).toHaveLength(0);
    expect(state.nextIndex).toBe(0);
    expect(state.scroll).toBe(0);
    expect(state.result).toBeNull();
  });

  test("guest JOIN fills seat 2 and resets ready", () => {
    const readyOwner = reduce(lobbyState(), { type: "READY" }, OWNER, 0);
    const joined = reduce(readyOwner, { type: "JOIN" }, GUEST, 0);
    expect(joined.guestId).toBe(GUEST);
    expect(joined.players[1]).toMatchObject({
      seat: 2,
      id: GUEST,
      alive: true,
      ready: false,
      score: 0,
    });
  });

  test("duplicate JOIN, owner JOIN, and JOIN into a full seat are rejected", () => {
    const joined = reduce(
      reduce(lobbyState(), { type: "READY" }, OWNER, 0),
      { type: "JOIN" },
      GUEST,
      0,
    );
    expect(reduce(joined, { type: "JOIN" }, GUEST, 0)).toBe(joined);
    expect(reduce(joined, { type: "JOIN" }, OWNER, 0)).toBe(joined);
    expect(reduce(joined, { type: "JOIN" }, "other", 0)).toBe(joined);
  });

  test("JOIN while playing is rejected", () => {
    const started = startMatch();
    expect(reduce(started, { type: "JOIN" }, "other", 0)).toBe(started);
  });

  test("START requires both seats and both ready and generates a valid round", () => {
    const readyOwner = reduce(lobbyState(), { type: "READY" }, OWNER, 0);
    const joined = reduce(readyOwner, { type: "JOIN" }, GUEST, 0);
    expect(reduce(joined, { type: "START" }, OWNER, 0)).toBe(joined);

    const guestReady = reduce(joined, { type: "READY" }, GUEST, 0);
    const started = reduce(guestReady, { type: "START" }, OWNER, 1_000);
    expect(started.phase).toBe("playing");
    expect(started.tiles).toHaveLength(TILE_COUNT);
    expect(started.nextIndex).toBe(0);
    expect(started.scroll).toBe(CELL_H);
    expect(started.startedAtMs).toBe(1_000);
    expect(started.result).toBeNull();
    expect(started.players[0].score).toBe(0);
    expect(started.players[1].score).toBe(0);
    expect(started.players.every((player) => player.ready === false)).toBe(true);
    for (let i = 1; i < started.tiles.length; i++) {
      expect(started.tiles[i].col).not.toBe(started.tiles[i - 1].col);
    }
    expect(reduce(guestReady, { type: "START" }, GUEST, 0)).toBe(guestReady);
  });

  test("state guard accepts a real round and a lobby with a seated guest", () => {
    expect(isPianoTapMultiplayerState(startMatch())).toBe(true);
    const joined = reduce(
      reduce(lobbyState(), { type: "READY" }, OWNER, 0),
      { type: "JOIN" },
      GUEST,
      0,
    );
    expect(isPianoTapMultiplayerState(joined)).toBe(true);
  });

  test("state guard rejects malformed states", () => {
    const started = startMatch();
    expect(isPianoTapMultiplayerState({ ...started, phase: "wat" })).toBe(false);
    expect(isPianoTapMultiplayerState({ ...started, tiles: [] })).toBe(false);
    expect(isPianoTapMultiplayerState({ ...started, players: started.players.slice(1) })).toBe(false);
    expect(isPianoTapMultiplayerState({ ...started, guestId: OWNER })).toBe(false);
  });
});

describe("play and elimination", () => {
  test("correct TAP scores the sender and advances once", () => {
    const state = matchWith([2, 0, 1], 160, 0);
    expect(isPianoTapMultiplayerState(state)).toBe(true);
    expect(
      validatePianoTapMultiplayerAction(
        state,
        { type: "TAP", col: 2, targetIndex: 0 },
        GUEST,
        0,
      ),
    ).toBe(true);
    const next = reduce(state, { type: "TAP", col: 2, targetIndex: 0 }, GUEST, 0);
    expect(next).not.toBe(state);
    expect(next.players[1].score).toBe(1);
    expect(next.players[1].lastTargetIndex).toBe(0);
    expect(next.nextIndex).toBe(1);
    expect(next.phase).toBe("playing");
  });

  test("wrong TAP eliminates that player with reason wrong", () => {
    const state = matchWith([1, 2], 160, 0);
    const next = reduce(state, { type: "TAP", col: 0, targetIndex: 0 }, GUEST, 0);
    expect(next.phase).toBe("finished");
    expect(next.players[1].alive).toBe(false);
    expect(next.players[1].endReason).toBe("wrong");
    expect(next.result?.winnerId).toBe(OWNER);
    expect(next.result?.reason).toBe("last-standing");
  });

  test("stale targetIndex and taps below the bottom are rejected", () => {
    const state = matchWith([0, 1], 160, 0);
    expect(reduce(state, { type: "TAP", col: 0, targetIndex: 1 }, GUEST, 0)).toBe(state);

    const late = matchWith([0, 1], -100, 0);
    expect(tileY(0, late.scroll)).toBeGreaterThan(720);
    expect(reduce(late, { type: "TAP", col: 0, targetIndex: 0 }, GUEST, 0)).toBe(late);
  });

  test("batch scores two correct taps on one target and advances once", () => {
    const state = matchWith([2, 0, 1], 160, 0);
    const next = resolvePianoTapBatch(state, [
      { senderId: OWNER, action: { type: "TAP", col: 2, targetIndex: 0 } },
      { senderId: GUEST, action: { type: "TAP", col: 2, targetIndex: 0 } },
    ]);
    expect(next.players[0].score).toBe(1);
    expect(next.players[1].score).toBe(1);
    expect(next.nextIndex).toBe(1);
    expect(next.phase).toBe("playing");
  });

  test("batch duplicate taps from one player score once", () => {
    const state = matchWith([2, 0, 1], 160, 0);
    const next = resolvePianoTapBatch(state, [
      { senderId: GUEST, action: { type: "TAP", col: 2, targetIndex: 0 } },
      { senderId: GUEST, action: { type: "TAP", col: 2, targetIndex: 0 } },
    ]);
    expect(next.players[1].score).toBe(1);
    expect(next.nextIndex).toBe(1);
  });

  test("batch one correct plus one wrong scores the winner and eliminates the other", () => {
    const state = matchWith([2, 0, 1], 160, 0);
    const next = resolvePianoTapBatch(state, [
      { senderId: OWNER, action: { type: "TAP", col: 2, targetIndex: 0 } },
      { senderId: GUEST, action: { type: "TAP", col: 0, targetIndex: 0 } },
    ]);
    expect(next.players[0].score).toBe(1);
    expect(next.players[1].alive).toBe(false);
    expect(next.players[1].endReason).toBe("wrong");
    expect(next.nextIndex).toBe(1);
    expect(next.phase).toBe("finished");
    expect(next.result?.winnerId).toBe(OWNER);
  });

  test("batch two wrong taps ends with score comparison", () => {
    const state = matchWith([2, 0, 1], 160, 0);
    const led: PianoTapMultiplayerState = {
      ...state,
      players: [
        { ...state.players[0], score: 5 },
        { ...state.players[1], score: 2 },
      ],
    };
    const next = resolvePianoTapBatch(led, [
      { senderId: OWNER, action: { type: "TAP", col: 0, targetIndex: 0 } },
      { senderId: GUEST, action: { type: "TAP", col: 1, targetIndex: 0 } },
    ]);
    expect(next.players[0].alive).toBe(false);
    expect(next.players[1].alive).toBe(false);
    expect(next.phase).toBe("finished");
    expect(next.result?.winnerId).toBe(OWNER);
    expect(next.result?.reason).toBe("both-out");
  });

  test("batch ignores spectator and stale taps", () => {
    const state = matchWith([2, 0, 1], 160, 0);
    const next = resolvePianoTapBatch(state, [
      { senderId: "spectator", action: { type: "TAP", col: 2, targetIndex: 0 } },
      { senderId: GUEST, action: { type: "TAP", col: 2, targetIndex: 1 } },
      { senderId: OWNER, action: { type: "TAP", col: 2, targetIndex: 0 } },
    ]);
    expect(next.players[0].score).toBe(1);
    expect(next.players[1].score).toBe(0);
    expect(next.nextIndex).toBe(1);
  });

  test("miss eliminates the player whose next target passes MISS_AT", () => {
    const base = matchWith([0, 1], 0, 1);
    const scored: PianoTapMultiplayerState = {
      ...base,
      players: base.players.map((player) => ({ ...player, lastTargetIndex: 0 })),
    };
    const next = advancePianoTapMultiplayer(scored, 0, 0);
    expect(next.phase).toBe("finished");
    expect(next.players.every((player) => player.alive === false)).toBe(true);
    expect(next.result?.reason).toBe("both-out");
  });

  test("one survivor finishes last-standing", () => {
    const base = matchWith([0, 1], 100, 1);
    const deadGuest: PianoTapMultiplayerState = {
      ...base,
      players: base.players.map((player) =>
        player.seat === 1
          ? { ...player, lastTargetIndex: 0 }
          : { ...player, alive: false, endReason: "miss" },
      ),
    };
    const next = advancePianoTapMultiplayer(deadGuest, 0, 0);
    expect(next.phase).toBe("finished");
    expect(next.result?.winnerId).toBe(OWNER);
    expect(next.result?.reason).toBe("last-standing");
  });

  test("both out on the same tick compares scores and ties draw", () => {
    const base = matchWith([0, 1], 0, 1);
    const tied: PianoTapMultiplayerState = {
      ...base,
      players: base.players.map((player) => ({
        ...player,
        score: 4,
        lastTargetIndex: 0,
      })),
    };
    const next = advancePianoTapMultiplayer(tied, 0, 0);
    expect(next.phase).toBe("finished");
    expect(next.result?.winnerId).toBeNull();
    expect(next.result?.reason).toBe("both-out");
    expect(next.result?.finalScores[OWNER]).toBe(4);
    expect(next.result?.finalScores[GUEST]).toBe(4);
  });

  test("advance scrolls without finishing before the miss threshold", () => {
    const state = matchWith([0, 1], 100, 0);
    const next = advancePianoTapMultiplayer(state, 0.1, 0);
    expect(next.phase).toBe("playing");
    expect(next.scroll).toBeCloseTo(100 + speedFor(0) * 0.1, 5);
  });

  test("spectator actions are rejected", () => {
    const started = startMatch();
    expect(
      reduce(started, { type: "TAP", col: 0, targetIndex: 0 }, "spectator", 0),
    ).toBe(started);
    expect(reduce(started, { type: "READY" }, "spectator", 0)).toBe(started);
    expect(reduce(started, { type: "START" }, "spectator", 0)).toBe(started);
    expect(
      reduce(started, { type: "PLAYER_LEFT", playerId: "spectator" }, OWNER, 0),
    ).toBe(started);
  });

  test("action guard rejects malformed TAP payloads", () => {
    expect(isPianoTapMultiplayerAction({ type: "TAP", col: 0, targetIndex: 0 })).toBe(true);
    expect(isPianoTapMultiplayerAction({ type: "TAP", col: 4, targetIndex: 0 })).toBe(false);
    expect(isPianoTapMultiplayerAction({ type: "TAP", col: 0 })).toBe(false);
    expect(isPianoTapMultiplayerAction({ type: "NOPE" })).toBe(false);
  });
});

describe("pause, leave, and rematch", () => {
  test("OWNER pause/resume requires both seats alive; resume with an inactive seat stays paused", () => {
    const started = startMatch();
    const paused = reduce(started, { type: "PAUSE" }, OWNER, 0);
    expect(paused.phase).toBe("paused");
    expect(paused.pauseReason).toBe("host-minimized");

    expect(reduce(paused, { type: "RESUME" }, GUEST, 0)).toBe(paused);
    const resumed = reduce(paused, { type: "RESUME" }, OWNER, 0);
    expect(resumed.phase).toBe("playing");
    expect(resumed.pauseReason).toBeNull();

    const inactiveGuest: PianoTapMultiplayerState = {
      ...paused,
      players: paused.players.map((player) =>
        player.seat === 2
          ? { ...player, alive: false, endReason: "left" }
          : player,
      ),
    };
    expect(reduce(inactiveGuest, { type: "RESUME" }, OWNER, 0)).toBe(inactiveGuest);
  });

  test("PLAYER_LEFT keeps the same id inactive, pauses, and rejects JOIN while paused", () => {
    const started = startMatch();
    const left = reduce(started, { type: "PLAYER_LEFT", playerId: GUEST }, OWNER, 0);
    expect(left.phase).toBe("paused");
    expect(left.pauseReason).toBe("opponent-left");
    expect(left.players[1].id).toBe(GUEST);
    expect(left.players[1].alive).toBe(false);
    expect(left.players[1].endReason).toBe("left");
    expect(reduce(left, { type: "JOIN" }, "new-guest", 0)).toBe(left);
    expect(reduce(left, { type: "PLAYER_LEFT", playerId: GUEST }, GUEST, 0)).toBe(left);
  });

  test("same-ID RESUME_PLAYER reactivates the seat and resumes with scores kept", () => {
    const started = startMatch();
    const scoredGuest: PianoTapMultiplayerState = {
      ...started,
      players: started.players.map((player) =>
        player.seat === 2 ? { ...player, score: 3 } : player,
      ),
    };
    const left = reduce(scoredGuest, { type: "PLAYER_LEFT", playerId: GUEST }, OWNER, 0);
    expect(left.phase).toBe("paused");
    expect(isPianoTapMultiplayerState(left)).toBe(true);
    expect(left.players[0].alive).toBe(true);
    expect(left.players[1].id).toBe(GUEST);
    expect(
      validatePianoTapMultiplayerAction(
        left,
        { type: "RESUME_PLAYER", playerId: GUEST },
        OWNER,
        0,
      ),
    ).toBe(true);
    const resumed = reduce(left, { type: "RESUME_PLAYER", playerId: GUEST }, OWNER, 0);
    expect(resumed.phase).toBe("playing");
    expect(resumed.pauseReason).toBeNull();
    expect(resumed.players[1].alive).toBe(true);
    expect(resumed.players[1].endReason).toBeNull();
    expect(resumed.players[1].score).toBe(3);
    expect(reduce(left, { type: "RESUME_PLAYER", playerId: GUEST }, GUEST, 0)).toBe(left);
  });

  test("OWNER END_ROUND finishes a paused round with the remaining player", () => {
    const started = startMatch();
    const left = reduce(started, { type: "PLAYER_LEFT", playerId: GUEST }, OWNER, 0);
    const ended = reduce(left, { type: "END_ROUND" }, OWNER, 0);
    expect(ended.phase).toBe("finished");
    expect(ended.result?.winnerId).toBe(OWNER);
    expect(ended.result?.reason).toBe("player-left");
  });

  test("OWNER REMATCH starts a fresh round with the same seats", () => {
    const started = matchWith([1, 2], 160, 0);
    const scored: PianoTapMultiplayerState = {
      ...started,
      players: started.players.map((player) =>
        player.seat === 2 ? { ...player, score: 4 } : player,
      ),
    };
    const finished = reduce(scored, { type: "TAP", col: 0, targetIndex: 0 }, GUEST, 0);
    expect(finished.phase).toBe("finished");
    const rematch = reduce(finished, { type: "REMATCH" }, OWNER, 2_000);
    expect(rematch.phase).toBe("playing");
    expect(rematch.players[0].score).toBe(0);
    expect(rematch.players[1].score).toBe(0);
    expect(rematch.players[0].alive).toBe(true);
    expect(rematch.players[1].alive).toBe(true);
    expect(rematch.tiles).toHaveLength(TILE_COUNT);
    expect(rematch.result).toBeNull();
    expect(reduce(finished, { type: "REMATCH" }, GUEST, 0)).toBe(finished);
  });

  test("OWNER BACK_TO_LOBBY clears seat 2 and returns to lobby", () => {
    const started = matchWith([1, 2], 160, 0);
    const finished = reduce(started, { type: "TAP", col: 0, targetIndex: 0 }, GUEST, 0);
    const lobby = reduce(finished, { type: "BACK_TO_LOBBY" }, OWNER, 0);
    expect(lobby.phase).toBe("lobby");
    expect(lobby.guestId).toBeNull();
    expect(lobby.players[1].id).toBeNull();
    expect(lobby.tiles).toHaveLength(0);
    expect(lobby.result).toBeNull();
    expect(reduce(lobby, { type: "BACK_TO_LOBBY" }, OWNER, 0)).toBe(lobby);
  });

  test("guests cannot pause, resume, end, rematch, or return to lobby", () => {
    const started = startMatch();
    expect(reduce(started, { type: "PAUSE" }, GUEST, 0)).toBe(started);
    expect(reduce(started, { type: "RESUME" }, GUEST, 0)).toBe(started);
    expect(reduce(started, { type: "END_ROUND" }, GUEST, 0)).toBe(started);
    expect(reduce(started, { type: "REMATCH" }, GUEST, 0)).toBe(started);
    expect(reduce(started, { type: "BACK_TO_LOBBY" }, GUEST, 0)).toBe(started);
  });
});
