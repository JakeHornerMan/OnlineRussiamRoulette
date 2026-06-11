# Russian Roulette — Application Overview (As Built)

> An in-depth technical architecture document for the implemented MVP. This describes the
> system **as it actually exists in this repository** — every component, the data that flows
> between them, the exact lifecycle of a game, and the reasoning behind each decision. It is
> written so that an engineer (or an LLM agent) with zero prior context can read it top to
> bottom and then navigate, extend, or debug any part of the codebase confidently.

---

## Table of contents

1. [What the application is](#1-what-the-application-is)
2. [System topology — the three planes](#2-system-topology--the-three-planes)
3. [Repository layout and the workspace model](#3-repository-layout-and-the-workspace-model)
4. [The `/shared` package — the single contract](#4-the-shared-package--the-single-contract)
5. [The server — every component in depth](#5-the-server--every-component-in-depth)
6. [The authoritative game lifecycle, phase by phase](#6-the-authoritative-game-lifecycle-phase-by-phase)
7. [The client — every component in depth](#7-the-client--every-component-in-depth)
8. [The 3D scene and the no-free-look camera](#8-the-3d-scene-and-the-no-free-look-camera)
9. [Voice chat — WebRTC mesh and priority ducking](#9-voice-chat--webrtc-mesh-and-priority-ducking)
10. [Anatomy of a single shot, end to end](#10-anatomy-of-a-single-shot-end-to-end)
11. [Security model and anti-cheat](#11-security-model-and-anti-cheat)
12. [Edge cases: disconnects, host migration, rematch](#12-edge-cases-disconnects-host-migration-rematch)
13. [Testing and verification strategy](#13-testing-and-verification-strategy)
14. [Build, run, and deployment](#14-build-run-and-deployment)
15. [Implementation notes, gotchas, and decisions made during the build](#15-implementation-notes-gotchas-and-decisions-made-during-the-build)
16. [Extension points — where to plug in what comes next](#16-extension-points--where-to-plug-in-what-comes-next)

---

## 1. What the application is

A browser-based, mobile-landscape-friendly, first-person 3D multiplayer party game inspired by
Russian roulette. Players gather in a public room (2–6 people), sit in a circle around a table
in a dark room, and take turns with a six-position revolver loaded with a hidden mix of live and
blank rounds. On your turn you can **shoot another player**, **shoot yourself** (higher cash
reward), or **pass**. Every player has **3 lives**; the last player alive wins the match.
Players talk over **live voice chat** (the current gun-holder's voice has priority — everyone
else is automatically ducked while the holder speaks) and **text chat**.

The defining design constraint: **the order of live/blank rounds is hidden information.**
Players are told *how many* live and blank rounds were loaded ("3 LIVE / 3 BLANK"), but never
the sequence. Everything else in the architecture follows from making that secret impossible to
leak or forge.

### The player-facing flow

1. **Main menu** — enter a display name; choose *Host a room* (with a room name) or *Join a room*.
2. **Server browser** — a live-refreshing list of public rooms that have **not started yet**.
   Started or full rooms drop off the list automatically.
3. **Waiting room** — players spawn into the dark 3D room. The host sees a **Start Game** button
   that enables at 2+ players.
4. **In game** — chamber load reveal → revolver spin picks the first actor → turns proceed
   clockwise → shots resolve with muzzle flash/SFX → chamber exhausts and reloads → players drop
   to 0 lives and are eliminated → one player remains → victory screen → automatic return to the
   waiting room for a rematch (lives reset, session currency retained).

---

## 2. System topology — the three planes

The system separates concerns into three independent communication planes. Understanding this
split explains almost every file in the repo.

```
┌─────────────────────────────────────────────────────────────────────┐
│  Browser client (React + react-three-fiber)                         │
│                                                                     │
│   UI layer ──── 3D scene ──── NetClient ──── MeshVoiceService       │
│      │             │             │                  │               │
└──────┼─────────────┼─────────────┼──────────────────┼───────────────┘
       │             │             │ WebSocket        │ WebRTC media (P2P mesh)
       │   static    │             │ (control plane)  │
       │   assets    │             ▼                  ▼
       │  (bundled)  │   ┌──────────────────┐   ┌──────────────┐
       └─────────────┴──▶│ Node + Colyseus  │   │ other peers  │
                         │  - LobbyRoom     │   │ (≤5)         │
                         │  - GameRoom(s)   │   └──────▲───────┘
                         │  - voice relay   │          │ STUN/TURN when
                         │  - static SPA    │   ┌──────┴───────┐
                         └──────────────────┘   │   coturn     │
                                                └──────────────┘
```

1. **Control/state plane — WebSocket (Colyseus).** All game truth: room listings, seats, turns,
   lives, currency, aim directions, chat messages, and the *outcomes* of shots. Also carries
   WebRTC signaling (SDP/ICE) as opaque relayed messages, so no separate signaling server exists.
   TCP/WebSocket is sufficient because the game is turn-based and low-frequency — there is no
   physics or continuous movement to sync.

2. **Media plane — WebRTC peer-to-peer audio.** Voice flows directly between browsers in a full
   mesh (≤6 players → at most 15 links, in practice each client maintains ≤5 connections). The
   game server never touches audio bytes. STUN discovers public addresses; TURN (coturn) relays
   when carrier-grade NAT defeats direct connection (common on mobile).

3. **Asset plane — static HTTP.** The built client SPA (one HTML file, one JS bundle, one CSS
   file). In the MVP single-node deployment, the *same* Node process serves these via Express;
   in a scaled deployment they move to a CDN without any code change.

---

## 3. Repository layout and the workspace model

The repo is an **npm workspaces monorepo** with three packages:

```
/
├─ package.json              # workspace root; aggregated scripts (dev/test/build/start/smoke)
├─ shared/                   # @rr/shared — imported by BOTH client and server
│  └─ src/
│     ├─ gameConfig.ts       # every tunable number in the game (see §4)
│     ├─ protocol.ts         # message/event name constants + typed payloads
│     ├─ types.ts            # plain view types (GameView, PlayerView, LobbyEntry, GamePhase)
│     ├─ schema.ts           # Colyseus synced schema classes (PUBLIC state only)
│     ├─ aiming.ts           # pure aim-cycling logic shared by client & server
│     └─ index.ts            # re-exports everything EXCEPT schema (see §4.3)
│
├─ server/                   # @rr/server — Node + Colyseus, the only holder of truth
│  ├─ src/
│  │  ├─ index.ts            # boot: express + colyseus, room registration, static SPA serving
│  │  ├─ rooms/
│  │  │  ├─ GameRoom.ts      # THE state machine; holds the SECRET chamber as private fields
│  │  │  └─ LobbyRoom.ts     # re-export of Colyseus' built-in lobby (documentation shim)
│  │  └─ game/
│  │     ├─ chamber.ts       # secret chamber generation (Fisher–Yates, injectable RNG)
│  │     ├─ rules.ts         # pure rules engine: action + chamber → outcome
│  │     └─ turns.ts         # next-living-player (clockwise, skip dead/disconnected)
│  ├─ test/                  # vitest unit tests incl. the schema secrecy test
│  ├─ scripts/smoke.ts       # full end-to-end match played over a real socket
│  └─ Dockerfile             # single-image build: client bundle + server runtime
│
├─ client/                   # @rr/client — Vite + React + react-three-fiber
│  └─ src/
│     ├─ main.tsx            # entry; renders <App/>
│     ├─ styles.css          # the entire 2D look; landscape/touch/safe-area aware
│     ├─ state/store.ts      # zustand store: screen, mirrored game state, fx, chat, voice
│     ├─ net/NetClient.ts    # Colyseus client: state mirroring, intents, event fan-out
│     ├─ ui/                 # App, MainMenu, ServerBrowser, HUD, Controls, Chat
│     ├─ scene/              # GameScene, seats math, PlayerAvatar, Gun, CameraRig
│     ├─ assets/             # AssetProvider seam + PrimitiveAssetProvider (procedural art)
│     └─ audio/              # sfx.ts (procedural sounds) + MeshVoiceService.ts (WebRTC)
│
└─ infra/
   ├─ docker-compose.yml     # Tier-1: game container + coturn
   └─ coturn/turnserver.conf # STUN/TURN config
```

**Why a monorepo with a shared package:** the protocol is the contract. If client and server
each had their own copy of message names, payload shapes, or the aim-cycling function, they
would inevitably drift. Here both sides *import the same TypeScript source*; a breaking change
fails compilation on both ends at once. The server runs TS directly via `tsx` (no build step);
the client bundles shared sources through Vite.

---

## 4. The `/shared` package — the single contract

### 4.1 `gameConfig.ts` — every tunable in one place

All gameplay numbers are constants here, never inlined in logic:

| Constant | Value | Meaning |
|---|---|---|
| `MAX_PLAYERS` / `MIN_PLAYERS` | 6 / 2 | room capacity / start threshold |
| `CHAMBER_SIZE` | 6 | revolver positions per round |
| `LIVE_RANGE` | `[1, 4]` | random live-round count per chamber (**[OPEN-1]** default; set `[1,1]` for classic) |
| `STARTING_LIVES` | 3 | lives per match |
| `CASH_SHOOT_OTHER` / `CASH_SHOOT_SELF` | 100 / 250 | currency awards (self-shot pays more) |
| `TURN_TIMEOUT_MS` | 30 000 | idle turns auto-pass |
| `REVEAL_MS`, `SPIN_MS`, `RESOLVE_MS`, `PASS_RESOLVE_MS`, `ROUND_END_MS`, `MATCH_END_MS` | 3000/2500/2200/900/2500/6000 | server-driven phase pacing; clients animate within these windows |
| `RECONNECT_GRACE_SEC` | 60 | seat held for a dropped player |
| `DISCONNECT_AUTOPASS_MS` | 5 000 | dropped player's pending turn auto-passes after this |
| `CHAT_MAX_LENGTH`, `CHAT_RATE_COUNT`, `CHAT_RATE_WINDOW_MS` | 200 / 5 / 5000 | chat caps |
| `VOICE_DUCK_GAIN` | 0.25 (≈ −12 dB) | gain applied to non-holders while the holder speaks |
| `VOICE_VAD_THRESHOLD` | 0.04 | RMS threshold for "is speaking" |

Currency is tracked and displayed but spends on nothing yet, exactly per the brief.

### 4.2 `protocol.ts` — names and payload types

Two constant maps so neither side ever hardcodes a string:

- **`MSG` (client → server intents):** `startGame`, `setReady`, `aim {dir}`,
  `shoot {target: "self"|seat}`, `pass`, `chat {text}`, `voiceSignal {toSeat, sdp?|ice?}`,
  `micActive {active}`.
- **`EVT` (server → client discrete events):** `gameStarted`, `chamberLoaded {liveCount,
  blankCount}`, `spinStarted`, `spinResult {seatIndex}`, `turnChanged {seatIndex}`,
  `shotResolved {shooterSeat, targetSeat, result, targetLives}`, `turnPassed {seatIndex}`,
  `playerEliminated {seatIndex}`, `roundEnded {roundNumber}`, `matchEnded {winnerSeat}`,
  `chat {fromSeat, text, ts}`, `voiceSignal {fromSeat, …}`, `error {code, message}`.

Note the two message styles: **synced state** (continuous truth — handled automatically by
Colyseus delta sync, §4.3) and **discrete events** (things that *happen once* and drive
animations/SFX/banners). `shotResolved` deliberately reports only the consumed round's result —
never anything about upcoming chamber positions.

### 4.3 `schema.ts` — the synced state (public only)

Colyseus synchronizes a typed schema tree from server to all clients as binary deltas. The
schema is therefore *exactly* the set of facts every player is allowed to know:

```
GameState
├─ status: "waiting"|"round_intro"|"spin"|"turn"|"resolve"|"round_end"|"match_end"
├─ hostId, roundNumber, currentTurnSeat, maxPlayers, winnerSeat
├─ chamberSize, liveCount, blankCount, shotsFired      ← PUBLIC chamber info only
└─ players: Map<sessionId, PlayerState>
   └─ id, displayName, seatIndex, livesRemaining, currency,
      isAlive, isReady, aimTargetSeat, micActive, connected
```

Implementation details that matter:

- Schema classes use **`defineTypes` instead of decorators**. This was a deliberate build
  decision: decorator-based schemas require `experimentalDecorators` +
  `useDefineForClassFields=false` coordination across three different compilers (tsx/esbuild on
  the server, Vite/esbuild on the client, tsc for typechecking). `defineTypes` + `declare`d
  properties + constructor assignment works identically everywhere with zero flags.
- `shared/src/index.ts` **does not re-export `schema.ts`.** The server imports it explicitly via
  the `@rr/shared/schema` subpath; the client never imports it at all (colyseus.js reconstructs
  state types at runtime from the serializer's reflection handshake). This keeps `@colyseus/schema`
  class machinery out of the client bundle and makes "the chamber is not in the schema"
  independently testable (§13).
- `currentTurnSeat` does double duty: it drives the turn UI **and** is the voice-priority input
  (§9). One synced value, two features, zero extra messages.
- `aimTargetSeat` is how everyone sees everyone else's head/gun turn. It changes only on button
  presses, so it is tiny, low-frequency, and unspoofable (the server computes it).

### 4.4 `aiming.ts` — shared pure logic

The aim cycle for a player is: *other living seats in clockwise order starting from their own
seat, then their own seat (= aim at self) last*. `nextAimTarget(current, dir, selfSeat,
livingSeats)` steps through that cycle with wrapping, skipping dead players (the dead are simply
absent from `livingSeats`).

This function is called in **two places with the same inputs**: on the client the moment you tap
◀/▶ (instant, optimistic camera tween) and on the server when the `aim` intent arrives
(authoritative `aimTargetSeat` update). Because it is pure and shared, both always land on the
same seat — the client gets responsiveness without owning any truth.

### 4.5 `types.ts` — plain view types

`GameView` / `PlayerView` are plain-object mirrors of the schema used on the client side of the
wire (the client converts incoming schema state to these), plus `LobbyEntry` for the server
browser. Keeping the client working in plain objects means React/zustand sees ordinary
immutable-ish snapshots rather than live mutating Colyseus proxies.

---

## 5. The server — every component in depth

### 5.1 `index.ts` — boot

One Node process hosts everything:

- An **Express app** providing `/health` and, when `client/dist` exists, serving the built SPA
  with an SPA-fallback route (any non-matchmaking path → `index.html`). This is what makes the
  single-container/single-tunnel deployment work: HTTP *and* WebSocket share one port (2567).
- A **Colyseus `Server`** attached to the same HTTP server. Two room types are registered:
  - `"lobby"` — Colyseus' built-in `LobbyRoom`, which pushes realtime room-listing updates to
    subscribed clients (available for future use; the shipped client polls instead, see §7.3).
  - `"game"` — our `GameRoom`, with `enableRealtimeListing()` so lobby data stays fresh.

### 5.2 `game/chamber.ts` — the secret generator

`generateChamber(size, liveRange, rng)` picks a uniform live-count within `LIVE_RANGE`, fills
the rest with blanks, and Fisher–Yates shuffles. The RNG is injectable purely for deterministic
testing. The returned `boolean[]` (`true` = live) **is the secret**; it is handed to exactly one
place — a private field on `GameRoom` — and nowhere else.

### 5.3 `game/rules.ts` — the pure rules engine

`resolveAction({kind, chamber, shotsFired})` → `{consumed, result, cashAwarded}`:

| Action | Consumes chamber? | Result | Cash |
|---|---|---|---|
| `shootOther` | yes | `chamber[shotsFired]` → `"live"` / `"blank"` | `CASH_SHOOT_OTHER` |
| `shootSelf` | yes | same read | `CASH_SHOOT_SELF` (higher) |
| `pass` | **no** | `null` | 0 |

It is deliberately *thin*: no damage application, no turn advancement, no networking — those are
GameRoom's job. That separation is what makes the table above unit-testable in isolation, and
makes rule flips (e.g. **[OPEN-2]** "blank self-shot grants a bonus turn", or **[OPEN-3]**
"pass consumes a chamber") one-line changes with obvious blast radius. Cash is awarded for the
*act* of shooting, regardless of live/blank, matching the brief. Calling it with an exhausted
chamber throws — by contract the room ends the round before that can happen.

### 5.4 `game/turns.ts` — turn order

`nextLivingSeat(fromSeat, seats)` returns the next **alive** seat in ascending-seat-index order
with wraparound ("clockwise"), preferring **connected** players and falling back to
disconnected-but-alive ones only when nobody connected remains (so a fully-AFK table still
advances via auto-pass rather than deadlocking). Returns `-1` when no other living seat exists —
the room reads that as "match over".

### 5.5 `rooms/GameRoom.ts` — the authoritative state machine

This is the heart of the application (~450 lines). Key structural facts:

- **Secret fields:**
  ```ts
  private chamber: boolean[] = [];
  private chamberPointer = 0;   // mirrors state.shotsFired; defense in depth
  ```
  These are plain class fields on the room object. Colyseus serializes *only* the schema tree
  passed to `setState()`, so this data is physically incapable of reaching a client. The
  duplicated pointer means even a bug that desynced `state.shotsFired` couldn't shift which
  round a shot consumes without showing up in tests.
- **All transitions are server-initiated**, either by a validated client intent (`startGame`,
  `shoot`, `pass`) or by a server clock timer (`this.clock.setTimeout`). Clients can *request*;
  they can never *cause* a state change directly.
- **Phase pacing is time-scalable.** Every timer duration runs through
  `ms(base) = base × RR_TIME_SCALE`. Production uses scale 1; the smoke test sets
  `RR_TIME_SCALE=0.05` and plays an entire multi-round match in seconds. Same code path, no
  test-only branches inside the logic.
- **Lifecycle handlers:**
  - `onCreate` — builds `GameState`, sanitizes + stores the room name in metadata (the server
    browser reads metadata), registers all message handlers.
  - `onJoin` — rejects if the game already started (belt-and-braces; the room is also *locked*
    during play so matchmaking won't route anyone here), assigns the **lowest free seat**,
    creates `PlayerState`, makes the first joiner host.
  - `onLeave` — see §12.
  - `onDispose` — clears timers. Rooms auto-dispose when empty (Colyseus default).

### 5.6 Voice signaling relay

`voiceSignal` handling is ~10 lines: look up the addressee by seat, forward `{fromSeat, sdp?,
ice?}` to that one client. The server treats SDP/ICE as opaque blobs — it cannot and does not
interpret media negotiation. Riding the existing authenticated WebSocket means there is no
separate signaling service, no extra auth surface, and signaling automatically dies with room
membership.

### 5.7 Chat

Server-side per-client sliding-window rate limit (5 messages / 5 s), control-character
stripping, 200-char cap, then broadcast as `chat {fromSeat, text, ts}`. The sanitizer
intentionally avoids regex character-class escapes (a build-time lesson — see §15) and filters
by code point.

---

## 6. The authoritative game lifecycle, phase by phase

```
WAITING ──startGame(host, ≥2 players)──▶ ROUND_INTRO ──REVEAL_MS──▶ SPIN
   ▲                                         ▲                        │ SPIN_MS
   │                                         │ ROUND_END_MS           ▼
   │ MATCH_END_MS                        ROUND_END ◀──chamber────  TURN ◀────────────┐
   │                                         ▲       exhausted      │ shoot/pass     │
MATCH_END ◀──── living ≤ 1 ────────────── RESOLVE ◀────────────────┘                │
                                             │ RESOLVE_MS / PASS_RESOLVE_MS          │
                                             └────────── next living seat ───────────┘
```

**WAITING.** Room is unlocked → listed in the server browser. Joiners take the lowest free
seat. The host's Start button (HUD) sends `startGame`; the server validates host identity and
player count, resets lives/aliveness, **locks the room** (instantly delisting it), broadcasts
`gameStarted`, and enters ROUND_INTRO.

**ROUND_INTRO.** The server generates a fresh secret chamber, publishes *counts only*
(`liveCount`, `blankCount`, `shotsFired=0`) into synced state, and broadcasts `chamberLoaded`.
Clients play the reveal banner + reload SFX during `REVEAL_MS`. Note the asymmetry that defines
the game: the *array* stays in a private field; the *counts* go public.

**SPIN.** `spinStarted` broadcast → clients animate the revolver spinning on the table with
decelerating ratchet ticks. The server uniformly picks a living (preferring connected) seat.
After `SPIN_MS`, `spinResult {seatIndex}` lands and TURN begins for that seat.

**TURN.** `currentTurnSeat` is set (this single delta flips the HUD highlight, enables the
actor's buttons, and re-targets voice priority everywhere). The server seeds the actor's
`aimTargetSeat` with the first cycle entry if their previous aim is stale (dead target / unset).
A `TURN_TIMEOUT_MS` timer arms an auto-pass. Only intents from `currentTurnSeat` are accepted;
everyone else can still aim (heads visibly turn) and chat.

**RESOLVE.** On `shoot`: validate sender is the actor, target seat exists and is alive; classify
self vs other; call the pure rules engine against `chamber[shotsFired]`; increment
`shotsFired`/`chamberPointer`; award cash; on `"live"` decrement target lives, flipping
`isAlive=false` at zero. Broadcast `shotResolved` (+ `playerEliminated` when lethal). Clients
animate (muzzle flash + bang, or dry click) during `RESOLVE_MS`. On `pass`: broadcast
`turnPassed`, wait the shorter `PASS_RESOLVE_MS`, consume nothing. Then `afterResolve` picks
exactly one continuation, in priority order: **living ≤ 1 → MATCH_END**; **chamber exhausted →
ROUND_END**; **else → TURN for the next living seat clockwise**.

**ROUND_END.** `roundEnded` broadcast ("CHAMBER EMPTY — RELOADING" banner), then back to
ROUND_INTRO with a brand-new secret chamber. Lives and cash persist across rounds within a match.

**MATCH_END.** `winnerSeat` is set (the sole survivor, or −1 in degenerate cases like everyone
leaving), `matchEnded` broadcast → victory banner + fanfare. After `MATCH_END_MS` the room
performs the **rematch reset**: status→waiting, lives restored, aim cleared, chamber wiped,
**room unlocked** → it reappears in the server browser, currency intact for the session.

---

## 7. The client — every component in depth

The client is three layers that communicate exclusively through the zustand store:
**React UI** (menus, HUD, chat — DOM), **3D scene** (r3f/Three.js — canvas), and **services**
(NetClient, MeshVoiceService, sfx — singletons). Nothing in the scene talks to the network
directly; nothing in the network layer touches Three.js.

### 7.1 `state/store.ts` — the single client store

One zustand store holds:

- `screen`: `"menu" | "browser" | "game"` — which top-level view renders.
- `game: GameView | null` — the **mirror** of synced server state, rebuilt as a plain object on
  every Colyseus state change (the whole state is tiny — ≤6 players × ~10 scalars — so full
  conversion per delta costs nothing and keeps React rendering on plain data).
- `localAim` — the local player's *optimistic* aim seat for instant camera response (§8.3).
- `fx: FxEvent | null` — the most recent discrete server event (`{seq, type, payload, at}`).
  The monotonically increasing `seq` lets consumers (HUD banners, the Gun's muzzle flash)
  detect "new event" without an event-emitter: they compare against the last `seq` they handled.
- `chat`, `chatOpen`, `speaking` (seat → VAD boolean from the voice service), `micMuted`
  (default **muted** — no surprise hot mics), `voiceReady`, `error` (transient toast), and
  `displayName` (persisted to `localStorage`).

Selectors `selfPlayer`, `playerBySeat`, `livingSeatsOf` keep lookup logic in one place.

### 7.2 `net/NetClient.ts` — the wire

- **Endpoint resolution:** `VITE_SERVER_URL` env override → else if running under the Vite dev
  port (5173/5174) assume `ws(s)://<hostname>:2567` → else **same origin** (`wss://` on HTTPS).
  The same-origin default is what makes the app work unmodified behind any tunnel/proxy/CDN —
  the page and the socket share one hostname.
- **Matchmaking:** `host()` → `client.create("game", {name, displayName})`;
  `join(roomId)` → `client.joinById(roomId, {displayName})`;
  `listRooms()` → `client.getAvailableRooms("game")` mapped to `LobbyEntry` (room metadata
  carries the display name; Colyseus only returns unlocked rooms, which is precisely the
  "waiting only" listing rule — no filtering code needed).
- **State binding (`bind`)**: `room.onStateChange` → convert to `GameView` → `store.setGame`.
  The same handler reconciles `localAim` (adopt server aim when local is unset; snap away from
  dead targets) and feeds the voice mesh the current connected-roster so peer connections
  form/teardown as people come and go.
- **Event fan-out:** every `EVT.*` gets a small handler: push an fx (animations), append chat,
  forward `voiceSignal` to the voice service, update voice priority on `turnChanged`, fire SFX
  (`bang`/`click`/`reload`/`spin`/`yourTurn`/`eliminated`/`victory`), surface `error` as a
  4-second toast.
- **Intents** are one-liners (`aim`, `shoot`, `pass`, `chat`, `startGame`, `setMicActive`),
  with `aim` additionally running the shared `nextAimTarget` for the optimistic local update,
  and `shoot` translating `localAim === mySeat` into the `"self"` wire form.
- **Voice bootstrap:** after joining a room (always a user gesture → autoplay-safe), the client
  requests the mic and joins the mesh; failure (no permission / no HTTPS) degrades gracefully —
  the game is fully playable without voice.

### 7.3 UI components

- **`App`** — screen switch + the always-mounted portrait-orientation overlay.
- **`MainMenu`** — name + room-name fields, Host/Join buttons. Buttons also `ensureAudio()`:
  creating the `AudioContext` inside a click handler satisfies mobile autoplay policies for all
  later SFX and voice playback.
- **`ServerBrowser`** — polls `listRooms()` every 2 s while mounted; shows name + occupancy;
  Join per row; handles the empty state.
- **`HUD`** — top status bar (round, `LIVE x / BLANK y`, `FIRED n/6` — the public chamber facts);
  per-player chips (name, host ★, hearts, `$cash`, speaking 🎙, turn highlight, away/dead
  styling); transient center banners driven by `fx` (loaded counts, who goes first, shot
  results, eliminations, reload, winner); the host's Start button during WAITING.
- **`Controls`** — the touch bar: `◀ Aim` / `Aim ▶` (always available in game — spectating
  players can still look around), current target label ("→ Dave" / "→ YOURSELF"), `SHOOT`
  (label flips to `SHOOT SELF` when self-aimed), `PASS`, mic toggle, chat toggle. Desktop
  fallback: ←/→ aim, Space shoot, P pass, T chat, V/M mic. Action buttons enable only when
  `status==="turn" && currentTurnSeat === mySeat` — purely cosmetic gating; the server enforces
  the real rule.
- **`Chat`** — collapsible overlay (≤45 vw on phones), auto-scrolling log, Enter-to-send,
  name resolution via seat lookup.

### 7.4 Mobile/perf budget

Landscape-first CSS with `env(safe-area-inset-*)` for notches; a full-screen "rotate your
device" overlay on portrait phones; `dpr` capped at 2 on the canvas; `powerPreference:
"low-power"`; one spotlight + one ambient light; no post-processing; every geometry/material
created once and memoized. The whole scene is ≤6 heads + table + gun — comfortably 60 fps on
mid-tier phones.

---

## 8. The 3D scene and the no-free-look camera

### 8.1 The art seam — `AssetProvider`

```ts
interface AssetProvider {
  room(): Object3D; table(): Object3D; gun(): Object3D;
  head(seat): Object3D; hands(seat): Object3D;
}
```

`PrimitiveAssetProvider` generates everything in code: an inverted dark box for the room, a
round wooden table, a low-poly revolver (barrel/cylinder/frame/grip, with the cylinder mesh
*named* so animations can find and spin it), colored spheres with black eye-dots for heads
(eyes on +Z make facing direction legible), box hands, and canvas-texture name-tag sprites (no
font assets). Scene components consume only the interface, so a future `GltfAssetProvider`
loading real `.glb` models is a drop-in swap — **no scene component changes**.

### 8.2 Seating math — `scene/seats.ts`

The N *occupied* seats spread evenly on a circle of radius 2.6 m at eye height 1.35 m:
`angle(i) = 2π · orderIndex / N`, ordered by seat index. Every client — and the local camera —
derives positions from the same synced roster, so all views agree. `aimPoint(from, target,
occupied)` returns where a given player should look/point: the target's head; or for self-aim,
a point pulled inward and down toward their own chin (which reads clearly as "the gun is at my
head" in first person); or the table center when idle.

### 8.3 The camera — first person, no free look

`CameraRig` runs per-frame: position eases to the local player's seat; orientation **slerps**
(exponential damping, ~7 s⁻¹) toward the look target derived from `localAim` (falling back to
the server's `aimTargetSeat`, or the table during WAITING). There is no pointer/gyro input at
all. Aim is a *discrete seat index*: tapping ◀/▶ runs the shared cycle function locally
(instant tween starts that frame) and sends the `aim` intent (authoritative state catches up a
round-trip later, by which time the camera is already moving — latency is fully hidden).

This is the "no free look is a gift" principle realized: look direction costs one `int8` per
player, changes only on taps, can't be spoofed (server computes it), and doubles as everyone
else's avatar animation input.

### 8.4 Avatars and the gun

`PlayerAvatar` (remote players only — you never render yourself in first person): floating head
+ hands at the seat position, name sprite above; per-frame the group slerps to face that
player's **synced** `aimTargetSeat` — so when the gun-holder swings toward you, you literally
watch their head and gun rotate onto you. Speaking (VAD from the voice service) pulses scale
and a green emissive tint. Death animates the head sinking to the floor with reduced opacity;
disconnected players go translucent.

`Gun` is one shared object whose behavior keys off synced state: on the table during
WAITING/ROUND_INTRO; during SPIN it spins on the table with decelerating angular velocity
(synchronized "enough" — the authoritative answer arrives via `spinResult`); during
TURN/RESOLVE it floats near the holder's hands, slerping to point at the holder's aim target.
A `shotResolved {result:"live"}` fx triggers a 120 ms point-light muzzle flash; the named
cylinder mesh whirls during spins.

---

## 9. Voice chat — WebRTC mesh and priority ducking

### 9.1 Mesh topology and signaling

`MeshVoiceService` maintains one `RTCPeerConnection` per other connected player (≤5). There is
no SFU and no media server — for ≤6 peers a mesh is the cheapest reliable option.

- **Roster-driven connections:** `NetClient` calls `syncPeers(otherSeats)` on every state
  change. New seat → create a connection; vanished seat → tear it down. Membership truth comes
  from the *game state*, so voice topology can never disagree with the room.
- **Deterministic initiator rule:** for any pair, the **lower seat index** makes the offer.
  Both sides independently know the roster, so no coordination messages are needed; a
  simplified polite-peer check (the higher seat yields on offer collision) absorbs glare.
- **Signaling path:** SDP offers/answers and trickled ICE candidates travel as
  `voiceSignal {toSeat, …}` over the Colyseus socket; the server relays to exactly one client
  (§5.6). ICE candidates that arrive before the remote description are queued and flushed after.
- **NAT traversal:** Google's public STUN by default; TURN credentials are injected at build
  time (`VITE_TURN_URL/USER/PASS`) pointing at the coturn container for production mobile
  reliability.

### 9.2 Audio pipeline and the ducking rule

Each remote stream feeds a muted `<audio>` element (a required Chrome quirk — WebAudio receives
silence from a remote `MediaStream` unless it's also attached to a media element) and a WebAudio
graph: `MediaStreamSource → AnalyserNode (VAD) → GainNode → destination`.

A 100 ms tick implements **gun-holder priority** exactly as specified:

1. `setPriority(seat)` is called whenever `turnChanged` fires — priority *is*
   `currentTurnSeat`, a pure function of already-synced state.
2. Per peer, RMS energy over the analyser → `speaking` flag (also pushed to the store for the
   🎙 indicators and avatar pulses).
3. If the **priority seat is currently speaking**, every *other* remote gain ramps to
   `VOICE_DUCK_GAIN` (0.25 ≈ −12 dB); the holder's own gain is pinned at 1 and is **never
   ducked**. When the holder goes quiet, gains ramp back. 80 ms linear ramps avoid zipper noise.

Because every client computes the same rule from the same synced inputs, all players hear
consistent prioritization with zero server-side mixing.

Mute is local track disabling (`track.enabled=false`) plus a `micActive` intent so everyone's
UI shows mic state. The default is muted.

### 9.3 The swap seam

The service surface is `join / leave / setPriority / setMuted / syncPeers / onSignal`. An
SFU-backed implementation (LiveKit/mediasoup) replaces the module behind the same surface when
mesh stops scaling — game code, store, and UI are untouched.

---

## 10. Anatomy of a single shot, end to end

Player at seat 2 (their turn) aims at seat 4 and taps SHOOT:

1. **Client:** `Controls` is enabled because synced `currentTurnSeat===2`. `net.shoot()` reads
   `localAim=4` → sends `shoot {target: 4}`. Nothing else happens locally — no prediction of
   outcomes, because the client *cannot know* the outcome.
2. **Server (validation):** sender's seat === `currentTurnSeat`? status === `"turn"`? seat 4
   occupied and alive? Any failure → silent drop or `error` event; no state change.
3. **Server (resolution):** `resolveAction({kind:"shootOther", chamber, shotsFired})` reads the
   secret `chamber[shotsFired]` — say `true` (live). Status→`resolve`, `shotsFired` 3→4, shooter
   `currency += 100`, target `livesRemaining` 2→1.
4. **Server (broadcast):** `shotResolved {shooterSeat:2, targetSeat:4, result:"live",
   targetLives:1}` to all, plus the automatic schema deltas (status, shotsFired, currency,
   lives). The wire carries the consumed round's result and *nothing* about positions 4 or 5.
5. **All clients:** fx → muzzle flash on the gun, bang SFX, HUD banner "Bob → Dave: 💥 LIVE";
   the player chips re-render from the deltas (Dave drops to one heart, Bob's cash ticks up).
6. **Server (continuation):** after `RESOLVE_MS`, `afterResolve(2)`: two players still alive,
   chamber not exhausted → `beginTurn(nextLivingSeat(2,…))` → `turnChanged` → the gun floats to
   the next holder, voice priority moves with it, and the cycle repeats.

---

## 11. Security model and anti-cheat

The threat model is a fully hostile client: modified bundle, scripted WebSocket traffic,
memory inspection. Defenses, in order of importance:

1. **Secrets never leave the server.** The chamber array exists in exactly one process. A
   client that dumps its own memory, the schema, or the wire learns only counts and past
   outcomes. There is nothing to "peek". This is not anti-cheat-by-obfuscation; the information
   is *absent*.
2. **Intents, not actions.** Clients request; the server validates: actor identity (turn
   check), phase legality, target existence/aliveness, payload shape (`Number.isInteger` on
   seats, enum check on aim direction). Out-of-turn or malformed messages are dropped.
3. **Server-driven timing.** Phase changes happen on server timers. A client cannot rush,
   stall (turn timeout auto-passes), or replay transitions.
4. **Chat hygiene.** Rate-limited (5/5 s), length-capped, control-characters stripped
   server-side.
5. **Defense in depth.** The private `chamberPointer` mirrors public `shotsFired`; the schema
   secrecy test (§13) fails CI if anyone ever adds a banned field to the synced state; the
   smoke test asserts no message or state JSON ever contains chamber data.

Known MVP gaps (accepted consciously): no accounts/auth (display names are claims), no TLS
termination in-process (the deployment layer — tunnel/ALB/CDN — provides HTTPS/WSS), voice is
P2P so peers see each other's IPs unless TURN relays (standard mesh trade-off; the SFU swap
removes it).

---

## 12. Edge cases: disconnects, host migration, rematch

- **Disconnect during a game (`onLeave`, unconsented):** the player is marked
  `connected=false` (UI shows "(away)", avatar goes translucent) and their seat is reserved via
  Colyseus `allowReconnection` for `RECONNECT_GRACE_SEC` (60 s). If it was their turn, a 5 s
  timer auto-passes for them; future turns skip disconnected players (turn logic prefers
  connected seats). On reconnect they resume their seat with lives/cash intact. If the grace
  expires, removal becomes permanent.
- **Permanent removal mid-game:** the seat empties. If the leaver was host, **hostship migrates
  to the lowest occupied seat**. If only one living player remains, the match ends immediately
  (they win). If it was the leaver's turn, the turn passes.
- **Leaving via the Leave button (consented):** immediate permanent removal, same downstream
  rules, no grace.
- **Empty room:** Colyseus auto-disposes it; it vanishes from the browser.
- **Rematch:** MATCH_END auto-resets to WAITING after 6 s — lives back to 3, chamber wiped,
  room unlocked and re-listed so new players can fill empty seats; currency persists for the
  session (it's per-`PlayerState`, which survives within the room).
- **Everyone AFK:** turn timer (30 s) auto-passes forever; pass consumes nothing
  (**[OPEN-3]** default), so a fully idle table cycles harmlessly rather than corrupting state.

---

## 13. Testing and verification strategy

Three layers, all runnable from the repo root:

1. **Unit tests (`npm test`, vitest, 24 tests):**
   - `chamber.test.ts` — size invariants, live-count within `LIVE_RANGE`, classic `[1,1]` mode,
     shuffle sanity (the live round isn't always first), seeded-RNG determinism.
   - `rules.test.ts` — the full action table: blank/live × self/other, cash asymmetry
     (self > other), pass consumes nothing, exhausted-chamber throw.
   - `turns.test.ts` — clockwise advancement with wrap, dead skipping, disconnected skipping +
     fallback, the `-1` terminal case.
   - `aiming.test.ts` — cycle ordering (others clockwise from self, self last), wrap both
     directions, dead-player skipping, degenerate solo case.
   - `secrecy.test.ts` — **the contract test**: introspects the Colyseus schema definitions and
     fails if `chamber`/`chamberPointer`/any banned field is ever synced, while requiring the
     public counts to be present. Breaking the one inviolable rule breaks the build.
2. **End-to-end smoke test (`npm run smoke`):** spawns the *real* server at
   `RR_TIME_SCALE=0.05`, connects two real `colyseus.js` clients, exercises hosting → lobby
   listing → joinById → start → multi-round random play (shoot self/other/pass) → eliminations →
   match end → rematch reset, while asserting **on every message and every state delta** that no
   chamber data crossed the wire. A typical run resolves ~24 shots across 4+ chambers in ~40 s.
3. **Manual/tunnel verification:** `/health` endpoint; a scripted Colyseus client run against
   the public HTTPS tunnel proving matchmaking + WSS work through proxies.

---

## 14. Build, run, and deployment

### Local development (two processes, hot reload)

```bash
npm install
npm run dev:server   # tsx watch → Colyseus on :2567
npm run dev:client   # Vite on :5173 (auto-targets ws://<host>:2567)
```

### Single-process "production" (what the phone link runs)

```bash
npm run build        # vite build → client/dist
npm start            # one Node process: SPA + game + lobby + signaling on :2567
```

Because the client defaults to a same-origin WebSocket, this single port works unmodified
behind any HTTPS tunnel (ngrok/cloudflared), reverse proxy, or load balancer — HTTPS/WSS
termination happens at that layer.

### Docker (Tier 1)

`infra/docker-compose.yml`: the game container (multi-stage build: install workspaces → build
client → run server via tsx, serving both) + a coturn container (host networking for the relay
port range; credentials in `infra/coturn/turnserver.conf` must match the client's
`VITE_TURN_*` build args before public use).

### Tier 2 — AWS mapping (when scale demands; no code changes)

| Component | Service | Note |
|---|---|---|
| SPA | S3 + CloudFront | set `VITE_SERVER_URL` to the WSS endpoint |
| Game server | ECS Fargate behind ALB | WebSockets + sticky sessions (rooms are in-process state) |
| Presence/lobby across instances | ElastiCache Redis | Colyseus presence driver; only needed at >1 instance |
| TURN | coturn on EC2 / managed TURN | required for mobile voice reliability |
| Voice at scale | LiveKit/mediasoup SFU | swaps in behind the VoiceService seam |

---

## 15. Implementation notes, gotchas, and decisions made during the build

Real friction encountered while building, recorded so nobody re-hits it:

1. **`colyseus` is effectively CJS-only in Node ESM.** The package ships `main` (CJS) and
   `module` (ESM) fields but **no `exports` map**, so Node's ESM resolver loads the CJS build,
   where named exports aren't statically detectable → `SyntaxError: ... does not provide an
   export named 'Room'` under `"type": "module"`. Fix: the server and shared packages run as
   CJS (no `type: module`); `tsx` transpiles ES-syntax TypeScript to CJS transparently. The
   client is unaffected (Vite bundles `colyseus.js` itself).
2. **Schema via `defineTypes`, not decorators** — one less compiler flag to coordinate across
   tsx, Vite, and tsc; combined with `declare` fields + constructor assignment it sidesteps the
   `useDefineForClassFields` accessor-shadowing trap entirely (class-field *initializers* would
   `Object.defineProperty` over the prototype accessors `defineTypes` installs; constructor
   *assignments* go through the setters as intended).
3. **Literal control bytes in source are a hazard.** A control-character regex
   (`/[\x00-\x1f]/`) got written into a file as *actual bytes* during generation, breaking
   exact-match editing and risking tool breakage. The sanitizer now filters by `codePointAt`
   comparison — no escape sequences in source at all. Lesson: when generated code needs control
   characters, build them programmatically.
4. **Chrome remote-audio quirk:** a remote WebRTC `MediaStream` produces silence in WebAudio
   unless also attached to an `<audio>` element — hence the muted hidden element per peer.
5. **Mobile autoplay:** the shared `AudioContext` is created inside the Host/Join click
   handlers (`ensureAudio()`), so SFX and voice playback are unlocked by a user gesture before
   they're ever needed.
6. **`RR_TIME_SCALE`** turned out to be the single highest-leverage testability feature: the
   smoke test plays real multi-round matches through the production code path in seconds, with
   no test-only branching inside game logic.
7. **Colyseus lock/unlock *is* the lobby filter.** Locked rooms (started games) are excluded
   from `getAvailableRooms` automatically; locking on start and unlocking on rematch-reset
   implements "only joinable rooms are listed" with zero filtering code.
8. **`turnPassed` was added to the event protocol** (beyond the original doc's table) so
   clients can show "X passes" — additive, backwards-compatible, and consistent with the
   "discrete events drive animations" rule.

### Open design defaults shipped (flip points)

| Question | Shipped default | Where to flip |
|---|---|---|
| [OPEN-1] live rounds per chamber | random 1–4 | `gameConfig.LIVE_RANGE` |
| [OPEN-2] bonus turn on blank self-shot | **no** — turn always passes | `GameRoom.afterResolve` (route back to same seat on `blank`+self) |
| [OPEN-3] pass semantics | consumes nothing, earns nothing; 30 s timer prevents stalls | `rules.resolveAction` + `gameConfig` |
| [OPEN-4] match end / rematch | last alive wins; auto-reset to waiting; currency kept | `GameRoom.endMatch/resetToWaiting` |
| [OPEN-5] disconnects | skip turns, 60 s seat reservation, host → lowest seat | `GameRoom.onLeave/removePlayerPermanently` |
| [OPEN-6] voice transport | WebRTC mesh | swap `MeshVoiceService` behind the same surface |

---

## 16. Extension points — where to plug in what comes next

- **Real art:** implement `GltfAssetProvider` (same five methods, loading `.glb` via a
  manifest); swap the `assets` export. Zero scene-component changes.
- **Currency sink (shop/cosmetics):** currency already accrues per `PlayerState`; add a
  `Store` persistence interface server-side (Redis/Dynamo behind it) and spend intents through
  the same validated-message pattern.
- **Accounts/auth:** Colyseus `onAuth` hook in `GameRoom` + a token issued by any identity
  provider; `displayName` then comes from the verified profile.
- **Game-feel variants:** every candidate rule change (bonus turns, pass costs, item systems à
  la Buckshot Roulette) lands in `rules.ts`/`gameConfig.ts` with unit tests — the state machine
  rarely needs to change shape.
- **Scale-out:** add the Redis presence/driver to `index.ts`, run N instances behind a sticky
  ALB; rooms stay in-process (that's why stickiness, not session storage, is the requirement).
- **Spectators:** join post-lock as a non-seated client — the schema already cleanly separates
  seated `players` from connections; spectators would simply receive state and send only chat.

---

*The one inviolable rule, restated one last time: the chamber sequence never leaves the server.
`server/test/secrecy.test.ts` and `server/scripts/smoke.ts` both enforce it mechanically.*
