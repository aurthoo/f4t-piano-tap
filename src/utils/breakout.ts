export const W = 480;
export const H = 640;
export const WALL = 10;
export const TOP_H = 54;
export const PLAY_L = WALL;
export const PLAY_R = W - WALL;
export const PLAY_T = TOP_H;
export const PLAY_B = H - 14;

export const PADDLE_W = 84;
export const PADDLE_H = 14;
export const PADDLE_Y = PLAY_B - 26;
export const BALL_R = 7;

export const BRICK_COLS = 8;
export const BRICK_H = 22;
export const BRICK_GAP = 5;
export const BRICK_TOP = PLAY_T + 36;

export const ROW_COLORS = [
  "#e5484d",
  "#ff9f1c",
  "#ffd76e",
  "#7cb342",
  "#4db6ac",
] as const;

export type GamePhase = "ready" | "serve" | "playing" | "levelup" | "over";

export interface Brick {
  x: number;
  y: number;
  w: number;
  h: number;
  row: number;
  alive: boolean;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
  size: number;
}

export interface TrailPoint {
  x: number;
  y: number;
  life: number;
}

export interface Paddle {
  x: number;
  vx: number;
}

export interface Ball {
  x: number;
  y: number;
  vx: number;
  vy: number;
  speed: number;
}

export interface BreakoutWorld {
  phase: GamePhase;
  paddle: Paddle;
  ball: Ball;
  bricks: Brick[];
  particles: Particle[];
  trail: TrailPoint[];
  score: number;
  lives: number;
  level: number;
  best: number;
}

export interface BreakoutEvent {
  type: "paddle" | "wall" | "brick" | "lose" | "level";
  row?: number;
}

export interface GameResult {
  score: number;
  level: number;
  best: number;
  isRecord: boolean;
  medal: string;
}

export interface InputState {
  left: boolean;
  right: boolean;
}

export function baseSpeed(level: number): number {
  return 4.6 + (level - 1) * 0.55;
}

export function rowCount(level: number): number {
  return Math.min(3 + level, 5);
}

export function medalFor(score: number): string {
  if (score >= 1500) return "👑";
  if (score >= 800) return "🥇";
  if (score >= 400) return "🥈";
  if (score >= 150) return "🥉";
  return "🐣";
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function buildBricks(world: BreakoutWorld): void {
  const rows = rowCount(world.level);
  const bw =
    (PLAY_R - PLAY_L - BRICK_GAP * (BRICK_COLS - 1)) / BRICK_COLS;
  const bricks: Brick[] = [];

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < BRICK_COLS; col++) {
      bricks.push({
        x: PLAY_L + col * (bw + BRICK_GAP),
        y: BRICK_TOP + row * (BRICK_H + BRICK_GAP),
        w: bw,
        h: BRICK_H,
        row,
        alive: true,
      });
    }
  }

  world.bricks = bricks;
}

export function createWorld(best = 0): BreakoutWorld {
  const world: BreakoutWorld = {
    phase: "ready",
    paddle: { x: W / 2 - PADDLE_W / 2, vx: 0 },
    ball: {
      x: W / 2,
      y: PADDLE_Y - BALL_R - 1,
      vx: 0,
      vy: 0,
      speed: baseSpeed(1),
    },
    bricks: [],
    particles: [],
    trail: [],
    score: 0,
    lives: 3,
    level: 1,
    best,
  };

  buildBricks(world);
  return world;
}

export function startWorld(best: number): BreakoutWorld {
  const world = createWorld(best);
  world.phase = "serve";
  return world;
}

export function prepareServe(world: BreakoutWorld): void {
  world.ball.speed = baseSpeed(world.level);
  world.ball.vx = 0;
  world.ball.vy = 0;
  world.ball.x = world.paddle.x + PADDLE_W / 2;
  world.ball.y = PADDLE_Y - BALL_R - 1;
  world.phase = "serve";
}

export function launch(world: BreakoutWorld): void {
  if (world.phase !== "serve") return;

  const angle = Math.random() * 0.6 - 0.3 - Math.PI / 2;
  world.ball.vx = Math.cos(angle) * world.ball.speed;
  world.ball.vy = Math.sin(angle) * world.ball.speed;
  world.phase = "playing";
}

export function nextLevel(world: BreakoutWorld): void {
  world.level += 1;
  buildBricks(world);
  world.phase = "levelup";
}

export function finishGame(world: BreakoutWorld): GameResult {
  world.phase = "over";

  const isRecord = world.score > world.best;
  if (isRecord) world.best = world.score;

  return {
    score: world.score,
    level: world.level,
    best: world.best,
    isRecord,
    medal: medalFor(world.score),
  };
}

function spawnParticles(world: BreakoutWorld, brick: Brick): void {
  for (let i = 0; i < 10; i++) {
    world.particles.push({
      x: brick.x + brick.w / 2,
      y: brick.y + brick.h / 2,
      vx: (Math.random() - 0.5) * 5,
      vy: (Math.random() - 0.5) * 5 - 1,
      life: 1,
      color: ROW_COLORS[brick.row % ROW_COLORS.length],
      size: 2 + Math.random() * 3,
    });
  }
}

