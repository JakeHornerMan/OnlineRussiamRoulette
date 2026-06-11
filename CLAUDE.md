# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Browser-based 3D multiplayer Russian roulette party game. Server-authoritative (Node + Colyseus), React + react-three-fiber client, WebRTC mesh voice chat. `applicationOverviewPrompt.md` is a complete, accurate as-built architecture document — read the relevant section before working on an unfamiliar subsystem.

## Feature documents (required practice)

Every feature lives in `docs/features/<feature-slug>/` with up to two documents:

- **`<FeatureName>FeatureRequest.md`** — written *before* implementing a major feature: motivation, current constraints, options considered with a recommendation, a phased step-by-step work breakdown (each step with a "done when" criterion), risks/open questions, out-of-scope, and acceptance criteria. Carries a `Status:` line (proposed / in progress / shipped). Example: `docs/features/mobile-app/MobileAppFeatureRequest.md`.
- **`<FeatureName>OverviewPrompt.md`** — the high-level *as-built* architecture doc, written when the feature ships and updated whenever the feature changes. Covers the *why* and cross-file shape (key design decision, components and data flow, lifecycle, extension points) — not line-by-line code description. Example: `docs/features/enemy-bots/EnemyBotsOverviewPrompt.md`.

Read the relevant feature doc(s) before modifying a feature. When a feature request gets implemented, update its status and write the overview prompt.

## Road to prod tracker (required practice)

`roadToProd.md` (repo root) is the living tracker of everything pending between current state and production launch — mid-level technical steps with "done when" criteria. Edit it often: add an item the moment work surfaces a new production gap (rotating tunnel, missing TURN, un-managed process, etc.), and update/remove items as they're resolved. `RoadToProd.pdf` (repo root) is the human-facing export of the same content — regenerate it from the .md whenever the .md changes meaningfully (markdown → weasyprint; see the python snippet pattern in git/session history, or any md→pdf path). The .md is the source of truth; never edit the PDF directly.

## The one inviolable rule

**The chamber sequence (order of live/blank rounds) never leaves the server.** Clients only ever learn the counts (`liveCount`/`blankCount`) and past shot outcomes. The secret lives in private fields on `GameRoom` (`chamber`, `chamberPointer`) — never in the Colyseus schema, never in any broadcast message. `server/test/secrecy.test.ts` introspects the schema definitions and fails the build if a banned field is synced; the smoke test asserts no chamber data crosses the wire. Never add chamber data to `shared/src/schema.ts` or to any `EVT` payload.

## Commands

All run from the repo root (npm workspaces monorepo: `shared`, `server`, `client`):

```bash
npm install
npm run dev:server         # tsx watch, Colyseus on :2567
npm run dev:client         # Vite on :5173 (open two tabs to play)
npm test                   # vitest unit tests (server workspace)
npm run smoke              # end-to-end: real server + 2 real clients, full match, secrecy asserted
npm run build              # vite build → client/dist
npm run build:app          # vite --mode app (bakes client/.env.app) + cap sync into iOS/Android shells
npm start                  # single process: SPA + game server on :2567
```

Mobile: one codebase, three targets. `client/android/` and `client/ios/` are code-free Capacitor shells around the same `dist` bundle the web serves — never put game code or per-platform features there. Platform behavior goes through `client/src/platform/` (`native.ts` no-ops on web, `storage.ts`). App bundles must be built with `build:app` (no same-origin fallback inside a shell). After `npm run build`, re-run `npm run build:app` if shipping shells, and note `build:app` leaves `dist` as the app build — run plain `build` last when deploying web.

Single test file: `npm -w server run test -- test/rules.test.ts` (or `npx vitest run test/rules.test.ts` from `server/`). Typecheck: `npm -w server run typecheck` / `npm -w client run typecheck` (no aggregated root script).

The smoke test uses `RR_TIME_SCALE=0.05` to compress all server phase timers; every timer in `GameRoom` goes through `ms(base) = base × RR_TIME_SCALE`, so the production code path is exercised with no test-only branches.

