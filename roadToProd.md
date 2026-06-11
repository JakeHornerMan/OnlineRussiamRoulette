# Road to Prod — pending items tracker

> Working tracker of everything between the current state and a real production launch.
> Mid-level technical steps: enough detail to start the work, not implementation specs.
> **Process:** add items as they come up, update/remove as they're done, keep statuses
> honest. `RoadToProd.pdf` is the human-facing export — regenerate it whenever this file
> changes meaningfully (see CLAUDE.md).
>
> Last updated: 2026-06-11

---

## 1. Infrastructure (blocking almost everything else)

### 1.1 Stable public endpoint ⛔ blocker
**Now:** cloudflared *quick* tunnel — URL rotates every restart; baked into app builds and shared links, so every restart breaks both.
**Steps:** buy/choose a domain → named Cloudflare tunnel (or Tier-2 ALB per `applicationOverviewPrompt.md` §14) → point `client/.env.app` `VITE_SERVER_URL` at it → re-share links.
**Done when:** `wss://<domain>` serves `/health` + matchmaking for a week without changing.

### 1.2 Server process management
**Now:** `nohup npm start` on one AWS box; dies on reboot/crash with no restart.
**Steps:** systemd unit (or the existing `infra/docker-compose.yml`) with restart policy, log rotation, and `RR_DEV_TOOLS`/`PORT` env pinned → kill the nohup habit.
**Done when:** the box reboots and the game comes back by itself.

### 1.3 Public TURN relay (voice on cellular)
**Now:** STUN-only in practice; `infra/coturn/` exists but isn't deployed publicly. Mesh voice will fail for many mobile/CGNAT players.
**Steps:** run coturn on the public host → open relay port range in the security group → set real credentials in `turnserver.conf` → bake `VITE_TURN_*` into web + app builds.
**Done when:** two phones on different carriers (Wi-Fi off) hold a voice call.

## 2. Security & hardening

### 2.1 Disable dev tools on the public server
**Now:** `POST /dev/bots` is enabled and publicly reachable (capped + unprivileged, but still an open spawn endpoint).
**Steps:** `RR_DEV_TOOLS=0` in the prod process env (1.2); keep it on locally. Native app builds already hide the dev UI.
**Done when:** prod returns 404 on `/dev/bots`; local dev still works.

### 2.2 Abuse limits beyond chat
**Now:** chat is rate-limited; room creation/matchmaking is not — one client can spam rooms.
**Steps:** per-IP room-creation throttle at the proxy or a small middleware; revisit after real traffic shows the actual abuse shape.

### 2.3 Accounts/auth (accepted gap — schedule consciously)
**Now:** display names are unverified claims; currency is session-only.
**Steps (when wanted):** Colyseus `onAuth` + any token issuer → verified `displayName` → server-side persistence for currency. Extension points documented in the lobby/game-loop feature docs.

## 3. Mobile release (see `docs/features/mobile-app/MobileAppFeatureRequest.md` for the full plan)

### 3.1 On-device WebRTC/mic verification ⚠ highest technical risk
Real iPhone + Android phone: `getUserMedia`, peer audio, and ducking inside the shells (code-side is done; this is hardware verification). Budget for AVAudioSession routing fixes on iOS.

### 3.2 Background/resume behavior
Background the app 30 s mid-match → seat resumes (60 s grace exists; verify timer coalescing doesn't eat the reconnect).

### 3.3 Release engineering
Apple Developer + Play Console accounts; a Mac with Xcode for iOS; signing, icons/splash, store metadata, privacy declarations (mic), content-rating questionnaire — note the roulette theme is a review risk; have a softer store description ready.

## 4. Product quality (the "polish is crap" list)

### 4.1 Real art pass
`GltfAssetProvider` behind the existing `AssetProvider` seam (real room/table/revolver/heads `.glb`s, keep the `cylinder` mesh-name contract). Zero scene-code changes by design.

### 4.2 Audio pass
Recorded SFX to replace/augment the procedural ones; same trigger points in `NetClient`.

### 4.3 UI/UX pass
Menu/HUD visual design, juice on banners (shots, eliminations, victory), better waiting-room presence. Keep the landscape/touch constraints from `styles.css`.

## 5. Observability

### 5.1 Minimal prod telemetry
**Now:** `/health` and stdout logs only.
**Steps:** structured logs (room created/disposed, match start/end, errors) → uptime check on `/health` → error alerting (even just email). Enough to know it's down before a player tells you.

## 6. Later / at scale (not blocking launch)

- **Scale-out:** Redis presence driver + N instances behind a sticky ALB (rooms are in-process by design).
- **Voice SFU:** swap `MeshVoiceService` behind its existing surface (LiveKit/mediasoup) when mesh limits bite; also removes the P2P IP-exposure trade-off.
- **Currency sink:** shop/cosmetics once persistence (2.3) exists.
- **Spectators:** join post-lock as non-seated clients; schema already separates seats from connections.