function loseLife(
  world: BreakoutWorld,
  events: BreakoutEvent[],
): GameResult | null {
  world.lives -= 1;
  events.push({ type: "lose" });

  if (world.lives <= 0) {
    return finishGame(world);
  }

  world.ball.vx = 0;
  world.ball.vy = 0;
  world.ball.x = world.paddle.x + PADDLE_W / 2;
  world.ball.y = PADDLE_Y - BALL_R - 1;
  world.phase = "serve";
  return null;
}

function updateEffects(world: BreakoutWorld, dt: number): void {
  for (let i = world.particles.length - 1; i >= 0; i--) {
    const particle = world.particles[i];
    particle.x += particle.vx * dt;
    particle.y += particle.vy * dt;
    particle.vy += 0.15 * dt;
    particle.life -= 0.045 * dt;
    if (particle.life <= 0) world.particles.splice(i, 1);
  }

  for (let i = world.trail.length - 1; i >= 0; i--) {
    const point = world.trail[i];
    point.life -= 0.08 * dt;
    if (point.life <= 0) world.trail.splice(i, 1);
  }
}

export function step(
  world: BreakoutWorld,
  dt: number,
  input: InputState,
): { events: BreakoutEvent[]; result: GameResult | null } {
  const events: BreakoutEvent[] = [];

  if (
    world.phase === "ready" ||
    world.phase === "over" ||
    world.phase === "levelup"
  ) {
    updateEffects(world, dt);
    return { events, result: null };
  }

  if (world.phase === "serve" || world.phase === "playing") {
    let kx = 0;
    if (input.left) kx -= 9 * dt;
    if (input.right) kx += 9 * dt;
    if (kx !== 0) {
      world.paddle.vx = kx;
      world.paddle.x = clamp(
        world.paddle.x + kx,
        PLAY_L,
        PLAY_R - PADDLE_W,
      );
    }
  }

  if (world.phase === "serve") {
    world.ball.x = world.paddle.x + PADDLE_W / 2;
    world.ball.y = PADDLE_Y - BALL_R - 1;
    updateEffects(world, dt);
    return { events, result: null };
  }

  world.ball.x += world.ball.vx * dt;
  world.ball.y += world.ball.vy * dt;

  world.trail.push({ x: world.ball.x, y: world.ball.y, life: 1 });
  if (world.trail.length > 14) world.trail.shift();

  if (world.ball.x - BALL_R < PLAY_L) {
    world.ball.x = PLAY_L + BALL_R;
    world.ball.vx = Math.abs(world.ball.vx);
    events.push({ type: "wall" });
  }
  if (world.ball.x + BALL_R > PLAY_R) {
    world.ball.x = PLAY_R - BALL_R;
    world.ball.vx = -Math.abs(world.ball.vx);
    events.push({ type: "wall" });
  }
  if (world.ball.y - BALL_R < PLAY_T) {
    world.ball.y = PLAY_T + BALL_R;
    world.ball.vy = Math.abs(world.ball.vy);
    events.push({ type: "wall" });
  }

  if (
    world.ball.vy > 0 &&
    world.ball.y + BALL_R >= PADDLE_Y &&
    world.ball.y + BALL_R <= PADDLE_Y + PADDLE_H + 10 &&
    world.ball.x >= world.paddle.x - BALL_R &&
    world.ball.x <= world.paddle.x + PADDLE_W + BALL_R
  ) {
    const off = clamp(
      (world.ball.x - (world.paddle.x + PADDLE_W / 2)) / (PADDLE_W / 2),
      -1,
      1,
    );
    const angle = off * 1.05;
    const speed = Math.min(
      world.ball.speed + Math.abs(world.paddle.vx) * 0.12,
      12,
    );
    world.ball.vx = Math.sin(angle) * speed;
    world.ball.vy = -Math.cos(angle) * speed;
    world.ball.y = PADDLE_Y - BALL_R;
    events.push({ type: "paddle" });
  }

  for (const brick of world.bricks) {
    if (!brick.alive) continue;

    const hit =
      world.ball.x + BALL_R > brick.x &&
      world.ball.x - BALL_R < brick.x + brick.w &&
      world.ball.y + BALL_R > brick.y &&
      world.ball.y - BALL_R < brick.y + brick.h;

    if (!hit) continue;

    brick.alive = false;

    const px = Math.min(
      world.ball.x + BALL_R - brick.x,
      brick.x + brick.w - (world.ball.x - BALL_R),
    );
    const py = Math.min(
      world.ball.y + BALL_R - brick.y,
      brick.y + brick.h - (world.ball.y - BALL_R),
    );

    if (px < py) world.ball.vx = -world.ball.vx;
    else world.ball.vy = -world.ball.vy;

    world.score += (5 - brick.row) * 10 + 10;
    events.push({ type: "brick", row: brick.row });
    spawnParticles(world, brick);
    break;
  }

  updateEffects(world, dt);

  const remaining = world.bricks.reduce(
    (count, brick) => (brick.alive ? count + 1 : count),
    0,
  );

  if (remaining === 0) {
    nextLevel(world);
    events.push({ type: "level" });
    return { events, result: null };
  }

  if (world.ball.y - BALL_R > H + 20) {
    const result = loseLife(world, events);
    if (result) return { events, result };
  }

  return { events, result: null };
}