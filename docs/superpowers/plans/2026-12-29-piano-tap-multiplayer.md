# Piano Tap Multiplayer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans or
> superpowers:subagent-driven-development to implement this plan task-by-task. Steps use
> checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an owner-authoritative lobby and shared-board two-player mode to Piano Tap,
with app-level spectators, while keeping standalone solo play working.

**Architecture:** A pure multiplayer reducer owns seats, round rules, scoring,
elimination, miss/finish, pause, and rematch. A trimmed vendored copy of the platform's
envelope/authoritative-session/transport/room-bootstrap code provides owner-authoritative
sync. A framework-agnostic room manager wires the host roster, bootstrap, session, and
simulation loop; a React component renders lobby/play/paused/finished and routes local
input. The OWNER simulates and publishes; guests render snapshots.

**Tech Stack:** React 19 + TypeScript + Vite, Zustand (existing), Vitest (pure tests),
Node test runner (existing store/layout tests). No new runtime dependencies.

**Spec:** `docs/superpowers/specs/2026-12-29-piano-tap-multiplayer-design.md`

## Global Constraints

- Static Free4Talk external app; no app server, database, account, login, or shared-state
  service. Shared state only through Free4Talk messages.
- Free4Talk assigns only OWNER/GUEST; PARTICIPANT_LIST is remote-only in production.
  Synthesize the local participant from ME into every roster. Never gate readiness,
  start, or "in room" on self appearing in PARTICIPANT_LIST.
- One OWNER per app session; no election, claim, or takeover. A changed OWNER identity
  is a new session/lobby, not a resume.
- Two player seats maximum: OWNER seat 1, first guest seat 2, extra guests app-level
  spectators. A new ID never fills an empty seat mid-game. Same-ID return follows the
  explicit reconnect rule.
- Authoritative state uses TCP. UDP only for optional best-effort data. Trust the
  forwarded `from`, never a sender ID inside a payload.
- No localStorage/IndexedDB authority. Keep best-score/mute persistence only for local
  preferences.
- Keep solo `PianoTap` working outside Free4Talk. Keep the app static, relative-asset,
  dependency-light, and free of external runtime requests.
- Work on a feature branch. Commit/push only when the owner asks.

## Review Focus

1. Two correct TAPs on the same tile in one frame: both players score and the board
   advances once, not twice and not with the second tap treated as wrong.
   Test: `tests/pianoTapMultiplayer.test.ts` -> "batch scores two correct taps on one
   target and advances once".
2. A late/stale TAP from a guest after the board advanced: rejected, no score and no
   elimination. Test: `tests/pianoTapMultiplayer.test.ts` -> "rejects a stale target
   index" and `tests/multiplayerSession.test.ts` -> "owner applies one batched revision
   for queued taps".
3. A seated guest leaves: OWNER pauses, the seat stays empty, and a new ID cannot JOIN
   mid-game. Test: `tests/pianoTapRoom.test.ts` -> "seated guest leave pauses without
   reseating" and `tests/pianoTapMultiplayer.test.ts` -> "rejects JOIN while paused".
4. OWNER leaves or minimizes: guests show host-lost; OWNER pause/resume requires both
   seats still filled/alive. Test: `tests/pianoTapRoom.test.ts` -> "owner departure is
   host-lost" and "owner minimized pauses and resumes only with both seats".
5. Spectator input: TAP/READY/START are rejected and the UI hides/disable controls.
   Test: `tests/pianoTapMultiplayer.test.ts` -> "spectator actions are rejected" and
   `tests/pianoTapRoom.test.ts` -> "spectator cannot dispatch a seat action".

---

### Task 1: Pure multiplayer domain and rules

**Files:**
- Create: `src/utils/pianoTapMultiplayer.ts`
- Test: `tests/pianoTapMultiplayer.test.ts`

**Interfaces:**
- Consumes: `COLS`, `ENTRY`, `HEIGHT`, `MISS_AT`, `TILE_COUNT`, `advance` timing helpers,
  `createTileSequence`, `tileY`, `speedFor` from `../utils/pianoTap`.