## Architecture

Three communication planes:
1. **Control plane** — WebSocket (Colyseus). All game truth, chat, and WebRTC signaling (relayed as opaque blobs by `GameRoom`, ~10 lines — no separate signaling server).
2. **Media plane** — WebRTC P2P audio mesh (≤6 players), STUN/TURN (coturn) for NAT traversal. The game server never touches audio.
3. **Asset plane** — static SPA served by the same Express/Node process (or a CDN later).

### `shared/` — the contract (imported by both sides as TS source, no build step)
- `gameConfig.ts` — every tunable number (lives, cash, phase timings, chat limits, voice thresholds). Never inline gameplay constants elsewhere.
- `protocol.ts` — `MSG` (client→server intents) and `EVT` (server→client discrete events) constant maps. Never hardcode message-name strings.
- `schema.ts` — Colyseus synced state, **public facts only**. Uses `defineTypes` + `declare`d fields + constructor assignment (NOT decorators — avoids compiler-flag coordination across tsx/Vite/tsc, and class-field initializers would shadow the accessors `defineTypes` installs). Deliberately NOT re-exported from `index.ts`; server imports it via the `@rr/shared/schema` subpath, client never imports it.
- `aiming.ts` — pure aim-cycle function called identically on client (optimistic camera tween) and server (authoritative `aimTargetSeat`).

### `server/` — the only holder of truth
- `rooms/GameRoom.ts` — the state machine (waiting → round_intro → spin → turn → resolve → round_end/match_end → rematch reset). All transitions are server-initiated (validated intent or server timer). Clients request; they never cause state changes. Handles disconnect grace (60 s seat reservation), host migration (lowest seat), auto-pass timers.
- `game/chamber.ts` / `rules.ts` / `turns.ts` — pure, unit-tested logic (secret generation, action→outcome table, next-living-seat). Rule variants (bonus turns, pass semantics) belong here and in `gameConfig.ts`, not in the room.
- Room **lock/unlock IS the lobby filter**: locked on game start (delisted), unlocked on rematch reset. No filtering code.

### `client/` — three layers communicating only through the zustand store
- `state/store.ts` — single store: `screen`, `game` (plain-object mirror of synced state, rebuilt per delta), `localAim` (optimistic), `fx` (latest discrete event with monotonic `seq` — consumers compare seq to detect new events; no event emitter), chat/voice/error state.
- `net/NetClient.ts` — Colyseus client: state mirroring, intent senders, EVT fan-out to fx/SFX/chat/voice. Endpoint resolution: `VITE_SERVER_URL` → dev-port heuristic (:5173 → ws://host:2567) → same-origin (what makes tunnels/proxies work unmodified).
- `scene/` — r3f. First-person camera with **no free look**: aim is a discrete seat index, camera slerps to it. You never render yourself; `PlayerAvatar` is remote players only. `assets/AssetProvider.ts` is the art seam — scene components consume only the interface (procedural primitives now, glTF later, zero scene changes).
- `audio/MeshVoiceService.ts` — WebRTC mesh. Lower seat index initiates each pair. Gun-holder priority ducking is computed identically on every client from synced `currentTurnSeat` + local VAD. Swappable for an SFU behind the same surface (`join/leave/setPriority/setMuted/syncPeers/onSignal`).

## Gotchas (hard-won; see §15 of the overview doc)

- **`colyseus` is CJS-only under Node ESM** (no `exports` map). Server and shared packages must stay CJS (no `"type": "module"`); `tsx` handles TS→CJS. Don't add `type: module` to them.
- **Don't put literal control bytes in source.** The chat sanitizer filters by `codePointAt` comparison instead of a control-char regex for this reason.
- Remote WebRTC streams are silent in WebAudio unless also attached to a (muted) `<audio>` element — that's why each peer has one.
- The shared `AudioContext` must be created inside a user-gesture handler (`ensureAudio()` in MainMenu) for mobile autoplay policies.
