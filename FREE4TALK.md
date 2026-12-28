# Free4Talk External App Integration for Piano Tap

This document explains the Free4Talk External App integration for the Piano Tap game.
Based on the Free4Talk External App Integration Protocol.

## Before You Start

### Prerequisites

- Node.js 18+ and pnpm/yarn
- Free4Talk account with Developer Mode enabled
- The app runs inside an iframe within Free4Talk rooms

### Key Concepts

- **External Apps** run inside iframes in Free4Talk rooms
- Communication via `window.postMessage` with `window.parent`
- Participant IDs are temporary and room-scoped
- Three display modes: `NORMAL`, `MINIMIZED`, and custom
- Two protocols for messages: `TCP` (reliable) and `UDP` (best-effort)

### Supported Features in Piano Tap

- ✅ Send and receive messages between participants
- ✅ Display participant names and avatars via iframes
- ✅ Handle display mode changes (auto-mute when minimized)
- ✅ Owner/guest role management
- ✅ TCP and UDP message sending

### Unsupported / Limited Features

- ❌ Permanent user identification (IDs change per room)
- ❌ Backend integration (use your own HTTPS backend if needed)
- ❌ Monetization (Free4Talk apps must be free and non-commercial)
- ❌ Collecting personal information

## Integration Protocol

### 1. Initialize Free4Talk

```javascript
// In App.tsx (already implemented)
const free4Talk = window.Free4Talk();
// After setting up event listeners:
free4Talk.sendReady();
```

### 2. Receive Initial Information

Free4Talk sends initial data in this order:

1. `ME` - Current participant `{ id, role }`
2. `PARTICIPANT_LIST` - Array of `{ id, role }`
3. `DISPLAY_MODE` - `'NORMAL'` or `'MINIMIZED'`
4. `READY` - Initialization complete

### 3. Handle Events

The following CustomEvents are dispatched on `window`:

| Event                        | Detail                                    | Description                      |
| ---------------------------- | ----------------------------------------- | -------------------------------- |
| `free4talk:me`               | `{ from, data: { id, role } }`            | Current participant info         |
| `free4talk:participant-list` | `{ from, data: [{ id, role }] }`          | Updated participant list         |
| `free4talk:display-mode`     | `{ from, data: 'NORMAL' \| 'MINIMIZED' }` | Display mode change              |
| `free4talk:ready`            | `{ from, data }`                          | Initialization complete          |
| `free4talk:message`          | `{ from, data: string }`                  | Message from another participant |

### 4. Send Messages

#### Send a Message

```javascript
const free4Talk = window.Free4Talk();
free4Talk.sendMessage("participant-id", "Hello!");
```

#### Send TCP Message (Reliable)

```javascript
free4Talk.sendTcpMessage("participant-id", "Important data");
```

#### Send UDP Message (Best-Effort, Real-Time)

```javascript
free4Talk.sendUdpMessage("participant-id", "Real-time data");
```

### 5. Participant Profiles

This app does not render name/avatar iframes; the Free4Talk host renders participant profiles. Participant info is received through the `free4talk:me` and `free4talk:participant-list` events.

### 6. Display Mode Handling

When `DISPLAY_MODE` is `MINIMIZED`, your app **must mute all audio output**. Piano Tap keeps the mute state in its Zustand store and calls `setMuted(true)` from an effect on `free4talk:display-mode`; it does not auto-unmute when returning to `NORMAL`, so an explicit mute is respected.

## Project Structure

```
f4t-piano-tap/
├── src/
│   ├── App.tsx                # Root component with Free4Talk integration
│   ├── main.tsx               # React root rendering
│   ├── components/PianoTap.tsx # Piano Tap canvas, input, loop, HUD, audio
│   ├── store/free4talkStore.ts # Free4Talk participant and room state
│   ├── store/pianoTapStore.ts # Best score and mute state (persisted)
│   └── utils/
│       ├── pianoTap.ts        # Pure constants, tile sequence, and rules
│       └── audio.ts           # Web Audio sound effects
└── vite.config.ts
```

## Free4Talk library in this app

- `index.html` loads the client with `<script src="/free4talk.js"></script>`
- `public/free4talk.js` provides `window.Free4Talk()` and dispatches the `free4talk:*` CustomEvents
- `App.tsx` registers those listeners, calls `sendReady()`, and syncs the local best score into the Free4Talk store
- There is no separate `main.js` or `window.antFree4Talk` wrapper in this app

## Testing Locally

### Developer Mode

1. Open Free4Talk with developer mode:

   ```
   https://www.free4talk.com/room/abcde?app-store-dev=true
   ```

2. Open App Store and Add New App

3. Load your app at `http://localhost:5173/`

4. The app should:
   - Initialize and send `READY` to Free4Talk
   - Receive `ME`, `PARTICIPANT_LIST`, `DISPLAY_MODE`
   - Handle display mode changes
   - Allow message sending/receiving

### Local Development

```bash
# Start dev server
pnpm dev

# Build for production
pnpm build

# Lint
pnpm lint
```

## Publishing Requirements

### Required Files

- `index.html` - Main application entry point
- `icon.png` - 48×48 pixel PNG icon
- All JavaScript, CSS, and assets

### Hosting

- Public GitHub repository
- GitHub Pages enabled
- App accessible via `https://username.github.io/repo/path/`

### Publishing Request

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

### Content Policy

- ✅ Free and non-commercial
- ✅ No advertisements or monetization
- ✅ No personal information collection
- ✅ No prohibited authentication systems
- ✅ Follow Integration Protocol
- ✅ No negative performance impact on Free4Talk

### Important Notes

- Keep GitHub repository public
- Do not rename/move app directory after publication
- Do not remove `index.html` or `icon.png`
- Contact Free4Talk if changing repository or app path

## Development Checklist

### Before Testing
- [ ] Free4Talk Developer Mode enabled
- [ ] App loaded in a Free4Talk room
- [ ] `window.parent` available (running in iframe)
- [ ] CORS/origin validation working

### During Testing
- [ ] `free4talk:ready` event received
- [ ] `free4talk:me` event received with participant ID
- [ ] `free4talk:participant-list` updated correctly
- [ ] `free4talk:display-mode` handled (mute/unmute)
- [ ] Messages sent and received via TCP/UDP
- [ ] Profile iframes render correctly
- [ ] START starts the run and pointer/keyboard taps register
- [ ] A white tap or missed target shows the game-over overlay
- [ ] Best and mute persist across reload

### Before Publishing
- [ ] All required files present (`index.html`, `icon.png`)
- [ ] GitHub Pages configured
- [ ] No advertisements or monetization
- [ ] Privacy policy reviewed
- [ ] Integration Protocol followed
- [ ] Email sent to Free4Talk team