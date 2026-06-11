# Baked into native app bundles via `npm run build:app` (vite --mode app).
#
# !! The value below is the current cloudflared QUICK tunnel, which ROTATES on
# !! restart. Before any real device build, replace with the stable domain
# !! (Phase 0 step 1 of docs/features/mobile-app/MobileAppFeatureRequest.md).
VITE_SERVER_URL=wss://pursue-trade-informed-lol.trycloudflare.com

# TURN relay for cellular/CGNAT voice (Phase 0 step 4) — set when coturn is public:
# VITE_TURN_URL=turn:turn.<your-domain>:3478
# VITE_TURN_USER=rr
# VITE_TURN_PASS=<secret>
