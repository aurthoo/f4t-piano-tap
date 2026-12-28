# Piano Tap — Free4Talk External App Design

Date: 2026-12-28

## Intent

Replace the Breakout app in this repository with Piano Tap, porting the game from
`https://github.com/mashukui/web-games/blob/main/piano-tap/index.html`.
Keep everything else: the Free4Talk integration, app shell, responsive layout,
best/mute persistence, share flow, build tooling and docs structure.

## Goals

- Port the game behavior faithfully: 4 columns, 160px cells, tiles scrolling down,
  tap the lowest black tile, touching white ends the run, missing the target ends
  the run.
- Port the tuning: speed 2.4 → 5.2 px/frame, +0.25 every 8 tiles, 900-tile
  sequence with no adjacent repeated column, start preview, screen shake on game
  over.
- Port the presentation: light 480×640 board, black tiles, blue guide border,
  HUD (TILES/BEST), start and game-over overlays, Web Audio note tones, keyboard
  D F J K / 1 2 3 4 plus Space/Enter start/retry, share score.
- Implement in the React way used by this repo: pure logic in
  `src/utils/pianoTap.ts` (no DOM, audio or React), canvas/input/loop/HUD/overlays
  in `src/components/PianoTap.tsx`, best/mute in a Zustand store.
- Remove Breakout completely: delete `Game.tsx`, `utils/breakout.ts` and
  `breakout.test.ts`; remove Breakout wording from `README.md`, `FREE4TALK.md`,
  `AGENTS.md`, `docs/*.md`; update the package name and test script.

## Non-goals

- No multiplayer, participant leaderboard, i18n, levels, lives, or new mechanics.
- No new dependencies.
- No changes to the Free4Talk protocol or the Free4Talk store behavior.

## Approaches

1. Pure logic module + canvas component (chosen). The rules are unit-testable and
   the component stays about rendering/input, matching the repo's existing
   breakout split. Cost: one extra module.
2. One component with logic inside. Fewer files, but no unit tests and it
   duplicates the pattern the repo already uses.
3. DOM grid of tiles instead of canvas. More React-idiomatic, but smooth scrolling,
   sprite-like tiles and the original look need workarounds; rejected.

## Decisions

- New store `src/store/pianoTapStore.ts` with `best`, `muted`, `setBest`,
  `setMuted`, `toggleMuted`, persisted under `piano-tap-store`. The old
  `breakout-store` key is dropped because a tile count is not a breakout point.
- Keep the original light board and dark page around it, not the old dark blue
  breakout theme.
- English only; this repo has no i18n layer and the source's `i18n.js` is external.
- Update `index.html` title/description/favicon and regenerate `public/icon.png`
  as a piano icon (48×48).
- Responsive wrap uses the 480/640 aspect with a 140px viewport reserve:
  `width: min(480px, 100%, max(200px, calc((100svh - 140px) * 0.75)))`, plus a
  `100vh` fallback. Overlay type scales with `cqi` like the current shell.
- `App.tsx` keeps the Free4Talk event wiring, best sync, and the
  mute-on-MINIMIZED behavior (no auto-unmute). It switches `Game` to `PianoTap`
  and uses the new store.
- Tests: new Vitest suite for the pure rules; updated responsive layout test;
  existing Free4Talk store test unchanged. No commits unless asked.

## Verification

`pnpm lint`, `pnpm test`, `pnpm build`, plus a browser smoke test: start, tap a
short correct sequence, end on a wrong tile, reload to confirm best persists,
mute toggle, and that the canvas renders without console errors.