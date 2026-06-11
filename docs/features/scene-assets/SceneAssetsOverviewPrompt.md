# 3D Scene & Procedural Assets — Feature Overview (As Built)

> The r3f scene, the AssetProvider art seam, the fx event pattern, and procedural SFX.
> Companion to `applicationOverviewPrompt.md` §7.4 and §8.

---

## 1. What the feature is

The visual/audio presentation layer: a dark room with one moody spotlight over a round
table, floating head-and-hands avatars for the other players, a single shared revolver that
moves with the game phase, muzzle flashes, and procedurally generated sound effects. All
art is generated in code — there are no model, texture, or audio files in the repo — yet
the scene is structured so real assets can replace primitives without touching scene logic.

## 2. The two design decisions that matter

**The `AssetProvider` seam.** Scene components consume only an interface —
`room() / table() / gun() / head(seat) / hands(seat)` returning `Object3D`s — currently
implemented by `PrimitiveAssetProvider` (inverted dark box, lathe-ish table, low-poly
revolver with a *named* `cylinder` mesh so animations can find it, colored spheres with
eye-dots so facing direction is legible, canvas-texture name sprites — no font assets).
A future `GltfAssetProvider` loading `.glb` files is a drop-in swap of the `assets` export
with **zero scene-component changes**.

**Discrete events drive animations via the `fx` slot.** Server events land in the store as
`fx: {seq, type, payload, at}` with a monotonically increasing `seq`. Scene/HUD consumers
(the Gun's muzzle flash and spin trigger, HUD banners) compare `fx.seq` to the last seq
they handled inside their own frame loop — "did something new happen" detection with no
event-emitter plumbing and no React re-render dependency in `useFrame`.

## 3. Components and data flow

```
synced GameView + store.fx ──▶ GameScene (Canvas)
                                ├─ CameraRig            (see aiming-camera doc)
                                ├─ PlayerAvatar × N-1   remote players: face synced aim,
                                │                       speaking pulse, death sink, away fade
                                ├─ Gun                  table ↔ spin ↔ holder's hand; muzzle flash
                                └─ room/table primitives (memoized once)
EVT.* in NetClient ──▶ store.pushFx + sfx.bang()/click()/reload()/spin()/…
```

- **`client/src/scene/GameScene.tsx`** — the Canvas: `dpr` capped `[1,2]`,
  `powerPreference: "low-power"`, one ambient + one spotlight, no post-processing, every
  geometry/material memoized. Perf budget: 60 fps on mid-tier phones (≤6 heads + table +
  gun).
- **`client/src/scene/PlayerAvatar.tsx`** — remote only (you never render yourself):
  slerps to face the player's synced `aimTargetSeat`; speaking → scale pulse + green
  emissive (VAD flags from the voice service via the store); dead → head sinks to the
  floor at reduced opacity; disconnected → translucent.
- **`client/src/scene/Gun.tsx`** — one shared object keyed off synced state: on the table
  while waiting/round_intro; decelerating tabletop spin during SPIN (visually
  synchronized "enough" — the authoritative pick arrives via `spinResult`); floats near
  the holder's hands pointing at their aim target during turn/resolve; 120 ms point-light
  muzzle flash on a live `shot` fx; the named cylinder mesh whirls during spins.
- **`client/src/assets/AssetProvider.ts`** — the interface + `PrimitiveAssetProvider` +
  `makeNameSprite`.
- **`client/src/audio/sfx.ts`** — procedural WebAudio one-shots (bang, dry click, reload,
  spin ratchet, your-turn ping, elimination, victory). `ensureAudio()` creates the shared
  `AudioContext` inside a menu click so mobile autoplay policies are satisfied before any
  sound is needed.

## 4. Mobile constraints

Landscape-first CSS with safe-area insets; a full-screen "rotate your device" overlay on
portrait phones; touch-sized controls. The scene itself contains nothing per-frame
allocated in steady state beyond small math temporaries.

## 5. Testing

None automated — this layer is pure consumption of tested state/events. Visual regressions
are caught by playing. Keep it that way: logic that *could* be tested (seat math, aim
cycling) already lives outside this layer in `seats.ts`/`shared/aiming.ts`.

## 6. Extension points

- **Real art:** implement `GltfAssetProvider` (same five methods; keep the `cylinder` mesh
  name contract), swap the `assets` export.
- **New animations/FX:** add an `FxEvent` type in the store, push it from the relevant
  `EVT` handler in NetClient, consume by seq-comparison in a frame loop.
- **Lighting/post:** the budget exists for one more light or cheap bloom on desktop, but
  gate anything heavier on device class — `powerPreference` and the dpr cap are there for
  the phones this game targets.