- Produces:
  - `type PlayerId = string`
  - `type MultiplayerPhase = "lobby" | "playing" | "paused" | "finished"`
  - `type EndReason = "wrong" | "miss" | "left"`
  - `interface PlayerSeatState { seat: 1 | 2; id: PlayerId | null; score: number; alive: boolean; ready: boolean; lastTargetIndex: number; endReason: EndReason | null }`
  - `interface PianoTapMultiplayerState { ownerId: PlayerId; guestId: PlayerId | null; phase: MultiplayerPhase; players: readonly [PlayerSeatState, PlayerSeatState]; tiles: readonly Tile[]; nextIndex: number; scroll: number; startedAtMs: number | null; result: PianoTapResult | null; pauseReason: "host-minimized" | "opponent-left" | "player-left" | null }`
  - `interface PianoTapResult { winnerId: PlayerId | null; reason: "last-standing" | "score" | "both-out" | "player-left" | "aborted"; finalScores: Readonly<Record<PlayerId, number>> }`
  - `type PianoTapMultiplayerAction` covering `JOIN`, `READY`, `UNREADY`, `START`, `TAP {col,targetIndex}`, `PAUSE`, `RESUME`, `PLAYER_LEFT {playerId}`, `END_ROUND`, `REMATCH`, `BACK_TO_LOBBY`
  - `createPianoTapMultiplayerState(ownerId: PlayerId): PianoTapMultiplayerState`
  - `isPianoTapMultiplayerAction(value: unknown): value is PianoTapMultiplayerAction`
  - `isPianoTapMultiplayerState(value: unknown): value is PianoTapMultiplayerState`
  - `validatePianoTapMultiplayerAction(state, action, senderId, nowMs): boolean`
  - `reducePianoTapMultiplayerState(state, action, senderId, nowMs): PianoTapMultiplayerState`
  - `resolvePianoTapBatch(state, taps: readonly {senderId: PlayerId; action: Extract<PianoTapMultiplayerAction, {type: "TAP"}>}[], nowMs): PianoTapMultiplayerState`
  - `advancePianoTapMultiplayer(state, dt: number, nowMs: number): PianoTapMultiplayerState`

- [ ] **Step 1: Write the failing tests** for lobby shape, JOIN/READY/START gating, TAP
  scoring/elimination/stale/duplicate, batch two-correct-taps, miss/finish/tie-break,
  pause/resume, PLAYER_LEFT, REMATCH/BACK_TO_LOBBY, and spectator rejection.

```ts
// test names to cover (assertions in the actual file)
describe("lobby and seats", () => {
  test("owner starts alone in lobby with seat 1 filled and seat 2 empty");
  test("guest JOIN fills seat 2 and resets ready");
  test("duplicate JOIN, JOIN while playing, and JOIN into a full seat are rejected");
  test("START requires both seats and both ready and generates a valid round");
});
describe("play and elimination", () => {
  test("correct TAP scores the sender and advances once");
  test("wrong TAP eliminates that player with reason wrong");
  test("stale targetIndex and taps below the bottom are rejected");
  test("duplicate TAP for an already scored target is ignored");
  test("batch scores two correct taps on one target and advances once");
  test("batch one correct plus one wrong scores the winner and eliminates the other");
  test("miss eliminates the player whose next target passes MISS_AT");
  test("one survivor finishes last-standing; both out compares scores; equal draws");
  test("spectator actions are rejected");
});
describe("pause, leave, and rematch", () => {
  test("OWNER pause/resume requires both seats alive; resume with an empty seat stays paused");
  test("PLAYER_LEFT empties the seat and pauses; JOIN while paused is rejected");
  test("OWNER REMATCH starts a fresh round with the same seats");
  test("OWNER BACK_TO_LOBBY clears seat 2 and returns to lobby");
});
```

- [ ] **Step 2: Run the new test file and confirm it fails** with missing exports:
  `pnpm vitest run tests/pianoTapMultiplayer.test.ts`

- [ ] **Step 3: Implement `src/utils/pianoTapMultiplayer.ts`** with pure functions only
  (no DOM, audio, React, or storage). Seats are fixed: seat 1 owner, seat 2 guest.
  `resolvePianoTapBatch` must apply all TAPs against the same pre-batch state: score
  each player with at least one valid correct tap, ignore duplicate valid taps,
  eliminate a player with a wrong current-target tap and no correct tap, advance
  `nextIndex` once when any correct tap exists, then run the same finish logic as a
  single tap. `advancePianoTapMultiplayer` advances scroll using combined alive score,
  resolves each alive player's miss when their next target passes `MISS_AT`, and
  finishes when one or both players are out. All transitions return a new state; invalid
  actions return the same state.

