# Voice Chat — Feature Overview (As Built)

> WebRTC mesh voice with gun-holder priority ducking.
> Companion to `applicationOverviewPrompt.md` §9.

---

## 1. What the feature is

Live voice between everyone in a room, with one social rule: **the current gun-holder's
voice has priority** — while they speak, everyone else is automatically ducked to
`VOICE_DUCK_GAIN` (0.25 ≈ −12 dB) on every listener's end. Mic defaults to **muted** (no
surprise hot mics); a mic toggle publishes `micActive` so everyone's UI shows who's
broadcastable. Speaking players get a 🎙 chip and a pulsing green-tinted avatar. Voice is
optional: no permission / no HTTPS degrades gracefully to a fully playable silent game.

## 2. The one design decision that matters

**Peer-to-peer mesh with state-derived everything.** Audio flows browser↔browser (≤6
players → ≤5 connections each); the game server never touches media bytes. Three
sub-decisions follow:

- **Topology from synced game state:** `NetClient` calls `syncPeers(connectedOtherSeats)`
  on every state change — new seat → open a connection, vanished seat → tear down. Voice
  membership can never disagree with the room.
- **Deterministic initiator:** for any pair, the **lower seat index** offers; the higher
  seat is the "polite" peer that yields on offer collision. Both sides know the roster, so
  no coordination messages exist.
- **Priority is `currentTurnSeat`:** ducking is a pure function of already-synced state +
  local voice-activity detection, so all clients compute the same rule with zero
  server-side mixing.

## 3. Components and data flow

```
mic ─▶ RTCPeerConnection per peer ─(P2P audio; STUN, TURN fallback)─▶ remote peers
SDP/ICE ─▶ MSG.voiceSignal {toSeat,…} ─▶ GameRoom.relayVoice (opaque, ~10 lines) ─▶ that one client
remote stream ─▶ muted <audio> (Chrome quirk) + MediaStreamSource ─▶ Analyser (VAD) ─▶ Gain ─▶ speakers
```

- **`client/src/audio/MeshVoiceService.ts`** — the whole feature: peer lifecycle, perfect-
  negotiation-lite (pending-ICE queue, polite/impolite collision handling), the WebAudio
  graph per peer, and the 100 ms `duckTick` (RMS → `speaking` flags pushed to the store; if
  the priority seat is speaking, ramp all other gains down over 80 ms — the holder is never
  ducked).
- **`client/src/net/NetClient.ts`** — joins voice after room join (inside the original
  user-gesture chain, so autoplay-safe), forwards inbound `voiceSignal` events, calls
  `setPriority` on `turnChanged`, feeds `syncPeers` from state changes.
- **`server/src/rooms/GameRoom.ts` `relayVoice`** — looks up the addressee by seat and
  forwards `{fromSeat, sdp?, ice?}`. The server treats payloads as opaque blobs; riding the
  authenticated room socket means no separate signaling service and signaling dies with
  membership.
- **`infra/coturn/`** — TURN for carrier-grade NAT (common on mobile). Client credentials
  injected at build time via `VITE_TURN_URL/USER/PASS`; Google STUN is the default.

## 4. Quirks encoded in the implementation

- A remote WebRTC `MediaStream` is **silent in WebAudio unless also attached to a media
  element** — hence the muted hidden `<audio>` per peer.
- The shared `AudioContext` must originate in a click handler (`ensureAudio()` in the
  menu) or mobile browsers will refuse playback.
- Mute is local track disabling (`track.enabled = false`) — the connection stays warm, plus
  a `micActive` intent purely for UI.

## 5. Known trade-offs

Mesh peers see each other's IPs unless TURN relays (standard P2P trade-off). Upstream
bandwidth scales with player count. Both disappear behind the swap seam below when scale
demands.

## 6. Testing

No automated tests — the feature is browser-API glue, verified manually (two devices,
mobile included). The signaling relay is exercised implicitly by any two-client session.
The deterministic-initiator and ducking rules are simple enough to re-verify by reading
`createPeer` and `duckTick`.

## 7. Extension points

The service surface is `join / leave / setPriority / setMuted / syncPeers / onSignal`. An
SFU-backed implementation (LiveKit/mediasoup) replaces the module behind the same surface —
game code, store, and UI untouched. Per-player volume sliders or push-to-talk are local
additions to the gain graph / mute logic.
