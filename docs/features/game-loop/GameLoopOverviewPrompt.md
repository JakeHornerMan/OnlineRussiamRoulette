# Game Loop — Feature Overview (As Built)

> The authoritative match lifecycle: secret chamber, turns, shots, rounds, match end.
> Companion to `applicationOverviewPrompt.md` §5–6 and §11.

---

## 1. What the feature is

The server-side heart of the game: a state machine that takes a waiting room of 2–6 seated
players through `round_intro → spin → turn → resolve → (round_end | match_end)` until one
player survives, then resets for a rematch. Players have 3 lives; on their turn they shoot
another player, shoot themselves (more cash), or pass. The revolver holds 6 positions loaded
with a hidden mix of live/blank rounds.

## 2. The one design decision that matters

**The chamber sequence is information that does not exist outside the server.** Clients are
told the counts ("3 LIVE / 3 BLANK") and each consumed round's outcome — never the order.
The secret lives in two private class fields on `GameRoom` (`chamber: boolean[]` and
`chamberPointer`, a defense-in-depth mirror of public `shotsFired`). Colyseus serializes only
the schema tree, so private fields are physically incapable of syncing. Everything else —
intents-not-actions, server timers, the pure rules engine — exists to keep state changes
validated and server-initiated.

## 3. Components and data flow

```
client intents (startGame/shoot/pass) ──▶ GameRoom (rooms/GameRoom.ts)
                                            │ validates actor/phase/target
                                            ├─ game/chamber.ts  generateChamber() → secret boolean[]
                                            ├─ game/rules.ts    resolveAction() → {result, cash}
                                            ├─ game/turns.ts    nextLivingSeat() → next actor
                                            ▼
                              schema deltas + EVT broadcasts ──▶ all clients (animate/render)
```

- **`server/src/rooms/GameRoom.ts`** — owns all transitions, timers, validation, and the
  secret. ~450 lines; the only stateful component.
- **`server/src/game/chamber.ts`** — Fisher–Yates over a uniform live-count in
  `gameConfig.LIVE_RANGE` (default 1–4). RNG injectable for deterministic tests.
- **`server/src/game/rules.ts`** — pure action table: shoot (self/other) consumes
  `chamber[shotsFired]` and awards cash (`CASH_SHOOT_SELF` 250 > `CASH_SHOOT_OTHER` 100);
  pass consumes nothing. No damage/turn/network logic — that separation is what makes it
  unit-testable and makes rule flips one-line changes.
- **`server/src/game/turns.ts`** — next living seat clockwise (ascending seat index, wrap),
  preferring connected players; `-1` means "match over".
- **`shared/src/gameConfig.ts`** — every tunable (lives, cash, phase durations, timeouts).

## 4. Lifecycle

Each phase is entered by the server and exited on a server timer or validated intent:

- **round_intro** — fresh secret chamber generated; only counts published; `chamberLoaded`
  broadcast (clients play the reveal banner + reload SFX during `REVEAL_MS`).
- **spin** — server uniformly picks a living (preferring connected) first actor;
  `spinResult` after `SPIN_MS`.
- **turn** — `currentTurnSeat` set (drives HUD highlight, button enablement, and voice
  priority from one synced value); actor's stale aim re-seeded via the shared cycle;
  `TURN_TIMEOUT_MS` (30 s) arms an auto-pass.
- **resolve** — shot validated → rules engine reads `chamber[shotsFired]` → lives/cash
  applied → `shotResolved` (+ `playerEliminated`) broadcast; clients animate during
  `RESOLVE_MS` (`PASS_RESOLVE_MS` for passes). Then exactly one continuation, in priority
  order: living ≤ 1 → **match_end**; chamber exhausted → **round_end** (new chamber, lives
  persist); else next living seat's **turn**.
- **match_end** — `winnerSeat` set, victory broadcast, then automatic rematch reset to
  waiting (lives restored, chamber wiped, currency kept, room unlocked).

All timer durations pass through `ms(base) = base × RR_TIME_SCALE` — the single
highest-leverage testability hook (the smoke test plays whole matches at 20× speed through
the production code path).

## 5. Security posture

Hostile-client threat model. Defenses in order: the secret is *absent* from everything a
client can observe; intents are validated (actor identity, phase legality, target
aliveness, payload shape) and silently dropped otherwise; all timing is server-driven so
clients cannot rush, stall, or replay transitions.

## 6. Testing

`chamber.test.ts`, `rules.test.ts`, `turns.test.ts` cover the pure logic;
`secrecy.test.ts` introspects schema definitions and fails the build if a banned field is
ever synced; `npm run smoke` plays a real multi-round match over the wire asserting no
message or state delta ever contains chamber data.

## 7. Extension points

- Rule variants (bonus turn on blank self-shot, pass costs, items) land in `rules.ts` +
  `gameConfig.ts`; the state machine rarely changes shape. Flip points are tagged
  `[OPEN-1..6]` in `applicationOverviewPrompt.md` §15.
- Currency accrues per `PlayerState` but spends on nothing — a shop is a new validated
  intent plus server-side persistence, not a state-machine change.