- [ ] **Step 4: Run `pnpm vitest run tests/pianoTapMultiplayer.test.ts`** and confirm
  green.

- [ ] **Step 5: Commit** only if the owner asks; otherwise leave the work uncommitted.

### Task 2: Vendored envelope, transport, authoritative session, bootstrap

**Files:**
- Create: `src/multiplayer/envelope.ts`
- Create: `src/multiplayer/free4talkTransport.ts`
- Create: `src/multiplayer/authoritativeSession.ts`
- Create: `src/multiplayer/roomBootstrap.ts`
- Test: `tests/multiplayerSession.test.ts`

**Interfaces:**
- Consumes: the existing `public/free4talk.js` event client (`sendTcpMessage`,
  `sendUdpMessage`, `free4talk:message` with `{from, data}`).
- Produces:
  - `interface GameEnvelope<TPayload = unknown>` with `protocolVersion: 1`, `sessionId`,
    `messageId`, `sequence`, `senderId`, `type`, `payload`, `sentAt`
  - `interface GameTransport` with `sendReliable`, `sendEphemeral`, `subscribe`
  - `interface SessionSnapshot<TState>` with `sessionId`, `revision`, `ownerId`, `state`
  - `parseIncomingEnvelope(value, authenticatedSenderId): GameEnvelope | null`
  - `createFree4TalkTransport({ localPlayerId, getRecipients, sendTcpMessage,
    sendUdpMessage, subscribe, onDiagnostic })`
  - `createAuthoritativeSession<TState, TAction>(options)` with `getSnapshot`,
    `dispatch`, `queueAction`, `flushActions`, `requestSnapshot`, `isSynchronized`,
    `isSynchronizing`, `subscribe`, `subscribeSynchronization`, `publishState`,
    `dispose`
  - `createRoomBootstrapRequest` / `parseRoomBootstrapResponse` for
    `FREE4TALK_PIANOTAP_ROOM_BOOTSTRAP_V1`
- The session keeps the proven per-sender sequence tracking, stale/duplicate rejection,
  owner-only action application, snapshot authorization, bounded snapshot resync, and
  no owner takeover. Add owner-only `publishState(state)` and a TAP batch path:
  `queueAction` + `flushActions` apply queued TAPs through an optional
  `reduceBatch(state, actions: readonly {action: TAction; senderId: PlayerId}[], nowMs: number)
  => TState` against one pre-batch state and increment/broadcast revision once.
  Non-batched `dispatch` still applies one action immediately. For Piano Tap,
  `reduceBatch` routes TAP entries to `resolvePianoTapBatch` and applies any other
  action sequentially with `reducePianoTapMultiplayerState`.

- [ ] **Step 1: Write the failing tests** with a fake transport:
  - envelope sender is replaced by authenticated `from`; spoofed payload sender ignored
  - stale/duplicate per-sender sequences rejected; out-of-order non-recovery ignored
  - non-owner action rejected; non-owner snapshot rejected; higher revision accepted
  - stale/equal revision rejected while not awaiting; resync request/response and
    bounded retry behavior
  - queued TAP flush uses one revision and one broadcast; `reduceBatch` applies the
    batch
  - owner `publishState` increments revision and broadcasts; guest accepts
  - bootstrap request/response correlation rejects wrong requestId/owner/guest and
    non-owner responses

- [ ] **Step 2: Run** `pnpm vitest run tests/multiplayerSession.test.ts` and confirm
  failures.

- [ ] **Step 3: Implement the four modules** as trimmed copies/adaptations of the
  proven free4talk monorepo implementations. Keep diagnostics minimal or omit them;
  do not add dependencies. The transport must exclude the local ID from recipients and
  de-duplicate recipients.

- [ ] **Step 4: Run** `pnpm vitest run tests/multiplayerSession.test.ts` and confirm
  green.

- [ ] **Step 5: Commit** only if the owner asks; otherwise leave uncommitted.

### Task 3: Host roster and framework-agnostic room manager

**Files:**
- Create: `src/hooks/useFree4TalkHostSession.ts`
- Create: `src/multiplayer/pianoTapRoom.ts`
- Test: `tests/pianoTapRoom.test.ts`

**Interfaces:**
- Consumes: existing `window.Free4Talk()` events (`free4talk:me`,
  `free4talk:participant-list`, `free4talk:display-mode`, `free4talk:ready`,
  `free4talk:message`), Task 1 pure functions, Task 2 session/transport/bootstrap.
