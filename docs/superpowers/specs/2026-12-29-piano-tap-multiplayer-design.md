# Piano Tap Multiplayer Design

Date: 2026-12-29
Status: approved by owner (option 1: shared-board duel)

## Intent

Free4Talk review rejected Piano Tap as a standalone game. This change adds a lobby and a
synchronized two-player mode so the app is an interactive room experience. The existing
single-player game remains available when the app is opened outside Free4Talk.

The reviewer's acceptance shape:

1. A lobby where participants join before the game, guests take an available player
   position, the lobby lists participants, and the OWNER starts once players are ready.
2. At least two participants play in the same session, with actions and game state
   synchronized, and other participants can follow the game.

## Goals

- Two player seats: OWNER is seat 1; the first guest to join takes seat 2; extra guests
  are app-level spectators.
- OWNER-authoritative game state. Guests submit intents; the OWNER validates and
  publishes snapshots. No client-authoritative board or score.
- Lobby with participants, seats, ready state, and an OWNER-only Start action enabled
  only when both seats are filled and both players are ready.
- One shared tile board during play. Both players tap the same target. A correct tap
  scores for the tap-er and advances the board. A wrong tap or a missed target
  eliminates that player. Last standing wins; if both are eliminated on the same tick,
  higher score wins; equal scores draw.
- Spectators receive snapshots and see the shared board and scores, with no controls.
- Pause when the OWNER's window is minimized; resume on return to NORMAL only if the
  seats are still valid. A GUEST minimizing does not pause the round by default.
- A seated player leaving pauses the round and requires an explicit OWNER end/lobby
  action. A new participant ID never fills an empty seat mid-game.
- No OWNER takeover. If the OWNER leaves, guests show host-lost; a new OWNER is a new
  session, not a resume.
- Solo mode outside Free4Talk is unchanged.

## Non-goals / anti-goals

- No server, database, account, login, or shared-state service. Free4Talk remains the
  only transport and identity source.
- No chat, emoji reactions, or social/messaging features.
- No more than two player seats. The platform documents only OWNER/GUEST and has no
  spectator role; third+ participants are app-level spectators.
- No client-authoritative moves, no peer-to-peer authority, no OWNER election or
  takeover, no localStorage/IndexedDB authority.
- No UDP for authoritative game state. UDP may only carry optional best-effort data if
  added later.
- No changing the published app path or moving the app after publication.

## Constraints

- Free4Talk assigns only OWNER and GUEST. PARTICIPANT_LIST is remote-only in production;
  the local participant must be synthesized from ME into every roster view. Never gate
  readiness, start, or "in room" status on self appearing in PARTICIPANT_LIST.
- A new participant ID never inherits an old seat, board, or score. A same-ID return can
  reclaim a seat only under the explicit reconnect rules.
- Shared state exists only through messages. Trust the forwarded `from`; never trust a
  sender ID inside a payload.
- Static app, relative asset URLs, no external runtime requests. Keep the 48x48 icon and
  `index.html`.
- One OWNER per app session. If runtime discovery shows zero, multiple, or changing
  owners, stop before game authority and add an explicit new-session rule.

## Approaches considered

1. Shared-board duel (chosen). One tile sequence, both players tap the same target,
   per-player score/life, last standing wins. Directly interactive, one board for
   spectators, reuses the current renderer. Requires target-index taps and per-frame
   batching so two correct taps on the same tile both score instead of the second being
   read as a wrong tile.
2. Parallel boards. Each player gets an identical board and run with a synchronized
   start, then scores are compared. Simpler and preserves the solo feel, but they play
   separately; weaker on "interact with each other".
3. Alternating turns on one board. Easiest shared state, but turns a reflex game into a
   turn-based game; not recommended.

## Session and authority design

- Vendor a trimmed copy of the platform's proven `session.ts`,
  `free4talk-transport.ts`, and `room-generation.ts` from the free4talk monorepo. Keep
  the envelope (protocolVersion 1, sessionId, messageId, per-sender sequence, senderId
  replaced by the authenticated `from`), owner-only dispatch, stale/duplicate rejection,
  and bounded snapshot resync.
- Add a small owner-only publish path for continuous play updates (scroll and miss
  resolution) so the OWNER can republish at a fixed cadence without treating animation
  as a discrete player action.
- Guests bootstrap to the OWNER with a correlated request/response, receive the current
  sessionId, then create their authoritative session and request a snapshot. A guest
  never invents a session ID. Duplicate bootstrap responses are ignored when a guest
  session already exists; the existing session resyncs.
- Seats are per round. Seat 1 is the OWNER, fixed. Seat 2 is the first guest who joins
  an open lobby seat. A new ID never fills an empty seat mid-game. After a round ends,
  returning to lobby clears seats so new guests can take them.
- Snapshot schema includes the tile sequence, next index, scroll, per-seat score/alive/
  ready/last target/end reason, phase, result, and pause reason. Reject malformed or
  stale snapshots; never partially apply.
- Publish on every discrete change and at a fixed cadence (about 20 Hz) while playing so
  guests see the board move. The OWNER runs the simulation loop once, not in an effect
  keyed on re-render.

