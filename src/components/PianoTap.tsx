import { useCallback, useEffect, useRef, useState } from "react";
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
  advance,
  createPreviewState,
  guideFor,
  startRun,
  tapColumn,
  type EndReason,
  type Phase,
  type PianoTapState,
} from "../utils/pianoTap";
import { createSoundEffects, type SoundEffects } from "../utils/audio";
import { usePianoTapStore } from "../store/pianoTapStore";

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

interface UiState {
  score: number;
  phase: Phase;
  reason: EndReason | null;
  newRecord: boolean;
}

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

function draw(ctx: CanvasRenderingContext2D, state: PianoTapState): void {
  ctx.save();
  if (state.shake > 0) {
    ctx.translate(
      (Math.random() - 0.5) * state.shake,
      (Math.random() - 0.5) * state.shake,
    );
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

export default function PianoTap() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef<PianoTapState>(createPreviewState());
  const audioRef = useRef<SoundEffects | null>(null);
  const copiedTimerRef = useRef<number | null>(null);

  const best = usePianoTapStore((state) => state.best);
  const muted = usePianoTapStore((state) => state.muted);
  const setBest = usePianoTapStore((state) => state.setBest);
  const toggleMuted = usePianoTapStore((state) => state.toggleMuted);

  const bestRef = useRef(best);
  const mutedRef = useRef(muted);

  const [ui, setUi] = useState<UiState>({
    score: 0,
    phase: "ready",
    reason: null,
    newRecord: false,
  });
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    bestRef.current = best;
  }, [best]);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  const finishRun = useCallback(
    (state: PianoTapState) => {
      const isRecord = state.score > bestRef.current;
      if (isRecord) {
        bestRef.current = state.score;
        setBest(state.score);
      }
      setUi({
        score: state.score,
        phase: "over",
        reason: state.reason,
        newRecord: isRecord,
      });
    },
    [setBest],
  );

  const startNewRun = useCallback(() => {
    stateRef.current = startRun();
    setUi({ score: 0, phase: "playing", reason: null, newRecord: false });
  }, []);

  const handleTap = useCallback(
    (col: number) => {
      const current = stateRef.current;
      if (current.phase === "ready") {
        startNewRun();
        return;
      }
      if (current.phase !== "playing") return;

      const next = tapColumn(current, col);
      if (next === current) return;
      stateRef.current = next;

      if (next.phase === "over") {
        if (next.reason === "wrong") audioRef.current?.wrong();
        finishRun(next);
        return;
      }

      audioRef.current?.tap(next.score - 1);
      setUi((previous) => ({ ...previous, score: next.score, phase: "playing" }));
    },
    [finishRun, startNewRun],
  );

  useEffect(() => {
    audioRef.current = createSoundEffects(() => mutedRef.current);
    return () => {
      audioRef.current?.dispose();
      audioRef.current = null;
    };
  }, []);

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
    let last = performance.now();

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min((now - last) / 16.666, 2.5);
      last = now;

      let frame = stateRef.current;
      if (frame.phase === "playing") {
        const next = advance(frame, dt);
        stateRef.current = next;
        frame = next;
        if (next.phase === "over") {
          if (next.reason === "miss") audioRef.current?.miss();
          finishRun(next);
        }
      }

      draw(ctx, frame);

      if (frame.shake > 0) {
        stateRef.current = { ...frame, shake: Math.max(0, frame.shake * 0.86) };
      }
    };

    raf = requestAnimationFrame(loop);
    const onVisibility = () => {
      last = performance.now();
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", fit);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [finishRun]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();

      if (key === " ") {
        event.preventDefault();
        if (
          stateRef.current.phase === "ready" ||
          stateRef.current.phase === "over"
        ) {
          startNewRun();
        }
        return;
      }

      if (key === "enter") {
        event.preventDefault();
        if (stateRef.current.phase === "over") startNewRun();
        return;
      }

      const col = KEY_COLUMNS[key];
      if (col === undefined) return;
      event.preventDefault();
      if (event.repeat) return;
      handleTap(col);
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleTap, startNewRun]);

  useEffect(
    () => () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
    },
    [],
  );

  const shareScore = useCallback(async () => {
    const text = `Piano Tap — ${ui.score} tiles\n${window.location.href}`;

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
  }, [ui.score]);

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest("button")) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width) return;

    const x = ((event.clientX - rect.left) / rect.width) * WIDTH;
    handleTap(Math.floor(x / COL_W));
  };

  return (
    <div className="wrap" id="wrap" onPointerDown={handlePointerDown}>
      <canvas ref={canvasRef} width={WIDTH} height={HEIGHT} />

      <div className="hud">
        <div className="hud-item">
          <small>TILES</small>
          <span>{ui.score}</span>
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

      {ui.phase === "ready" && (
        <div className="overlay">
          <div className="icon-big">🎹</div>
          <div className="title">
            <span>PIANO TAP</span>
            <span className="sub">TAP · FAST · NEVER WHITE</span>
          </div>
          <div className="tip">
            Smash the <b>lowest black tile</b> — miss it and the board rolls past
            you.
            <br />
            Touch the white and you are out.
            <br />
            Keyboard: <b>D F J K</b> or <b>1 2 3 4</b>
          </div>
          <div className="best">
            {best > 0 ? `Best: ${best}` : "First time!"}
          </div>
          <div className="btn-row">
            <button
              className="btn-primary"
              type="button"
              onClick={(event) => {
                event.currentTarget.blur();
                startNewRun();
              }}
            >
              START
            </button>
          </div>
        </div>
      )}

      {ui.phase === "over" && (
        <div className="overlay">
          <div className="medal">
            {ui.newRecord ? "👑" : ui.score >= 40 ? "🥇" : "🥉"}
          </div>
          <div className="over-title">GAME OVER</div>
          <div className="over-reason">
            {ui.reason === "wrong"
              ? "You tapped a white tile."
              : "You missed the next tile."}
          </div>
          <div className="score-final">{ui.score}</div>
          {ui.newRecord && <div className="new-record">🏆 NEW RECORD!</div>}
          <div className="best">Best: {best}</div>
          <div className="btn-row">
            <button
              className="btn-primary"
              type="button"
              onClick={(event) => {
                event.currentTarget.blur();
                startNewRun();
              }}
            >
              PLAY AGAIN
            </button>
            <button
              className="btn-ghost"
              type="button"
              onClick={(event) => {
                event.currentTarget.blur();
                void shareScore();
              }}
            >
              {copied ? "Copied!" : "SHARE SCORE"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}