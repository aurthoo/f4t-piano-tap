# Piano Tap - Free4Talk External App

**Piano Tap** is a React-based reaction tapping game built as an External App for [Free4Talk](https://free4talk.com). Tap the lowest black tile before the board scrolls past you; touching a white tile ends the run. It runs inside an iframe within Free4Talk rooms, communicating through the Free4Talk Integration Protocol.

## Overview

Piano Tap is a fast reflex game with four columns. A sequence of black tiles scrolls downward; tap the lowest one before it passes the top. A white tap or a missed target ends the run. The game features:

- **Endless tile sequence** — 900 tiles pre-generated, with no adjacent repeated column
- **Progressive speed** — 2.4 to 5.2 px/frame, increasing by 0.25 every 8 tiles
- **Tile score** — each successful tap is one point; best score persists and a new-record badge appears
- **Keyboard and pointer input** — `D F J K` or `1 2 3 4`, plus mouse/touch
- **Web Audio tones** — a note per tile, with distinct miss/wrong sounds
- **Mute toggle** and automatic muting when the room is minimized
- **Share score** via clipboard
- **Responsive canvas** for desktop and mobile

The app follows the [Free4Talk External App Integration Protocol](https://github.com/daoquangphuong/app-store), communicating with Free4Talk via `window.postMessage`.

## Development

### Prerequisites

- Node.js 18+ and pnpm
- Free4Talk account with Developer Mode enabled
- The app runs inside an iframe within Free4Talk rooms

### Local Development

```bash
# Start development server
pnpm dev

# Build for production
pnpm build

# Lint code
pnpm lint

# Run unit tests
pnpm test

# Preview production build
pnpm preview
```

### Project Structure

```
f4t-piano-tap/
├── src/
│   ├── App.tsx               # Root component with Free4Talk integration
│   ├── App.css               # Layout, canvas, HUD, overlays
│   ├── main.tsx              # React root rendering
│   ├── components/PianoTap.tsx # Piano Tap canvas, input, loop, HUD, audio
│   ├── store/free4talkStore.ts # Free4Talk participant and room state
│   ├── store/pianoTapStore.ts # Zustand store (best score, mute state)
│   └── utils/
│       ├── pianoTap.ts       # Pure constants, tile sequence, and rules
│       └── audio.ts          # Web Audio sound effects
├── public/
│   ├── free4talk.js          # Free4Talk API library
│   ├── icon.png              # 48×48 app icon
│   └── favicon.svg
├── tests/
│   ├── pianoTap.test.ts      # Pure logic tests (Vitest)
│   ├── free4talkStore.test.mjs
│   └── responsive-layout.test.mjs
├── vite.config.ts            # Vite configuration
├── eslint.config.js          # ESLint configuration
├── tsconfig.json             # TypeScript config
├── tsconfig.app.json         # App TypeScript config
├── tsconfig.node.json        # Node TypeScript config
└── package.json              # Dependencies
```

### Free4Talk Integration

The app integrates with Free4Talk using the official protocol:

1. **Initialization**: `window.Free4Talk()` is called in `App.tsx` to initialize the Free4Talk context
2. **Ready state**: `free4Talk.sendReady()` sends the initialization complete signal
3. **Participant info**: Receives `ME`, `PARTICIPANT_LIST`, and `DISPLAY_MODE` events
4. **Message handling**: Sends and receives TCP/UDP messages between participants
5. **Profile rendering**: The Free4Talk host renders participant name and avatar iframes
6. **Display mode handling**: Mutes audio when the display mode is `MINIMIZED`

Key event listeners in `App.tsx`:

- `free4talk:me` - Current participant info `{ id, role }`
- `free4talk:participant-list` - Array of participant objects
- `free4talk:display-mode` - `'NORMAL'` or `'MINIMIZED'`
- `free4talk:ready` - Initialization complete
- `free4talk:message` - Message from another participant

The pure game rules live in `src/utils/pianoTap.ts`; `PianoTap.tsx` owns only the canvas, rAF loop, input, HUD, overlays, and audio. This keeps the rules testable with `pnpm test`.

### Testing Locally

1. Open Free4Talk with developer mode:
   ```
   https://www.free4talk.com/room/abcde?app-store-dev=true
   ```
2. Open App Store and Add New App
3. Load your app at `http://localhost:5173/`
4. Verify:
   - `free4talk:ready` event received
   - `free4talk:me` event received with participant ID
   - `free4talk:participant-list` updated correctly
   - `free4talk:display-mode` handled (audio mutes when minimized)
   - START starts the run; mouse/touch or `D F J K` / `1 2 3 4` taps the columns
   - Score increases on correct taps; a white tap or a missed target shows the game-over overlay
   - PLAY AGAIN resets; best and mute persist across reload

### Publishing Requirements

#### Required Files

- `index.html` - Main application entry point
- `icon.png` - 48×48 pixel PNG icon (must exist in `public/`)

#### Hosting

- Public GitHub repository with GitHub Pages enabled
- App accessible via `https://username.github.io/repo/path/`

#### Publishing Request

Send email to: `free4talk.help@gmail.com`

```
Subject: Request to Publish an External App on Free4Talk

App Name: Piano Tap
App Description: A React-based reaction tapping game where you smash the lowest black tile before it scrolls past you.
GitHub Username: your-username
GitHub Repository: your-repo
App Path: /
Contact Email: developer@example.com
```

#### Content Policy

- ✅ Free and non-commercial
- ✅ No advertisements or monetization
- ✅ No personal information collection
- ✅ Follow Integration Protocol
- ✅ No negative performance impact on Free4Talk

#### Important Notes

- Keep GitHub repository public
- Do not rename/move app directory after publication
- Do not remove `index.html` or `icon.png`
- Contact Free4Talk if changing repository or app path

## Available Scripts

| Script         | Description                                       |
| -------------- | ------------------------------------------------- |
| `pnpm dev`     | Start development server at http://localhost:5173 |
| `pnpm build`   | Build production bundle                           |
| `pnpm lint`    | Run ESLint                                        |
| `pnpm test`    | Run unit tests                                    |
| `pnpm preview` | Preview production build                          |

## License

MIT License - feel free to use this code for your own Free4Talk External App.