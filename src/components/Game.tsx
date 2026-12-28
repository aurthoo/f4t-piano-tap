import { useCallback, useEffect, useRef, useState } from "react";
import {
  BALL_R,
  H,
  PADDLE_W,
  PLAY_L,
  PLAY_R,
  PADDLE_Y,
  ROW_COLORS,
  TOP_H,
  W,
  createWorld,
  launch,
  prepareServe,
  startWorld,
  step,
  type BreakoutEvent,
  type BreakoutWorld,
  type GamePhase,
  type GameResult,
  type InputState,
} from "../utils/breakout";
import { useGameStore } from "../store/gameStore";

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawBreakout(
  ctx: CanvasRenderingContext2D,
  world: BreakoutWorld,
): void {
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#1d2a44");
  bg.addColorStop(1, "#283a52");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = "rgba(255,255,255,.06)";
  for (let i = 0; i < 30; i++) {
    const x = (i * 137) % W;
    const y = (i * 89 + 30) % H;
    ctx.fillRect(x, y, 2, 2);
  }

  ctx.strokeStyle = "rgba(255,255,255,.25)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(PLAY_L, H);
  ctx.lineTo(PLAY_L, TOP_H);
  ctx.lineTo(PLAY_R, TOP_H);
  ctx.lineTo(PLAY_R, H);
  ctx.stroke();

  for (const brick of world.bricks) {
    if (!brick.alive) continue;
    ctx.fillStyle = ROW_COLORS[brick.row % ROW_COLORS.length];
    roundedRect(ctx, brick.x, brick.y, brick.w, brick.h, 4);
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,.25)";
    roundedRect(ctx, brick.x + 2, brick.y + 2, brick.w - 4, 4, 2);
    ctx.fill();
  }

  ctx.save();
  ctx.shadowColor = "#ffd76e";
  ctx.shadowBlur = 12;
  ctx.fillStyle = "#f0f4f8";
  roundedRect(ctx, world.paddle.x, PADDLE_Y, PADDLE_W, 14, 7);
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = "#ff9f1c";
  roundedRect(
    ctx,
    world.paddle.x + PADDLE_W / 2 - 14,
    PADDLE_Y + 9,
    28,
    4,
    2,
  );
  ctx.fill();

  for (const point of world.trail) {
    ctx.fillStyle = `rgba(255,215,110,${point.life * 0.35})`;
    ctx.beginPath();
    ctx.arc(
      point.x,
      point.y,
      BALL_R * point.life * 0.8,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }

  ctx.save();
  ctx.shadowColor = "#fff";
  ctx.shadowBlur = 10;
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.arc(world.ball.x, world.ball.y, BALL_R, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  for (const particle of world.particles) {
    ctx.globalAlpha = Math.max(0, particle.life);
    ctx.fillStyle = particle.color;
    ctx.fillRect(particle.x, particle.y, particle.size, particle.size);
    ctx.globalAlpha = 1;
  }

  if (world.phase === "serve") {
    ctx.fillStyle = "rgba(255,255,255,.7)";
    ctx.font = "600 13px -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("CLICK OR PRESS SPACE TO LAUNCH", W / 2, PADDLE_Y - 36);
  }
}

export default function Game() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<BreakoutWorld | null>(null);
  const keysRef = useRef<InputState>({ left: false, right: false });
  const bestRef = useRef(0);
  const mutedRef = useRef(false);
  const audioRef = useRef<AudioContext | null>(null);

  const best = useGameStore((state) => state.best);
  const muted = useGameStore((state) => state.muted);
  const setBest = useGameStore((state) => state.setBest);
  const toggleMuted = useGameStore((state) => state.toggleMuted);

  const [hud, setHud] = useState({ score: 0, level: 1, lives: 3 });
  const [phase, setPhase] = useState<GamePhase>("ready");
  const [final, setFinal] = useState<GameResult | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    bestRef.current = best;
  }, [best]);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  const beep = useCallback(
    (
      freq: number,
      duration: number,
      type: OscillatorType = "sine",
      volume = 0.12,
    ) => {
      if (mutedRef.current) return;
      try {
        const AudioCtor =
          window.AudioContext ??
          (window as Window & { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (!AudioCtor) return;

        audioRef.current ??= new AudioCtor();
        const audio = audioRef.current;
        if (audio.state === "suspended") void audio.resume();

        const oscillator = audio.createOscillator();
        const gain = audio.createGain();
        oscillator.type = type;
        oscillator.frequency.value = freq;
        gain.gain.setValueAtTime(volume, audio.currentTime);
        gain.gain.exponentialRampToValueAtTime(
          0.001,
          audio.currentTime + duration,
        );
        oscillator.connect(gain).connect(audio.destination);
        oscillator.start();
        oscillator.stop(audio.currentTime + duration);
      } catch {
        // Audio is optional; game play continues without it.
      }
    },
    [],
  );

  const playEvent = useCallback(
    (event: BreakoutEvent) => {
      switch (event.type) {
        case "paddle":
          beep(440, 0.06, "square", 0.08);
          break;
        case "wall":
          beep(320, 0.04, "sine", 0.05);
          break;
        case "brick":
          beep(520 + (event.row ?? 0) * 60, 0.06, "square", 0.07);
          break;
        case "lose":
          beep(200, 0.25, "sawtooth", 0.13);
          window.setTimeout(() => beep(120, 0.35, "sawtooth", 0.12), 140);
          break;
        case "level":
          [523, 659, 784].forEach((freq, index) => {
            window.setTimeout(() => beep(freq, 0.14, "sine", 0.1), index * 110);
          });
          break;
      }
    },
    [beep],
  );

  const sync = useCallback((world: BreakoutWorld) => {
    setHud((previous) =>
      previous.score === world.score &&
      previous.level === world.level &&
      previous.lives === world.lives
        ? previous
        : { score: world.score, level: world.level, lives: world.lives },
    );
    setPhase((previous) => (previous === world.phase ? previous : world.phase));
  }, []);

  const startGame = useCallback(() => {
    const world = startWorld(bestRef.current);
    worldRef.current = world;
    setHud({ score: 0, level: 1, lives: 3 });
    setFinal(null);
    setCopied(false);
    setPhase("serve");
  }, []);

  const continueLevel = useCallback(() => {
    const world = worldRef.current;
    if (!world) return;
    prepareServe(world);
    setPhase("serve");
  }, []);

  const shareScore = useCallback(async () => {
    const world = worldRef.current;
    if (!world) return;

    const text = `Breakout — ${world.score} points (Level ${world.level})\n${window.location.href}`;

    const done = () => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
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
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const fit = () => {
      const dpr = window.devicePixelRatio || 1;
      canvas.width = W * dpr;
      canvas.height = H * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    fit();
    window.addEventListener("resize", fit);

    if (!worldRef.current) worldRef.current = createWorld(bestRef.current);

    let last = performance.now();
    let raf = 0;

    const loop = (time: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min((time - last) / 16.666, 2.5);
      last = time;

      const world = worldRef.current;
      if (!world) return;

      try {
        const { events, result } = step(world, dt, keysRef.current);
        for (const event of events) playEvent(event);
        drawBreakout(ctx, world);

        if (result) {
          setFinal(result);
          if (result.isRecord) setBest(result.best);
        }

        sync(world);
      } catch (error) {
        console.error(error);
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
  }, [playEvent, setBest, sync]);

  const pointerX = (clientX: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return 0;
    const rect = canvas.getBoundingClientRect();
    return ((clientX - rect.left) / rect.width) * W;
  };

  const movePaddleTo = (world: BreakoutWorld, x: number) => {
    const nextX = Math.max(
      PLAY_L,
      Math.min(PLAY_R - PADDLE_W, x - PADDLE_W / 2),
    );
    world.paddle.vx = (nextX - world.paddle.x) * 0.25;
    world.paddle.x = nextX;
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const world = worldRef.current;
    if (!world) return;
    if (world.phase !== "serve" && world.phase !== "playing") return;
    movePaddleTo(world, pointerX(event.clientX));
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest("button")) return;

    const world = worldRef.current;
    if (!world) return;

    if (world.phase === "serve") {
      launch(world);
      playEvent({ type: "paddle" });
    } else if (world.phase === "playing") {
      movePaddleTo(world, pointerX(event.clientX));
    }
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code === "ArrowLeft" || event.code === "KeyA") {
        keysRef.current.left = true;
        event.preventDefault();
      }
      if (event.code === "ArrowRight" || event.code === "KeyD") {
        keysRef.current.right = true;
        event.preventDefault();
      }
      if (event.code !== "Space") return;

      event.preventDefault();
      const world = worldRef.current;
      if (!world) return;

      if (world.phase === "ready") startGame();
      else if (world.phase === "serve") {
        launch(world);
        playEvent({ type: "paddle" });
      } else if (world.phase === "over") startGame();
      else if (world.phase === "levelup") continueLevel();
    };

    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === "ArrowLeft" || event.code === "KeyA") {
        keysRef.current.left = false;
      }
      if (event.code === "ArrowRight" || event.code === "KeyD") {
        keysRef.current.right = false;
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [startGame, playEvent, continueLevel]);

  return (
    <div
      className="wrap"
      id="wrap"
      ref={wrapRef}
      onPointerMove={handlePointerMove}
      onPointerDown={handlePointerDown}
    >
      <canvas ref={canvasRef} width={W} height={H} />

      <div className="hud">
        <div className="hud-item">
          <small>SCORE</small>
          <span>{hud.score}</span>
        </div>
        <div className="hud-item">
          <small>LEVEL</small>
          <span>{hud.level}</span>
        </div>
        <div className="hud-item">
          <small>LIVES</small>
          <span>{"❤".repeat(Math.max(0, hud.lives))}</span>
        </div>
      </div>

      <button
        id="mute-btn"
        type="button"
        title="Toggle sound"
        onClick={(event) => {
          event.currentTarget.blur();
          toggleMuted();
        }}
      >
        {muted ? "🔇" : "🔊"}
      </button>

      {phase === "ready" && (
        <div className="overlay">
          <div className="icon-big">🧱</div>
          <div className="title">
            <span>BREAKOUT</span>
            <span className="sub">SMASH EVERY BRICK</span>
          </div>
          <div className="tip">
            Move with <b>mouse</b> / <b>touch</b> / <b>arrow keys</b>
            <br />
            Click or press <b>SPACE</b> to launch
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
                startGame();
              }}
            >
              START
            </button>
          </div>
        </div>
      )}

      {phase === "over" && final && (
        <div className="overlay">
          <div className="medal">{final.medal}</div>
          <div className="score-final">{final.score}</div>
          {final.isRecord && <div className="new-record">🏆 NEW RECORD!</div>}
          <div className="best">Best: {final.best}</div>
          <div className="btn-row">
            <button
              className="btn-primary"
              type="button"
              onClick={(event) => {
                event.currentTarget.blur();
                startGame();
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

      {phase === "levelup" && (
        <div className="overlay">
          <div className="medal">⚡</div>
          <div className="title" style={{ fontSize: 30 }}>
            LEVEL {hud.level}
          </div>
          <div className="tip">Ball gets faster. Bricks get tougher.</div>
          <div className="btn-row">
            <button
              className="btn-primary"
              type="button"
              onClick={(event) => {
                event.currentTarget.blur();
                continueLevel();
              }}
            >
              CONTINUE
            </button>
          </div>
        </div>
      )}
    </div>
  );
}