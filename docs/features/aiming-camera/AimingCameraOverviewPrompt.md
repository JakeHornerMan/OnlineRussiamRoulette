# Aiming & Camera — Feature Overview (As Built)

> Discrete seat-based aiming, the no-free-look first-person camera, and how everyone
> watches everyone else aim. Companion to `applicationOverviewPrompt.md` §4.4 and §8.

---

## 1. What the feature is

There is no mouse/touch/gyro look. Aim is a **discrete seat index**: tapping ◀/▶ (or ←/→)
cycles your aim through the other living players clockwise from your seat, with **yourself
last** (= the gun at your own head). The first-person camera slerps between these targets;
every other player sees your head, hands, and (when you hold it) the gun swing onto whoever
you're aiming at. Everyone may aim at any time in-game — spectating players can still look
around; only the current actor's SHOOT/PASS are accepted.

## 2. The one design decision that matters

**One pure shared function, called in two places with the same inputs.**
`nextAimTarget(current, dir, selfSeat, livingSeats)` (`shared/src/aiming.ts`) runs on the
client the instant you tap (optimistic `localAim` → camera starts tweening that frame) and
on the server when the `aim {dir}` intent arrives (authoritative `aimTargetSeat` →
broadcast to all). Both always land on the same seat, so the client gets zero-latency feel
while owning zero truth. The synced result costs one tiny int per player, changes only on
taps, and is unspoofable — and it doubles as every remote avatar's animation input.

## 3. Components and data flow

```
tap ◀/▶ ─▶ NetClient.aim ─┬─ nextAimTarget(...) → store.localAim ─▶ CameraRig (instant)
                          └─ send aim{dir} ─▶ GameRoom.handleAim ─ nextAimTarget(...)
                                                  └─▶ synced aimTargetSeat ─▶ PlayerAvatar/Gun on ALL clients
```

- **`shared/src/aiming.ts`** — `aimCycle` (others by clockwise distance, then self) and
  `nextAimTarget` (step + wrap; dead players are simply absent from `livingSeats`; a stale
  `current` snaps to the cycle head).
- **`client/src/scene/seats.ts`** — the shared geometry: N *occupied* seats evenly on a
  2.6 m circle at 1.35 m eye height, ordered by seat index; `aimPoint()` maps (from, target)
  to a world position — the target's head, or for self-aim a point pulled inward/down
  toward the chin (reads as "gun at my head" in first person), or table center when idle.
- **`client/src/scene/CameraRig.tsx`** — per frame: position eases to my seat; quaternion
  slerps (~7 s⁻¹ exponential damping) toward `aimPoint(me, localAim ?? aimTargetSeat)`;
  looks at the table during waiting.
- **`client/src/scene/PlayerAvatar.tsx`** — remote players only (you never render
  yourself): the head/hands group slerps to face that player's **synced** `aimTargetSeat`.
- **`client/src/scene/Gun.tsx`** — during turn/resolve the revolver floats near the
  holder's hands pointing at *their* aim target.
- **`server/src/rooms/GameRoom.ts`** — `handleAim` (validates dir, recomputes server-side);
  `beginTurn` seeds the actor's aim with the first cycle entry when their previous aim is
  stale (dead/unset).

## 4. Reconciliation details

`NetClient`'s state handler keeps `localAim` sane: adopt the server's aim when local is
unset (e.g. at turn start, after the server seeds it); snap local aim away from targets
that died. `SHOOT` sends `localAim`, translating own-seat to the `"self"` wire form — so
what you see is exactly what you shoot.

## 5. Testing

`server/test/aiming.test.ts` covers cycle ordering, wrap in both directions, dead-player
skipping, and the degenerate solo case. The camera/avatar layers are pure consumers of the
tested function plus synced state.

## 6. Extension points

- **Aim-dependent gameplay** (e.g. reveal who's aiming at whom pre-shot, intimidation
  mechanics) reads the already-synced `aimTargetSeat` — no new wire traffic.
- **Animation polish** (head anticipation, gun recoil) belongs in `PlayerAvatar`/`Gun`
  frame loops; the data layer needs nothing new.
- If free-look is ever wanted (it shouldn't be — the discrete model is the cheap,
  cheat-proof core of the feel), it would be a purely cosmetic local offset layered on top
  of the discrete target, never synced.
