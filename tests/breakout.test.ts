import { describe, expect, test } from "vitest";
import {
  PADDLE_W,
  PADDLE_Y,
  createWorld,
  launch,
  prepareServe,
  startWorld,
  step,
  type BreakoutWorld,
} from "../src/utils/breakout";

const noInput = { left: false, right: false };

function dropBall(world: BreakoutWorld): void {
  world.ball.x = 100;
  world.ball.y = 650;
  world.ball.vx = 0;
  world.ball.vy = 20;
  world.phase = "playing";
}

describe("breakout setup", () => {
  test("creates a three-life board with a full first row wall", () => {
    const world = createWorld(0);

    expect(world.phase).toBe("ready");
    expect(world.score).toBe(0);
    expect(world.lives).toBe(3);
    expect(world.level).toBe(1);
    expect(world.bricks).toHaveLength(32);
    expect(world.bricks.every((brick) => brick.alive)).toBe(true);
  });

  test("startWorld places the ball on the paddle in serve state", () => {
    const world = startWorld(0);

    expect(world.phase).toBe("serve");
    expect(world.ball.y).toBe(PADDLE_Y - 8);
    expect(world.ball.x).toBe(world.paddle.x + PADDLE_W / 2);
  });
});

describe("breakout actions", () => {
  test("launch sends the ball upward and starts play", () => {
    const world = startWorld(0);

    launch(world);

    expect(world.phase).toBe("playing");
    expect(world.ball.vy).toBeLessThan(0);
  });

  test("prepareServe resets the ball and speeds it up with the level", () => {
    const world = startWorld(0);
    world.level = 3;

    prepareServe(world);

    expect(world.phase).toBe("serve");
    expect(world.ball.speed).toBeCloseTo(4.6 + 2 * 0.55);
    expect(world.ball.x).toBe(world.paddle.x + PADDLE_W / 2);
    expect(world.ball.vx).toBe(0);
    expect(world.ball.vy).toBe(0);
  });

  test("keyboard input moves the paddle", () => {
    const world = startWorld(0);
    const before = world.paddle.x;

    step(world, 10, { left: true, right: false });

    expect(world.paddle.x).toBeLessThan(before);
  });
});

describe("breakout collisions", () => {
  test("paddle contact reflects the ball upward", () => {
    const world = startWorld(0);
    launch(world);
    world.ball.x = world.paddle.x + PADDLE_W / 2;
    world.ball.y = PADDLE_Y - 8;
    world.ball.vx = 0;
    world.ball.vy = 4;
    world.phase = "playing";

    const { events } = step(world, 1, noInput);

    expect(world.ball.vy).toBeLessThan(0);
    expect(events.some((event) => event.type === "paddle")).toBe(true);
  });

  test("destroying the top row brick scores 60 and breaks it", () => {
    const world = startWorld(0);
    launch(world);
    world.bricks = [world.bricks[0], world.bricks[8]];

    const brick = world.bricks[0];
    world.ball.x = brick.x + brick.w / 2;
    world.ball.y = brick.y + brick.h / 2;
    world.ball.vx = 0;
    world.ball.vy = 1;
    world.phase = "playing";

    const { events } = step(world, 1, noInput);

    expect(brick.alive).toBe(false);
    expect(world.score).toBe(60);
    expect(
      events.some((event) => event.type === "brick" && event.row === 0),
    ).toBe(true);
  });
});

describe("breakout transitions", () => {
  test("dropping the ball costs a life and returns to serve", () => {
    const world = startWorld(0);
    launch(world);
    dropBall(world);

    const { events, result } = step(world, 2, noInput);

    expect(result).toBeNull();
    expect(world.lives).toBe(2);
    expect(world.phase).toBe("serve");
    expect(events.some((event) => event.type === "lose")).toBe(true);
  });

  test("running out of lives ends the game and records the score", () => {
    const world = startWorld(100);
    world.lives = 1;
    world.score = 250;
    dropBall(world);

    const { result } = step(world, 2, noInput);

    expect(result).not.toBeNull();
    expect(result?.score).toBe(250);
    expect(result?.best).toBe(250);
    expect(result?.isRecord).toBe(true);
    expect(result?.medal).toBe("🥉");
    expect(world.phase).toBe("over");
  });

  test("clearing the board advances the level and rebuilds bricks", () => {
    const world = startWorld(0);
    for (const brick of world.bricks) brick.alive = false;
    world.ball.x = 240;
    world.ball.y = 300;
    world.ball.vx = 0;
    world.ball.vy = 0;
    world.phase = "playing";

    const { events } = step(world, 1, noInput);

    expect(world.level).toBe(2);
    expect(world.phase).toBe("levelup");
    expect(world.bricks).toHaveLength(40);
    expect(events.some((event) => event.type === "level")).toBe(true);
  });
});