## Game rules (pure reducer)

State:

- phase: lobby | playing | paused | finished
- seats: seat 1 (OWNER) and seat 2 (guest), each with id, score, alive, ready,
  lastTargetIndex, endReason
- tiles: 900-entry column sequence for the round, no adjacent repeats
- nextIndex, scroll, startedAtMs, result, pauseReason

Actions (sender identity is the authenticated Free4Talk id, never a payload field):

- JOIN: guest, lobby, seat 2 empty -> assign seat 2, ready false. Otherwise reject.
- READY: seated, alive player -> toggle/set ready. OWNER can ready too.
- START: OWNER, lobby, both seats filled, both ready -> generate round, phase playing,
  scores 0, scroll/nextIndex reset, both lastTargetIndex 0.
- TAP: seated, alive player, phase playing, targetIndex === nextIndex, column equals the
  current tile column, and the tile has not passed the bottom. Score the sender and mark
  their lastTargetIndex. Per-frame batching collects TAP actions from both players and
  applies them against the same pre-batch state, so two correct taps on the same tile
  both score and advance once. A wrong tap for the current target eliminates that
  player with reason wrong. Duplicate taps for an already-scored target are ignored.
- TICK / owner publish: advance scroll, resolve misses, and finish when both players are
  out or one player remains. A player whose current target passes the miss threshold
  without being scored is eliminated with reason miss.
- Finish: one player remains -> that player wins (last standing). Both out on the same
  tick -> higher score wins; equal scores draw. Result includes winner/reason/final
  scores.
- PAUSE / RESUME: OWNER only. Pause while minimized; resume only if both seats are
  still filled and alive.
- PLAYER_LEFT / END_ROUND: OWNER only. A seated player leaving pauses with
  opponent-left/left; the OWNER can end the round and return to lobby. No new ID takes
  the seat mid-game.
- REMATCH: OWNER only, from finished, same seats, new round/epoch content but the same
  session id. BACK_TO_LOBBY: OWNER only, clears seats and returns to lobby.
- Spectators have no seat, cannot TAP/READY/START, and see read-only state.

Late join:

- Lobby with seat 2 open: guest may JOIN and take seat 2.
- Playing/paused/finished: a guest who is not seated is a spectator and cannot join.
- Same-ID return while paused can reclaim/resume under the explicit reconnect rule; a
  new ID cannot fill the seat mid-game.

## UI

- Lobby: title, participant list with You/Host/Player 2/Spectator badges, seat and ready
  state, local Ready toggle, guest Join-as-Player-2 when a seat is open, OWNER Start
  (disabled with a reason otherwise), and a connecting/host-lost state.
- Playing: shared canvas, HUD with both scores and your status, input only for a seated
  alive local player. Spectators see no controls.
- Paused: reason and, for the OWNER, End round / Back to lobby. Guests see the pause.
- Finished: winner/draw, both final scores, reason, OWNER Rematch / Back to lobby;
  players/spectators see Waiting for host.
- Mute remains honored in MINIMIZED. Existing best-score/mute persistence stays.
- Solo `PianoTap` remains the standalone view.

## Files / implementation outline

- `src/utils/pianoTapMultiplayer.ts`: pure types, state creation, action validation,
  reducer, tap batching, advance/miss/finish, state guards. No DOM/audio/React.
- `src/multiplayer/`: vendored trimmed bridge/transport/session/room-generation modules
  adapted to the existing `public/free4talk.js` event client, plus a hook that owns the
  host session, bootstrap, authoritative session, seats, and loop.
- `src/components/MultiplayerPianoTap.tsx`: lobby/play/paused/finished UI, shared canvas,
  input routing, spectator guards.
- `src/components/Lobby.tsx` and result/pause overlays as needed.
- `src/App.tsx`: choose multiplayer inside Free4Talk, solo outside; keep Free4Talk
  wiring and mute behavior.
- Tests: pure reducer/action/batch/miss/elimination/tie-break/stale-action/late-join/
  seat-replacement cases; session/transport resync and duplicate handling; two-client
  harness with a mock parent and, if reachable, real Free4Talk developer mode with two
  browser profiles.

## Verification

- `pnpm test`, `pnpm lint`, `pnpm build` green.
- Two-client test: owner lobby, guest joins/ready, owner starts, both taps score on the
  same tile, wrong tap eliminates one player, miss resolves, spectator blocked, pause/
  resume, refresh/new-ID and owner-left paths as implemented.
- Real-room check in Free4Talk developer mode with two profiles if available; otherwise
  state that the mock harness passed and the real-room check is still outstanding.
- Update README/FREE4TALK.md and app metadata/description if the feature changes the
  store-facing description.

## Risks / unknowns

- Free4Talk refresh/OWNER-reassignment behavior is not fully verified. Treat a changed
  OWNER identity as a new session/lobby, not a resume. A handshake spike or two-profile
  test must confirm before claiming reconnect support.
- Continuous snapshots at 20 Hz add bandwidth; keep the payload small and coalescing.
  If latency or load is a problem, move only the scroll overlay to best-effort UDP and
  keep scores/nextIndex/phase on TCP.
