# Mobile App Support — Feature Request

> **Status:** in progress (2026-06-11) — all code-side work done; remaining items need
> owner accounts/hardware, marked ⏳ below.
>
> **Done:** Phase 0 steps 2–3 (`.env.app` build profile + `npm run build:app`; endpoint
> guard fails into the normal error toast on misbuilt apps; `platform/storage.ts` seam).
> Phase A steps 1–4 (Capacitor scaffolded — `client/android/`, `client/ios/`; mic
> permissions + landscape lock in both manifests; status-bar hide + in-game keep-awake +
> shot haptics in `client/src/platform/native.ts`, all no-ops on web; rotate-overlay and
> the dev bot row hidden in native builds). Web bundle verified unchanged in behavior;
> `cap sync` verified copying the app bundle into both shells.
>
> **Remaining:** ⏳ Phase 0 step 1 (stable domain — `.env.app` still points at the
> rotating quick tunnel), ⏳ step 4 (public coturn + real `VITE_TURN_*`), ⏳ Phase A
> step 2 on-device WebRTC verification (needs real hardware), ⏳ step 3 background/resume
> verification, ⏳ step 5 signing + store tracks (needs Apple/Google accounts + a Mac for
> iOS), then the as-built overview prompt.
> **Doc type:** feature request — the step-by-step work breakdown written *before*
> implementation. When built, an as-built `MobileAppOverviewPrompt.md` replaces this as the
> living document; this file then records what was planned vs. what happened.

---

## 1. Summary and motivation

Ship the game as an installable phone app (App Store / Play Store) instead of only a
browser URL. Goals: home-screen presence, reliable mic permission UX, landscape lock,
keep-awake during matches, push-ready foundation, and a "real app" feel. The game is
already mobile-landscape-first in the browser, so this is a packaging-and-platform problem,
not a redesign.

## 2. Current state and constraints (what the plan must respect)

- The client is **React DOM + react-three-fiber (WebGL)**; UI is plain CSS
  (`styles.css`), state is zustand, networking is `colyseus.js` over WebSocket, voice is
  browser WebRTC + WebAudio, SFX are procedurally generated in WebAudio, name is persisted
  in `localStorage`.
- **Server needs zero changes** for any option below — it already speaks WSS through any
  proxy and serves only an SPA + sockets.
- The client's endpoint resolution falls back to **same-origin**, which is meaningless
  inside an app shell — every option requires a configured server URL.
- The dev tunnel URL (`*.trycloudflare.com`) **rotates**; an app build bakes in its server
  address. A stable domain is a hard prerequisite.
- Existing seams that make this tractable: the **VoiceService surface**
  (`join/leave/setPriority/setMuted/syncPeers/onSignal`), the **AssetProvider** interface,
  and the strict UI / scene / services layering through the store.

## 3. Options considered

| | Effort | Result | Key risk |
|---|---|---|---|
| **A. Capacitor wrapper** (recommended first) | days | Existing web app in a native WebView shell, real store listings, native plugins (haptics, keep-awake, orientation) | WKWebView WebRTC/mic quirks (supported since iOS 14.3, but needs verification on device) |
| **B. React Native port** (Expo) | 3–6 weeks | True native app; r3f runs on RN via expo-gl; UI rewritten in RN components | WebAudio doesn't exist in RN — voice ducking/VAD and procedural SFX need native replacements |
| **C. PWA / Android TWA** | ~a day | Installable from browser, no store presence on iOS, mic-in-standalone quirks on iOS | Not a store app; iOS PWA media APIs lag |
| **D. Full native rewrite** | months | — | Rejected: discards the entire client for no gameplay benefit |

**Recommendation: A now, B later only if justified.** Capacitor ships a store app in days
with ~zero game-code changes, and every piece of prep work it forces (stable endpoint,
config-driven server URL, TURN hardening) is also the first chunk of the RN port. Do B only
if WebView reality (input latency, audio session handling, review friction) proves
inadequate — the seams above keep that door open.

**Hard product constraint (owner, 2026-06):** one front-end codebase for web + iOS +
Android — a feature must never require per-platform implementation. Capacitor satisfies
this exactly: the same `client/dist` bundle ships everywhere; the native projects are
code-free shells. The RN option violates it (web DOM + RN components = every UI feature
written twice), which raises its adoption bar from "WebView is annoying" to "WebView is
untenable".

---

## 4. Work breakdown — Phase 0: prerequisites (shared by every option)

1. **Stable public endpoint.** Replace the rotating quick tunnel with a named domain +
   TLS (named Cloudflare tunnel, or the Tier-2 ALB from `applicationOverviewPrompt.md`
   §14). *Done when:* `wss://game.<domain>` serves `/health` and matchmaking for a week
   without the URL changing.
2. **Config-driven endpoint in the client.** `VITE_SERVER_URL` already exists — add a
   build profile (`.env.production-app`) and remove any reliance on same-origin for app
   builds. *Done when:* a `client/dist` built with the profile connects from a
   `file://`-style origin.
3. **Platform storage seam.** Wrap the two `localStorage` calls (display name in
   `store.ts`) behind a tiny `storage.ts` so shells/RN can substitute. *Done when:* no
   direct `localStorage` reference outside that module.
