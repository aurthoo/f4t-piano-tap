import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import {
  COLS,
  COL_W,
  CELL_H,
  ENTRY,
  HEIGHT,
  PAD_V,
  TILE_H,
  TILE_W,
  WIDTH,
  guideFor,
} from "../utils/pianoTap";
import { createSoundEffects, type SoundEffects } from "../utils/audio";
import { usePianoTapStore } from "../store/pianoTapStore";
import type { UsePianoTapMultiplayerResult } from "../hooks/usePianoTapMultiplayer";
import type {
  PianoTapMultiplayerState,
  PlayerSeatState,
} from "../utils/pianoTapMultiplayer";
import { profileUrl } from "../utils/profile";

const KEY_COLUMNS: Record<string, number> = {
  d: 0,
  f: 1,
  j: 2,
  k: 3,
  "1": 0,
  "2": 1,
  "3": 2,
  "4": 3,
};

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void {
  const r = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function draw(
  ctx: CanvasRenderingContext2D,
  state: PianoTapMultiplayerState | null,
): void {
  ctx.save();
  ctx.fillStyle = "#fcfcfd";
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  if (!state) {
    ctx.restore();
    return;
  }

  ctx.fillStyle = "#fcfcfd";
  ctx.fillRect(-40, -40, WIDTH + 80, HEIGHT + 80);

  const offset = state.scroll % CELL_H;
  ctx.strokeStyle = "#ececf2";
  ctx.lineWidth = 2;
  for (let y = -offset; y < HEIGHT + CELL_H; y += CELL_H) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(WIDTH, y);
    ctx.stroke();
  }

  ctx.strokeStyle = "#e4e4ec";
  for (let col = 1; col < COLS; col++) {
    ctx.beginPath();
    ctx.moveTo(col * COL_W, 0);
    ctx.lineTo(col * COL_W, HEIGHT);
    ctx.stroke();
  }

  const from = Math.max(0, state.nextIndex - 10);
  const to = Math.min(state.tiles.length - 1, state.nextIndex + 6);
  const guide = guideFor(state.nextIndex);

  for (let i = from; i <= to; i++) {
    const tile = state.tiles[i];
    if (!tile) continue;

    const y = ENTRY - state.scroll + CELL_H * i;
    const top = y - TILE_H / 2;
    if (top > HEIGHT + CELL_H || top + TILE_H < -CELL_H) continue;

    const x = tile.col * COL_W + PAD_V;
    ctx.beginPath();
    roundedRect(ctx, x, top, TILE_W, TILE_H, 12);
    ctx.fillStyle = i < state.nextIndex ? "#d9d9e2" : "#17171a";
    ctx.fill();

    if (i === state.nextIndex && guide > 0) {
      ctx.strokeStyle = `rgba(74,144,255,${(guide * 0.95).toFixed(2)})`;
      ctx.lineWidth = 4;
      ctx.stroke();
    }
    if (i < state.nextIndex && i >= state.nextIndex - 2) {
      ctx.strokeStyle = "rgba(74,144,255,.35)";
      ctx.lineWidth = 3;
      ctx.stroke();
    }
  }

  ctx.restore();
}

function StatusOverlay({
  icon,
  title,
  subtitle,
  children,
}: {
  icon: string;
  title: string;
  subtitle: string;
  children?: ReactNode;
}) {
  return (
    <div className="overlay">
      <div className="icon-big">{icon}</div>
      <div className="title">
        <span>{title}</span>
        <span className="sub">{subtitle}</span>
      </div>
      {children}
    </div>
  );
}

function GameOverOverlay({
  localScore,
  opponentScore,
  best,
  title,
  line,
  isSeated,
  isOwner,
  copied,
  onRematch,
  onBackToLobby,
  onShare,
}: {
  localScore: number;
  opponentScore: number;
  best: number;
  title: string;
  line: string;
  isSeated: boolean;
  isOwner: boolean;
  copied: boolean;
  onRematch: () => void;
  onBackToLobby: () => void;
  onShare: () => void;
}) {
  // The overlay remounts per finished round, so this baseline is the best
  // score before the round that just ended.
  const [newRecord] = useState(() => localScore > best);

  return (
    <div className="overlay">
      <div className="medal">
        {newRecord ? "👑" : localScore >= 40 ? "🥇" : "🥉"}
      </div>
      <div className="over-title">{title}</div>
      <div className="over-reason">{line}</div>
      <div className="score-final">{localScore}</div>
      <div className="multi-score">
        You {localScore} · Opponent {opponentScore}
      </div>
      {newRecord && <div className="new-record">🏆 NEW RECORD!</div>}
      <div className="best">Best: {best}</div>
      <div className="btn-row">
        {isSeated && (
          <button
            className="btn-primary"
            type="button"
            onClick={(event) => {
              event.currentTarget.blur();
              onRematch();
            }}
          >
            REMATCH
          </button>
        )}
        {isOwner && (
          <button
            className="btn-ghost"
            type="button"
            onClick={(event) => {
              event.currentTarget.blur();
              onBackToLobby();
            }}
          >
            BACK TO LOBBY
          </button>
        )}
        <button
          className="btn-ghost"
          type="button"
          onClick={(event) => {
            event.currentTarget.blur();
            onShare();
          }}
        >
          {copied ? "Copied!" : "SHARE SCORE"}
        </button>
      </div>
    </div>
  );
}

