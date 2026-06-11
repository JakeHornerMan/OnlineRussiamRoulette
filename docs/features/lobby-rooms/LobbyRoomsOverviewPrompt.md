# Lobby & Rooms — Feature Overview (As Built)

> Hosting, joining, the public server browser, and room listing rules.
> Companion to `applicationOverviewPrompt.md` §5.1, §6 (WAITING), §7.3.

---

## 1. What the feature is

The pre-game flow: from the main menu a player hosts a named public room or opens a live
server browser listing joinable rooms (name + occupancy). Rooms are joinable only while
**waiting** (not started, not full); started rooms drop off the list and reappear after the
match's rematch reset. The first joiner is host and owns the Start button (enabled at 2+
players).

## 2. The one design decision that matters

**Colyseus room lock/unlock IS the listing filter.** `GameRoom` locks itself on game start
and unlocks on rematch reset; `getAvailableRooms("game")` only returns unlocked, non-full
rooms. "Only joinable rooms are listed" therefore requires zero filtering code, and there is
no window where matchmaking can route a player into a started game (with a belt-and-braces
rejection in `onJoin` for any race).

## 3. Components and data flow

```
MainMenu ──host {name, displayName}──▶ client.create("game") ──▶ GameRoom.onCreate/onJoin
ServerBrowser ──poll every 2 s──▶ client.getAvailableRooms("game") ◀── room metadata {name}
              ──join──▶ client.joinById(roomId)
```

- **`client/src/ui/MainMenu.tsx`** — name + room-name fields; Host / Join buttons (which
  also create the shared `AudioContext` inside the click gesture for mobile autoplay); the
  dev bot-room control (see `docs/features/enemy-bots/`).
- **`client/src/ui/ServerBrowser.tsx`** — polls `listRooms()` every 2 s while mounted; maps
  results to `LobbyEntry` (room *metadata* carries the display name, set sanitized in
  `onCreate`).
- **`client/src/net/NetClient.ts`** — `host()` / `join()` / `listRooms()`; on success binds
  the room (state mirroring + event fan-out) and flips the store to the game screen.
- **`server/src/rooms/GameRoom.ts`** — `onCreate` (metadata, handlers), `onJoin` (rejects
  non-waiting, assigns **lowest free seat**, first joiner becomes `hostId`), `lock()` in
  `handleStartGame`, `unlock()` in `resetToWaiting`.
- **`server/src/index.ts`** — registers `"game"` with `enableRealtimeListing()`, plus the
  built-in Colyseus `"lobby"` room (available for push-based listing; the shipped client
  polls instead — simpler, and 2 s staleness is fine for a party game).

## 4. Lifecycle and edge cases

- **Seats:** lowest free seat index on join; seat order defines clockwise turn order and
  the 3D circle arrangement.
- **Host:** first joiner. If the host leaves, hostship migrates to the lowest occupied seat
  (see `docs/features/disconnect-resilience/`).
- **Start:** host-only, ≥ `MIN_PLAYERS` (2); resets lives, locks, broadcasts `gameStarted`.
- **Rematch:** `match_end` auto-resets to waiting after `MATCH_END_MS`; the room unlocks and
  re-lists so new players can fill empty seats; currency persists for the session.
- **Empty room:** Colyseus auto-dispose removes it from existence (and thus the list).
- **Endpoint resolution** (what makes all this work behind tunnels): `VITE_SERVER_URL`
  override → Vite dev port heuristic (:5173 → `ws://host:2567`) → same-origin.

## 5. Testing

The smoke test exercises the full path over the wire: host → `getAvailableRooms` sees
exactly one room with the right metadata → `joinById` → start (room delists by locking) →
rematch reset returns it to waiting. No dedicated unit tests — the logic is thin glue over
Colyseus built-ins.

## 6. Extension points

- **Push-based listing:** the `"lobby"` room is already registered; swap ServerBrowser's
  polling for a lobby subscription if 2 s staleness ever matters.
- **Private rooms / passwords:** a `private` flag in create options → skip
  `enableRealtimeListing`, share the roomId out-of-band; `joinById` already works.
- **Spectators:** join post-lock as non-seated clients — the schema already separates
  seated `players` from connections.
- **Accounts:** Colyseus `onAuth` on `GameRoom`; `displayName` then comes from a verified
  profile instead of a claim.