4. **TURN required, not optional.** Cellular + carrier NAT makes relay the common case.
   Stand up coturn on the public host with real credentials; bake `VITE_TURN_*` into app
   builds. *Done when:* two phones on different carriers (Wi-Fi off) hold a voice call.

## 5. Work breakdown — Phase A: Capacitor app (recommended path)

1. **Scaffold.** Add Capacitor to the `client` workspace (`webDir: dist`), `cap add ios`
   / `cap add android`. *Done when:* the unmodified game boots in both simulators.
2. **Permissions + WebRTC verification on device.** iOS `NSMicrophoneUsageDescription`;
   Android `RECORD_AUDIO`/`MODIFY_AUDIO_SETTINGS`/`INTERNET`. Verify `getUserMedia` +
   peer audio inside WKWebView and Android WebView on real hardware — this is the
   highest-risk item; do it second, before any polish. *Done when:* a phone app ↔ browser
   voice call works with ducking.
3. **Shell behavior.** Lock landscape natively (then hide the rotate-overlay when running
   in the shell), hide status bar, keep-awake during `screen === "game"`, app-state
   handling (background → the existing 60 s reconnection grace already covers resume;
   verify colyseus.js reconnects on foreground or add an explicit rejoin).
   *Done when:* backgrounding 30 s mid-match and returning resumes the seat.
4. **Native garnish (cheap wins).** Haptics on `shot`/`eliminated` fx via the existing
   `fx` store slot; app icon + splash; safe-area already handled by CSS.
5. **Release engineering.** Bundle IDs, signing, TestFlight + Play internal track, store
   metadata/screenshots, privacy declarations (mic usage, no accounts).
   *Done when:* installable test builds reach a non-developer phone via both stores.
6. **Write `MobileAppOverviewPrompt.md`** (as-built) and update this doc's status line.

## 6. Work breakdown — Phase B: React Native port (only if A proves insufficient)

What survives unchanged: `shared/` (all of it), the server, zustand store shape, all
seat/aim math, the NetClient event-fan-out structure, colyseus.js (it supports RN).

1. **Spike the three risk areas first** (~1 week, throwaway): Expo app in the monorepo
   (Metro + workspaces config); r3f via `@react-three/fiber/native` + `expo-gl` rendering
   the primitive room/table/gun; `react-native-webrtc` two-peer audio; a WebAudio-API
   substitute (`react-native-audio-api`) generating one procedural SFX. **Go/no-go gate.**
2. **Platform abstraction pass on the web client.** Extract `endpoint()`, storage, and
   anything `window`/`document` behind small modules so web and native share NetClient and
   the store verbatim.
3. **UI port.** Rebuild the 6 DOM components (App, MainMenu, ServerBrowser, HUD, Controls,
   Chat) as RN components; `styles.css` → `StyleSheet`. Keyboard handling for chat;
   touch targets stay as-designed.
4. **Scene port.** GameScene/CameraRig/PlayerAvatar/Gun under r3f-native (frame-loop code
   is platform-free already). Replace the canvas-texture `makeNameSprite` (no 2D canvas in
   expo-gl) with SDF text (`troika-three-text`) or pre-rasterized sprites — keep it inside
   AssetProvider so scene components don't change.
5. **Voice service.** Implement `NativeVoiceService` behind the existing surface on
   `react-native-webrtc`. Ducking/VAD cannot use WebAudio: use per-track volume for duck
   gain and `getStats()` audio levels (or `react-native-audio-api` analysis) for VAD.
   Same signaling, same initiator rule.
6. **SFX.** Either `react-native-audio-api` ports `sfx.ts` nearly as-is, or pre-render the
   procedural sounds to bundled files at build time (a script that runs the existing
   generators offline).
7. **Release engineering.** EAS build profiles, stores, OTA update policy.
8. **Write/refresh the overview prompt as-built.**

## 7. Risks and open questions

- **[RISK-1] WKWebView audio session:** WebRTC audio in iOS WebViews can route oddly
  (earpiece vs speaker) — budget a day for AVAudioSession tweaks via a Capacitor plugin.
- **[RISK-2] App review:** a "Russian roulette" themed app may face store content review
  friction (violence rating questionnaire); not an engineering task but a launch risk.
- **[RISK-3] Background sockets:** both OSes suspend WebSockets in background; the
  60 s grace is the safety net, but verify timer-coalescing doesn't eat the reconnect.
- **[OPEN-1]** Single binary pointing at one server, or server-select UI for dev/prod?
  (Proposal: env-baked URL + hidden long-press dev menu.)
- **[OPEN-2]** Does the bot dev tool ship in app builds? (Proposal: no — build app
  bundles with the dev row hidden and keep `RR_DEV_TOOLS=0` on the public server.)

## 8. Out of scope

Accounts/auth, push notifications (foundation only), offline play, tablets-portrait
layouts, SFU voice migration (separate feature; see the voice doc's swap seam).

## 9. Acceptance criteria (Phase A)

A non-developer installs from TestFlight/Play internal track, hosts a room on the phone,
a second player joins from a browser, they complete a full match with working voice +
ducking on cellular, the app survives a 30 s background mid-match, and the store builds
contain no rotating-tunnel URLs.
