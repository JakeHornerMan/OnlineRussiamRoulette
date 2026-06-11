# Russian Roulette — online 3D multiplayer (MVP)

Browser-based, mobile-landscape-friendly, first-person party game. Server-authoritative
(Node + Colyseus), React + react-three-fiber client, WebRTC mesh voice with gun-holder
priority ducking. See `applicationOverviewPrompt.md` for the full architecture.

## Quick start (local dev)

```bash
npm install
npm run dev:server   # Colyseus on :2567
npm run dev:client   # Vite on :5173 (open on two tabs/devices to play)
```

## Production-ish single process

```bash
npm install
npm run build        # builds client/dist
npm start            # serves the SPA *and* the game on :2567
```

## Docker (Tier 1: game server + coturn)

```bash
docker compose -f infra/docker-compose.yml up --build
```

## Tests & verification

```bash
npm test             # unit tests: chamber, rules, turns, aiming, schema secrecy
npm run smoke        # boots a real server, plays a full match over the wire,
                     # asserts the chamber order never leaves the server
```

## Layout

- `shared/` — protocol constants, Colyseus schema (public state only), gameConfig, aim cycling
- `server/` — GameRoom state machine (holds the SECRET chamber), pure rules engine, signaling relay
- `client/` — React UI + r3f scene + NetClient + MeshVoiceService + procedural assets/SFX
- `infra/` — docker-compose + coturn config

**The one inviolable rule:** the chamber sequence never leaves the server.
`server/test/secrecy.test.ts` and the smoke test both enforce it.