- Produces:
  - `interface HostSnapshot { connected: boolean; ready: boolean; me: Free4TalkParticipant | null; participants: Free4TalkParticipant[]; displayMode: "NORMAL" | "MINIMIZED" | null; ownerDepartureLatched: boolean }`
  - `useFree4TalkHostSession(): HostSnapshot` (React hook; synthesizes local `me` into
    participants, latches OWNER departure for a GUEST, exposes connected/ready)
  - `createPianoTapRoomManager({ local, participants, sendTcpMessage, sendUdpMessage,
    subscribeMessages, now, createSession, onDiagnostic })` returning
    `{ state, snapshot, dispatch, queueLocalAction, flush, retry, dispose }` where
    `state` includes status (`connecting` | `synchronizing` | `lobby` | `playing` |
    `paused` | `finished` | `host-lost` | `error`), the authoritative snapshot, roster,
    local participant, `isOwner`, `seat` (1 | 2 | null), and `isSeated`.
  - `usePianoTapMultiplayer()` React hook returning the room manager state and actions.
- The manager:
  - OWNER: creates the authoritative session immediately with a lobby state; serves
    correlated room bootstrap responses with the current sessionId; queues guest TAPs
    through the session batch path; runs one simulation loop that flushes queued TAPs,
    advances the authoritative state, and publishes at 20 Hz or on discrete changes;
    detects seated roster departures and dispatches `PLAYER_LEFT` (pauses, keeps the
    seat empty); auto-pauses on local MINIMIZED and resumes on NORMAL only when both
    seats are still filled/alive.
  - GUEST: bootstraps to the current OWNER with a correlated request, creates the
    session with the returned sessionId, requests a snapshot, and ignores duplicate
    bootstrap responses when a session already exists. If the roster loses the OWNER,
    set `host-lost` and dispose the session. A guest minimizing does not pause.
  - Never gate status on self appearing in the remote roster; synthesize local.
  - Treat a changed OWNER identity as a new session/lobby, not a resume.

- [ ] **Step 1: Write the failing tests** with a fake bridge/transport:
  - roster synthesis includes local when remote list omits self
  - OWNER creates lobby; GUEST bootstraps, receives snapshot, and can JOIN/READY/START
  - seated guest removal pauses the OWNER room and does not reseat; new JOIN rejected
  - OWNER departure sets `host-lost` for a GUEST
  - duplicate bootstrap response is ignored when a guest session exists
  - OWNER minimized pauses; NORMAL resumes only with both seats alive; GUEST minimize
    does not pause
  - spectator cannot dispatch a seat action through the room manager

- [ ] **Step 2: Run** `pnpm vitest run tests/pianoTapRoom.test.ts` and confirm failures.

- [ ] **Step 3: Implement** `useFree4TalkHostSession.ts` by adapting the proven
  host-session logic (identity, remote-only roster, local synthesis, owner-departure
  latch) to the existing event client. Implement `pianoTapRoom.ts` as the core manager;
  keep it framework-agnostic and testable without React. The React hook only subscribes
  and exposes actions.

- [ ] **Step 4: Run** `pnpm vitest run tests/pianoTapRoom.test.ts` and confirm green.

- [ ] **Step 5: Commit** only if the owner asks; otherwise leave uncommitted.

### Task 4: Multiplayer UI, App wiring, and styling

**Files:**
- Create: `src/components/MultiplayerPianoTap.tsx`
- Create: `src/components/Lobby.tsx` (or keep lobby markup inside the component)
- Modify: `src/App.tsx`
- Modify: `src/App.css` or add `src/components/multiplayer.css`
- Test: no new unit test required if Task 3 covers the logic; verify via Task 5 harness.

**Interfaces:**
- Consumes: `usePianoTapMultiplayer()`, Task 1 types, existing canvas sizing/DPR and
  audio/mute behavior, `useFree4TalkHostSession` for display mode.
- Produces: `MultiplayerPianoTap` renders:
  - Lobby: title, participant list with You/Host/Player 2/Spectator badges, seat/ready
    state, local Ready/Unready, guest Join-as-Player-2 when seat 2 is open, OWNER Start
    disabled with a reason unless both seats are filled and both ready, connecting and
    host-lost states.
  - Playing: shared canvas, HUD with both scores and your status, input only for a
    seated alive local player; spectators see no controls. Pointer/keyboard send
    `{type:"TAP", col, targetIndex}` using the latest snapshot's `nextIndex`.
  - Paused: reason; OWNER sees End round / Back to lobby; others see the pause.
  - Finished: winner/draw, both final scores, reason; OWNER sees Rematch / Back to
    lobby; others see Waiting for host.
  - Mute stays honored in MINIMIZED; existing best-score/mute persistence stays.
