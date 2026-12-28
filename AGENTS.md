# Piano Tap - Agents Documentation

This document provides guidelines and instructions for agents working on the Piano Tap Free4Talk External App project.

## Project Overview

Piano Tap is a React + TypeScript + Vite-based reaction tapping game that runs as an External App within Free4Talk rooms. Four columns of tiles scroll downward; tap the lowest black tile, and avoid white tiles. A wrong tap or a missed target ends the run.

## Development Commands

| Command        | Description                                       |
| -------------- | ------------------------------------------------- |
| `pnpm dev`     | Start development server at http://localhost:5173 |
| `pnpm build`   | Build production bundle (`tsc -b && vite build`)  |
| `pnpm preview` | Preview production build                          |
| `pnpm lint`    | Run ESLint                                        |
| `pnpm test`    | Unit tests (Node test runner + Vitest)            |

## Code Style Guidelines

### TypeScript

- Use TypeScript with strict mode enabled
- `tsconfig.json` includes `noUnusedLocals`, `noUnusedParameters`, `erasableSyntaxOnly`
- Import extensions are allowed (`allowImportingTsExtensions: true`)
- Use `global.d.ts` for global type declarations

### React Components

- Functional components with hooks
- Use `useEffect` for side effects
- Use `useRef` for DOM references and mutable values
- Components should be pure where possible
- Export default for component usage

### Game Store (Zustand)

- Store located at `src/store/pianoTapStore.ts`
- Uses `persist` middleware with name `piano-tap-store`
- State: `best` (number, all-time high tile count), `muted` (boolean)
- Actions: `setBest`, `setMuted`, `toggleMuted`
- The old `breakout-store` key is not read; its saved value is orphaned.

### Free4Talk Store (Zustand)

- Store located at `src/store/free4talkStore.ts`
- In-memory shared state: `me`, `participantList`, `participantScores`, `displayMode`, `isReady`, and `myBestScore` (local player's best score)
- Actions: `setMe`, `setParticipantList`, `setParticipantScore`, `setMyBestScore`, `setDisplayMode`, `setReady`
- The Free4Talk client stays outside the store and is cached in `App.tsx` with a ref

### Game Logic

- Pure module: `src/utils/pianoTap.ts` (no DOM, no audio, no React)
- Constants: canvas 480×640, 4 columns, 160px cells, `ENTRY=720`, `MISS_AT=800`, speed range 2.4–5.2
- Types: `Phase`, `EndReason`, `Tile`, `PianoTapState`
- Functions: `createTileSequence`, `createPreviewState`, `startRun`, `speedFor`, `tileY`, `guideFor`, `advance`, `tapColumn`
- `advance`/`tapColumn` return immutable next states; `dt` is in 60fps frames (capped at 2.5). Game over reasons are `wrong` and `miss`; best-score updates live in the component/store
- `PianoTap.tsx` owns the canvas, DPR scaling, rAF loop, pointer/keyboard input, HUD/overlays, and Web Audio
- `src/utils/audio.ts` owns the Web Audio tones and mute guard

## Project Structure

```
f4t-piano-tap/
├── src/
│   ├── App.tsx               # Root with Free4Talk integration and mute-on-minimize
│   ├── App.css               # Layout, canvas, HUD, overlays
│   ├── main.tsx              # React root
│   ├── components/
│   │   └── PianoTap.tsx      # Piano Tap canvas component (input, loop, HUD, audio)
│   ├── store/
│   │   ├── free4talkStore.ts # Free4Talk participant and room state
│   │   └── pianoTapStore.ts  # Best score and mute state (persisted)
│   └── utils/
│       ├── pianoTap.ts       # Pure game logic, constants, types
│       └── audio.ts          # Web Audio sound effects
├── public/
│   ├── free4talk.js          # Free4Talk API client
│   ├── icon.png              # 48×48 app icon
│   └── favicon.svg
├── tests/
│   ├── pianoTap.test.ts      # Pure logic tests (Vitest)
│   ├── free4talkStore.test.mjs
│   └── responsive-layout.test.mjs
├── vite.config.ts
├── eslint.config.js
├── tsconfig*.json
└── package.json
```

## Free4Talk Integration Guidelines

### Initialization

```typescript
const free4Talk = window.Free4Talk();
// After setting up event listeners:
free4Talk.sendReady();
```

### Event Handling

Listen for these CustomEvents on `window`:

| Event                        | Detail                                    | Description                      |
| ---------------------------- | ----------------------------------------- | -------------------------------- |
| `free4talk:me`               | `{ from, data: { id, role } }`            | Current participant info         |
| `free4talk:participant-list` | `{ from, data: [{ id, role }] }`          | Updated participant list         |
| `free4talk:display-mode`     | `{ from, data: 'NORMAL' \| 'MINIMIZED' }` | Display mode change              |
| `free4talk:ready`            | `{ from, data }`                          | Initialization complete          |
| `free4talk:message`          | `{ from, data: string }`                  | Message from another participant |

### Display Mode Handling

When display mode is `MINIMIZED`, the app must be silent. `App.tsx` stores the mode and mutes the game audio; it does not auto-unmute on return to `NORMAL` so a user's explicit mute is respected.

### App Shell

- Free4Talk handshake, event store, best-score sync, responsive canvas sizing, footer, and share button stay outside the game logic
- `App.tsx` owns the Free4Talk client ref and event listeners; `PianoTap.tsx` owns only the game

## Testing

### Unit Tests

- `pnpm test` runs the Node test runner for stores/layout and Vitest for the pure Piano Tap rules
- Logic tests cover the 900-tile sequence (valid columns, no adjacent repeats), preview/start states, correct and wrong taps, the below-entry ignore, the miss threshold, the speed curve/cap, and the guide fade

### Local Testing

1. Open Free4Talk with developer mode:
   ```
   https://www.free4talk.com/room/abcde?app-store-dev=true
   ```
2. Load app at `http://localhost:5173/`
3. Verify all Free4Talk events fire correctly

### Manual Checklist

- [ ] `free4talk:ready` event received
- [ ] `free4talk:me` event received with participant ID
- [ ] `free4talk:participant-list` updated correctly
- [ ] `free4talk:display-mode` handled (audio mutes when minimized)
- [ ] START starts the run; mouse/touch or `D F J K` / `1 2 3 4` taps register
- [ ] Score increases on correct taps; a white tap or missed target shows the game-over overlay with medal, score, new-record badge, and best
- [ ] PLAY AGAIN resets the board; SHARE SCORE copies the score
- [ ] Mute toggles and persists; best persists across reload
- [ ] No console errors

## Publishing

### Required Files

- `index.html` must exist at the app root
- `icon.png` (48×48px) must exist in `public/`

### Hosting

- Public GitHub repository
- GitHub Pages enabled
- App accessible via `https://username.github.io/repo/path/`

### Publish Request

Send email to `free4talk.help@gmail.com` with:

```
Subject: Request to Publish an External App on Free4Talk

App Name: Piano Tap
App Description: A React-based reaction tapping game where you smash the lowest black tile before it scrolls past you.
GitHub Username: your-username
GitHub Repository: your-repo
App Path: /
Contact Email: developer@example.com
```

### Content Policy

- ✅ Free and non-commercial
- ✅ No advertisements or monetization
- ✅ No personal information collection
- ✅ Follow Integration Protocol
- ✅ No negative performance impact

## License

MIT License - feel free to use this code for your own Free4Talk External App.