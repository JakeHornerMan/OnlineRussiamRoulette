# Enemy Bots — Feature Overview (As Built)

> High-level architecture document for the bot-players dev feature. Companion to the
> repo-wide `applicationOverviewPrompt.md`; read that first for the system topology this
> feature plugs into.

---

## 1. What the feature is

A dev tool that fills a room with computer-controlled players so a single developer can
exercise the full game loop — turns, shots, eliminations, round reloads, match end, rematch —
without rounding up humans. From the main menu you pick a total player count (you + bots,
2–6), tap **🤖 Host test room**, and the server seats the bots. You remain the host and start
the game with the normal Start button; you can play along or idle (your turns auto-pass via
the existing turn timeout).

Bot "strategy" is intentionally trivial for now: on their turn they shoot themselves or a
random living player, 50/50. There is no targeting logic, memory, or probability reasoning.

## 2. The one design decision that matters

**Bots are real `colyseus.js` clients, not virtual players inside `GameRoom`.**

The server spawns genuine WebSocket clients (loopback, in the same Node process) that join
the room exactly like a human browser does — same matchmaking path, same intents, same
validation, same seat assignment, same disconnect semantics. Consequences:

- `GameRoom` contains **zero bot-related code**. No virtual-player branches, no "is this a
  bot" checks, no risk to the authoritative state machine or the chamber-secrecy model.
- Bots exercise the *production* wire path, so a bot match is also an integration test
  (this mirrors how `server/scripts/smoke.ts` already drives the game).
- Bots are subject to all server rules: turn validation, phase legality, timeouts. A buggy
  bot cannot corrupt a game — at worst its turn times out and auto-passes.
- The alternative (virtual players in the room) was rejected because it would entangle test
  scaffolding with the one component that holds the secret chamber.

## 3. Components and data flow

The feature touches four places; the room logic touches none.

```
MainMenu (client)                    server
  "players" input + button
        │ net.hostTest(name, n-1)
        ▼
  NetClient.hostTest ── create("game") ─────▶ GameRoom (unmodified)
        │                                          ▲ joinById × N (loopback ws)
        │ POST /dev/bots {roomId, count}           │
        └────────────────▶ index.ts endpoint ──▶ dev/bots.ts spawnBots()
                                                   └─ N × colyseus.js Client
```

- **`server/src/dev/bots.ts`** — `spawnBots(wsUrl, roomId, count)`: joins N clients named
  "Bot 1…N" and attaches a driver to each (see §4). Exports nothing else.
- **`server/src/index.ts`** — `POST /dev/bots` (JSON `{roomId, count}`): validates, caps
  `count` at `MAX_PLAYERS − 1`, calls `spawnBots` against `ws://127.0.0.1:<PORT>`. The whole
  endpoint is compiled out of the route table when `RR_DEV_TOOLS=0`.
- **`client/src/net/NetClient.ts`** — `hostTest(roomName, botCount)`: normal `host()`, then
  the POST. `httpEndpoint()` derives the HTTP base from the existing WebSocket endpoint
  resolution, so the dev tool works in dev, single-process prod, and behind tunnels alike.
- **`client/src/ui/MainMenu.tsx`** — the number field + button; reuses `hostRoom`'s
  error-toast pattern.

## 4. Bot driver behavior

Each bot reacts to the same synced state and discrete events a human client gets:

1. **Trigger:** on `turnChanged {seatIndex === mine}`, schedule one action after a
   human-ish delay (0.7–1.8 s, scaled by `RR_TIME_SCALE` so fast test servers get fast bots).
2. **Re-validate at fire time:** act only if synced state still says `status === "turn"` and
   `currentTurnSeat === mine` (guards against stale timers after auto-pass or disconnect).
3. **Pick a target:** 50% self, else uniform over living other seats (self if none remain).
4. **Aim visibly:** walk the shared `nextAimTarget` cycle from the bot's current synced
   `aimTargetSeat` to the target, sending one `aim {dir:"right"}` intent per step (~170 ms
   apart) — so on every client the bot's head and gun swing onto the target before the shot.
5. **Shoot:** send `shoot {target: "self" | seat}` after the taps land. The *server* decides
   what happens, like for any player.

Bots never pass deliberately, never chat, and never join the voice mesh (the mesh handles
their silence gracefully — peer connections to bots simply never complete media).

## 5. Lifecycle and cleanup

- **Spawn batch:** one `/dev/bots` call creates one batch; the batch tracks its session ids
  in a module-level set of all bot ids ever spawned (so two batches in one room can still
  recognize each other as non-human).
- **Rematch:** bots persist across `match_end → waiting` resets; the host can hit Start
  again and they replay. They survive within the room like any seated player.
- **Disband rule:** on every state change each bot counts humans (players whose session id
  is not a known bot id). The moment that count hits zero, the whole batch leaves
  (consented), which lets the room hit Colyseus' empty-room auto-dispose instead of
  bot-passing on turn timeouts forever. This is the only thing keeping abandoned test rooms
  from leaking.

## 6. Security posture

This is a dev tool exposed over HTTP on the game port (which may be publicly tunneled):

- `RR_DEV_TOOLS=0` removes the endpoint entirely — set it for any real deployment.
- While enabled, blast radius is bounded: `count` is capped at `MAX_PLAYERS − 1`, bots can
  only join *unlocked, waiting* rooms (locked/started/full rooms reject the join like any
  client), and bots hold no privileged access — they are ordinary validated clients.
- Bots connect via loopback only; the endpoint never dials external addresses.

## 7. Testing

- Unit tests are unaffected (bot driver is event-glue around the already-tested shared
  `nextAimTarget` and the server's validated intents).
- Verified end-to-end the same way as the smoke test: scratch server at `RR_TIME_SCALE=0.05`,
  one probe client hosting, `POST /dev/bots count=3`, full match to `matchEnded` (bots
  eliminated the idle probe), rematch reset observed, probe leaves → bots disband → room
  list empties.

## 8. Extension points

- **Smarter strategy:** all decision logic lives in `act()` inside `dev/bots.ts` — add
  probability-aware play (track `liveCount/blankCount/shotsFired` from synced state),
  grudges, or pass usage without touching anything else.
- **Personalities/difficulty:** parametrize delay ranges and target weights per bot at
  spawn time (extend the `/dev/bots` payload).
- **Promotion beyond dev tool:** if bots ever become a player-facing feature (fill empty
  seats), the join path stays the same; the work is product rules (when to add/remove them,
  naming, matchmaking), not architecture.