- `App.tsx` chooses multiplayer when Free4Talk is connected and a room session is
  available; otherwise renders the existing solo `PianoTap`. Keep the existing Free4Talk
  event wiring and mute-on-minimize behavior; remove only the old message logging if
  it is replaced by the room manager.

- [ ] **Step 1: Create/extend the two-client harness** from Task 5 with a first check
  that the app shows the multiplayer lobby (or a clear connecting state) inside the
  simulated room. Confirm the check fails before the UI exists, then implement the view
  in Step 3 and re-run it. Do not rely on a single-client mock that masks roster or
  seat behavior.

- [ ] **Step 2: Run the harness check and confirm it fails** on the missing view.

- [ ] **Step 3: Implement** the component and App wiring. Reuse the existing canvas
  coordinate mapping and draw approach; do not change the solo game. Ensure the local
  player's score/status come from the authoritative snapshot, not a local optimistic
  score. Spectators must have no pointer/keyboard handlers that dispatch actions.

- [ ] **Step 4: Run** `pnpm lint` and the Task 5 harness checks; confirm the lobby and
  gameplay states render and controls behave.

- [ ] **Step 5: Commit** only if the owner asks; otherwise leave uncommitted.

### Task 5: Two-client harness and real-room verification

**Files:**
- Create: `tests/harness/multiplayerHost.html` (mock Free4Talk parent with two app
  iframes, distinct ME ids/roles, remote-only PARTICIPANT_LIST, relayed TCP/UDP
  messages, READY/DISPLAY_MODE)
- Modify: `tests/harness/README.md` if needed
- Optional: real Free4Talk developer-mode two-profile check if the environment can
  reach it.

**Interfaces:**
- The harness loads the built app (`pnpm build` then `vite preview` or the dev server)
  in two iframes with separate localStorage/identity contexts, simulates the production
  roster (remote only), and drives: owner lobby -> guest join/ready -> owner start ->
  both taps on one tile -> wrong tap/miss -> spectator join/blocked input -> pause/resume
  or owner leave.
- Acceptance: both scores update on the shared board; simultaneous correct taps both
  score and advance once; a wrong tap eliminates only that player; a spectator cannot
  tap/ready/start; guest leave pauses without reseating; owner minimize pauses and
  resume works; no console errors.

- [ ] **Step 1: Build the app** and serve the preview/dev server on a concrete local
  port (for example `http://localhost:5173/`).

- [ ] **Step 2: Load the harness in a real browser** (browser automation) with two active
  iframes/tabs, bring them to front, and exercise the acceptance flow. Read actual DOM
  and canvas state, not frozen text.

- [ ] **Step 3: Fix failures** in the owning task's files and re-run the full flow.
  If real Free4Talk developer mode is reachable, repeat with two real browser profiles;
  otherwise record that the mock harness passed and the real-room check is outstanding.

- [ ] **Step 4: Run** `pnpm test`, `pnpm lint`, `pnpm build` and confirm all green.

### Task 6: Docs, metadata, and final verification

**Files:**
- Modify: `README.md`
- Modify: `FREE4TALK.md`
- Modify: `AGENTS.md` if the architecture/testing sections become stale
- Modify: app metadata/description only if the store-facing text should mention
  multiplayer; otherwise note that resubmission/publish metadata is a separate step.

- [ ] **Step 1: Update docs** with the lobby, shared-board rules, authority model,
  seat/spectator behavior, pause/leave/host-lost behavior, and how to run the two-client
  harness. Keep the existing single-player docs accurate for standalone mode.

- [ ] **Step 2: Run** `pnpm test`, `pnpm lint`, `pnpm build`; fix any failures.

- [ ] **Step 3: Verify** the built app from the production preview, not only the dev
  server, with the harness. Confirm relative asset paths and the 48x48 icon still exist.

- [ ] **Step 4: Report** what changed, what was verified, what remains (real-room check
  if unavailable), and any known limitations. Do not claim real-room verification that
  did not happen.
