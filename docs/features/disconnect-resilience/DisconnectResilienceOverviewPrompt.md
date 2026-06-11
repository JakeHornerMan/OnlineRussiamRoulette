# Disconnect Resilience — Feature Overview (As Built)

> Disconnects, reconnection grace, host migration, auto-pass, and rematch reset.
> Companion to `applicationOverviewPrompt.md` §12.

---

## 1. What the feature is

The rules that keep a match coherent when players drop, rage-quit, or background the tab on
a phone: seats are held for returning players, turns never deadlock on an absent player,
hostship always exists, and the match degrades gracefully down to "last player standing
wins by default".

## 2. The one design decision that matters

**Absence is a first-class synced state, not an exception path.** A dropped player stays in
the roster with `connected=false` (UI: "(away)", avatar translucent) rather than being
ripped out; every consumer — turn order, spin pool, voice mesh, seat layout — already reads
the roster, so they all handle absence by construction. Removal is a *second*, deliberate
step that only happens on consent or grace expiry.

## 3. The rules, in order of application

All in `server/src/rooms/GameRoom.ts` (`onLeave`, `removePlayerPermanently`,
`scheduleDisconnectAutoPass`) and `server/src/game/turns.ts`:

- **Unconsented drop in-game:** mark `connected=false`, hold the seat via Colyseus
  `allowReconnection` for `RECONNECT_GRACE_SEC` (60 s). On return: `connected=true`,
  lives/cash/seat intact, play continues.
- **It was their turn:** a `DISCONNECT_AUTOPASS_MS` (5 s) timer passes for them — the
  table waits a beat, not 30 s.
- **Future turns:** `nextLivingSeat` prefers **connected** living seats, falling back to
  disconnected-but-alive ones only when nobody connected remains — so a fully-AFK table
  still cycles via the 30 s turn-timeout auto-pass instead of deadlocking, while a
  partially-AFK table skips the absent.
- **Grace expiry or Leave button (consented):** permanent removal. Then, in order:
  - **Host migration:** if the leaver was host, the lowest occupied seat takes over.
  - **Match collapse:** if ≤1 living player remains, the match ends immediately (sole
    survivor wins).
  - **Turn handoff:** if it was the leaver's turn, the turn passes.
- **Empty room:** Colyseus auto-dispose (bots also self-disband to allow this — see
  `docs/features/enemy-bots/`).
- **Rematch reset** (`resetToWaiting`): lives restored, aim cleared, chamber wiped, room
  unlocked and re-listed; **currency persists** (it lives on `PlayerState`, which survives
  within the room for the session).

## 4. Client-side counterparts

`NetClient.bind` reconciles on every state change: local aim snaps away from dead/absent
targets; the voice mesh `syncPeers` tears down connections to departed seats and rebuilds
on return. `room.onLeave` resets the store to the menu. Avatar/HUD away-styling is pure
rendering of `connected`.

## 5. Edge cases encoded

- Disconnect during the reveal/spin phases: nothing special — phase timers are server-side
  and the spin pool prefers connected living seats.
- Host drops *unconsented*: hostship migrates only on permanent removal; during grace the
  host slot is simply absent (no one can start a new match mid-match anyway).
- Everyone drops mid-game: seats held 60 s; if nobody returns, removals cascade → last
  removal triggers match end or room disposal.

## 6. Testing

`turns.test.ts` covers connected-preference and fallback. The smoke test covers clean
leaves and room disposal. The grace/reconnection path is manually verified (kill a tab,
rejoin within 60 s) — `allowReconnection` is Colyseus-owned machinery.

## 7. Extension points

- **Tuning:** all timing knobs (`RECONNECT_GRACE_SEC`, `DISCONNECT_AUTOPASS_MS`,
  `TURN_TIMEOUT_MS`) live in `gameConfig.ts`.
- **Vote-kick / AFK ejection:** a new validated intent + `removePlayerPermanently` — the
  downstream rules (host migration, collapse, handoff) already handle the consequences.
- **Cross-restart persistence** (currency surviving the room) needs a server-side store
  keyed by an account identity — see the accounts extension point in the lobby doc.