export default function MultiplayerPianoTap({
  room,
}: {
  room: UsePianoTapMultiplayerResult;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef<PianoTapMultiplayerState | null>(null);
  const audioRef = useRef<SoundEffects | null>(null);
  const copiedTimerRef = useRef<number | null>(null);
  const prevAliveRef = useRef<boolean | null>(null);

  const best = usePianoTapStore((state) => state.best);
  const muted = usePianoTapStore((state) => state.muted);
  const setBest = usePianoTapStore((state) => state.setBest);
  const toggleMuted = usePianoTapStore((state) => state.toggleMuted);

  const [copied, setCopied] = useState(false);

  const snapshot = room.snapshot;
  const state = snapshot?.state ?? null;
  const phase = state?.phase ?? null;
  const localPlayer: PlayerSeatState | null = room.seat
    ? state?.players[room.seat - 1] ?? null
    : null;
  const opponentPlayer: PlayerSeatState | null = room.seat
    ? state?.players[room.seat === 1 ? 1 : 0] ?? null
    : null;
  const localScore = localPlayer?.score ?? 0;
  const opponentScore = opponentPlayer?.score ?? 0;
  const bothSeated = state
    ? state.players[0].id !== null && state.players[1].id !== null
    : false;
  const bothAlive = state
    ? state.players[0].id !== null &&
      state.players[1].id !== null &&
      state.players[0].alive &&
      state.players[1].alive
    : false;
  const bothReady = state
    ? state.players[0].ready && state.players[1].ready
    : false;
  const hasOpenSeat = state
    ? state.players[0].id === null || state.players[1].id === null
    : false;
  const canStart =
    room.isOwner && room.isSeated && phase === "lobby" && bothSeated && bothReady;
  const canResume =
    room.isOwner && phase === "paused" && bothAlive;
  const showLobby = room.status === "lobby" && phase === "lobby";
  const showStatus =
    room.status === "connecting" ||
    room.status === "synchronizing" ||
    room.status === "host-lost" ||
    room.status === "error";

  useEffect(() => {
    audioRef.current = createSoundEffects(() => muted);
    return () => {
      audioRef.current?.dispose();
      audioRef.current = null;
    };
  }, [muted]);

  const subscribeSnapshot = room.subscribeSnapshot;
  const getSnapshot = room.getSnapshot;

  useEffect(() => {
    stateRef.current = getSnapshot()?.state ?? null;
    return subscribeSnapshot((snapshot) => {
      stateRef.current = snapshot?.state ?? null;
    });
  }, [subscribeSnapshot, getSnapshot]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const fit = () => {
      const dpr = window.devicePixelRatio || 1;
      canvas.width = WIDTH * dpr;
      canvas.height = HEIGHT * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    fit();
    window.addEventListener("resize", fit);

    let raf = 0;
    const loop = () => {
      draw(ctx, stateRef.current);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", fit);
    };
  }, []);

  useEffect(() => {
    if (phase === "finished" && localPlayer && localPlayer.score > best) {
      setBest(localPlayer.score);
    }
  }, [phase, localPlayer, best, setBest]);

  useEffect(() => {
    if (!localPlayer) {
      prevAliveRef.current = null;
      return;
    }
    if (prevAliveRef.current === true && localPlayer.alive === false) {
      if (localPlayer.endReason === "wrong") audioRef.current?.wrong();
      else if (localPlayer.endReason === "miss") audioRef.current?.miss();
    }
    prevAliveRef.current = localPlayer.alive;
  }, [localPlayer]);

  useEffect(
    () => () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
    },
    [],
  );

  const sendTap = useCallback(
    (col: number) => {
      const current = stateRef.current;
      if (!current || current.phase !== "playing") return;
      if (!room.isSeated || room.seat === null) return;
      const player = current.players[room.seat - 1];
      if (!player?.alive) return;
      if (current.nextIndex < 0 || current.nextIndex >= current.tiles.length) return;
      room.dispatch({ type: "TAP", col, targetIndex: current.nextIndex });
      audioRef.current?.tap(localScore);
    },
    [room, localScore],
  );

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (target.closest("button, .overlay")) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width) return;
    const x = ((event.clientX - rect.left) / rect.width) * WIDTH;
    const col = Math.floor(x / COL_W);
    if (col >= 0 && col < COLS) sendTap(col);
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) return;
      const col = KEY_COLUMNS[event.key.toLowerCase()];
      if (col === undefined) return;
      event.preventDefault();
      sendTap(col);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [sendTap]);

  const shareScore = useCallback(async () => {
    const text = `Piano Tap — ${localScore} tiles (opponent ${opponentScore})\n${window.location.href}`;

    const done = () => {
      setCopied(true);
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
      copiedTimerRef.current = window.setTimeout(() => setCopied(false), 1500);
    };

    const fallback = () => {
      const area = document.createElement("textarea");
      area.value = text;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      try {
        document.execCommand("copy");
        done();
      } catch {
        // Clipboard unavailable; leave the score on screen.
      }
      document.body.removeChild(area);
    };

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        done();
      } else {
        fallback();
      }
    } catch {
      fallback();
    }
  }, [localScore, opponentScore]);

  const join = () => room.dispatch({ type: "JOIN" });
  const toggleReady = () =>
    room.dispatch(localPlayer?.ready ? { type: "UNREADY" } : { type: "READY" });
  const start = () => room.dispatch({ type: "START" });
  const resume = () => room.dispatch({ type: "RESUME" });
  const endRound = () => room.dispatch({ type: "END_ROUND" });
  const backToLobby = () => room.dispatch({ type: "BACK_TO_LOBBY" });
  const rematch = () => room.dispatch({ type: "REMATCH" });

  const resultTitle = (() => {
    if (!state?.result) return "GAME OVER";
    if (state.result.winnerId === localPlayer?.id) return "YOU WIN";
    if (state.result.winnerId && state.result.winnerId !== localPlayer?.id) {
      return "OPPONENT WINS";
    }
    return "DOUBLE KNOCKOUT";
  })();

  const resultLine = (() => {
    if (!localPlayer) return "Spectating the final board.";
    if (localPlayer.endReason === "wrong") return "You tapped a white tile.";
    if (localPlayer.endReason === "miss") return "You missed the next tile.";
    if (localPlayer.endReason === "left") return "You left the round.";
    if (opponentPlayer?.endReason === "wrong") {
      return "Opponent tapped a white tile.";
    }
    if (opponentPlayer?.endReason === "miss") {
      return "Opponent missed the next tile.";
    }
    if (opponentPlayer?.endReason === "left") return "Opponent left the round.";
    return "Round finished.";
  })();

  return (
    <div className="wrap" id="wrap" onPointerDown={handlePointerDown}>
      <canvas ref={canvasRef} width={WIDTH} height={HEIGHT} />

      <div className="hud">
        <div className="hud-item">
          <small>{room.isSeated ? "YOU" : "P1"}</small>
          <span>
            {room.isSeated
              ? localScore
              : (state?.players[0].score ?? 0)}
          </span>
        </div>
        <div className="hud-item">
          <small>
            {room.isSeated ? (room.seat === 1 ? "P2" : "OPPONENT") : "P2"}
          </small>
          <span>
            {room.isSeated
              ? opponentScore
              : (state?.players[1].score ?? 0)}
          </span>
        </div>
        <div className="hud-item">
          <small>BEST</small>
          <span>{best}</span>
        </div>
      </div>

      <button
        id="mute-btn"
        type="button"
        aria-label={muted ? "Unmute sound" : "Mute sound"}
        onClick={(event) => {
          event.currentTarget.blur();
          toggleMuted();
        }}
      >
        {muted ? "🔇" : "🔊"}
      </button>

      {showStatus && (
        <StatusOverlay
          icon={
            room.status === "host-lost"
              ? "📡"
              : room.status === "error"
                ? "⚠️"
                : "⏳"
          }
          title={
            room.status === "host-lost"
              ? "HOST LOST"
              : room.status === "error"
                ? "ROOM ERROR"
                : room.status === "synchronizing"
                  ? "SYNCING"
                  : "CONNECTING"
          }
          subtitle={
            room.status === "host-lost"
              ? "Waiting for the room host to return."
              : room.status === "error"
                ? room.error ?? "The room hit an unexpected error."
                : room.status === "synchronizing"
                  ? "Waiting for the host's board."
                  : "Joining the room."
          }
        >
          {(room.status === "host-lost" || room.status === "error") && (
            <div className="btn-row">
              <button
                className="btn-primary"
                type="button"
                onClick={(event) => {
                  event.currentTarget.blur();
                  room.retry();
                }}
              >
                RETRY
              </button>
            </div>
          )}
        </StatusOverlay>
      )}

      {!showStatus && showLobby && (
        <div className="overlay lobby-overlay">
          <div className="icon-big">🎹</div>
          <div className="title">
            <span>PIANO TAP</span>
            <span className="sub">MULTIPLAYER LOBBY</span>
          </div>

          <div className="lobby-players">
            {room.participants.map((participant) => {
              const player = state?.players.find(
                (entry) => entry.id === participant.id,
              );
              const isLocal = participant.id === room.local?.id;
              return (
                <div
                  key={participant.id}
                  className={`player-chip${isLocal ? " local" : ""}`}
                >
                  <iframe
                    className="player-name-iframe"
                    title={`name-${participant.id}`}
                    src={profileUrl("name", participant.id, {
                      color: "#ffffff",
                      fontSize: "14px",
                      fontWeight: "bold",
                    })}
                    sandbox="allow-scripts allow-same-origin"
                    style={{ border: "none", background: "transparent" }}
                  />
                  <span className="player-role">
                    {participant.role === "OWNER" ? "HOST" : "GUEST"}
                  </span>
                  {player ? (
                    <span className="player-seat">Seat {player.seat}</span>
                  ) : (
                    <span className="player-spectator">Spectator</span>
                  )}
                  {player?.ready && <span className="ready-dot">Ready</span>}
                  {player && !player.alive && player.endReason && (
                    <span className="out-dot">Out</span>
                  )}
                </div>
              );
            })}
          </div>

          <div className="lobby-actions">
            {!room.isSeated && hasOpenSeat && (
              <button
                className="btn-primary"
                type="button"
                onClick={(event) => {
                  event.currentTarget.blur();
                  join();
                }}
              >
                JOIN SEAT
              </button>
            )}
            {room.isSeated && (
              <button
                className={localPlayer?.ready ? "btn-primary ready" : "btn-ghost"}
                type="button"
                onClick={(event) => {
                  event.currentTarget.blur();
                  toggleReady();
                }}
              >
                {localPlayer?.ready ? "READY ✓" : "I'M READY"}
              </button>
            )}
            {room.isOwner && canStart && (
              <button
                className="btn-primary"
                type="button"
                onClick={(event) => {
                  event.currentTarget.blur();
                  start();
                }}
              >
                START GAME
              </button>
            )}
            {room.isOwner && room.isSeated && !canStart && (
              <div className="tip">
                Waiting for both seats to be filled and ready.
              </div>
            )}
            {!room.isOwner && room.isSeated && (
              <div className="tip">Waiting for the host to start.</div>
            )}
            {!room.isSeated && !hasOpenSeat && (
              <div className="tip">
                No seats open — you are spectating.
              </div>
            )}
          </div>

          <div className="best">Best: {best}</div>
        </div>
      )}

      {!showStatus && !showLobby && phase === "paused" && (
        <div className="overlay">
          <div className="icon-big">⏸</div>
          <div className="title">
            <span>PAUSED</span>
            <span className="sub">
              {state?.pauseReason === "host-minimized"
                ? "The host minimized the room."
                : state?.pauseReason === "opponent-left"
                  ? "Your opponent left the room."
                  : "A player left the room."}
            </span>
          </div>
          {room.isOwner && canResume && (
            <button
              className="btn-primary"
              type="button"
              onClick={(event) => {
                event.currentTarget.blur();
                resume();
              }}
            >
              RESUME
            </button>
          )}
          {room.isOwner && (
            <div className="btn-row">
              <button
                className="btn-ghost"
                type="button"
                onClick={(event) => {
                  event.currentTarget.blur();
                  endRound();
                }}
              >
                END ROUND
              </button>
              <button
                className="btn-ghost"
                type="button"
                onClick={(event) => {
                  event.currentTarget.blur();
                  backToLobby();
                }}
              >
                BACK TO LOBBY
              </button>
            </div>
          )}
          {!room.isOwner && (
            <div className="tip">Waiting for the host to resume.</div>
          )}
        </div>
      )}

      {!showStatus && !showLobby && phase === "finished" && snapshot && (
        <GameOverOverlay
          key={`${phase}-${localScore}-${opponentScore}-${snapshot.state.result?.winnerId ?? ""}`}
          localScore={localScore}
          opponentScore={opponentScore}
          best={best}
          title={resultTitle}
          line={resultLine}
          isSeated={room.isSeated}
          isOwner={room.isOwner}
          copied={copied}
          onRematch={rematch}
          onBackToLobby={backToLobby}
          onShare={() => {
            void shareScore();
          }}
        />
      )}
    </div>
  );
}
