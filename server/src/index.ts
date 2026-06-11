import { createServer } from "http";
import path from "path";
import { fileURLToPath } from "url";
import express from "express";
import cors from "cors";
import fs from "fs";
import { Server, LobbyRoom } from "colyseus";
import { gameConfig } from "@rr/shared";
import { GameRoom } from "./rooms/GameRoom";
import { spawnBots } from "./dev/bots";

const PORT = Number(process.env.PORT ?? 2567);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app = express();
app.use(cors());
app.use(express.json());

app.get("/health", (_req, res) => res.json({ ok: true }));

// Dev tool: fill a waiting room with bot players (disable with RR_DEV_TOOLS=0).
if (process.env.RR_DEV_TOOLS !== "0") {
  app.post("/dev/bots", async (req, res) => {
    const roomId = String(req.body?.roomId ?? "");
    const requested = Number(req.body?.count);
    if (!roomId || !Number.isInteger(requested) || requested < 1) {
      return res.status(400).json({ ok: false, error: "roomId and count (>=1) required" });
    }
    const count = Math.min(requested, gameConfig.MAX_PLAYERS - 1);
    try {
      const spawned = await spawnBots(`ws://127.0.0.1:${PORT}`, roomId, count);
      res.json({ ok: true, spawned });
    } catch (err) {
      res.status(500).json({ ok: false, error: (err as Error).message });
    }
  });
}

// Serve the built client SPA when present (single-container Tier 1 deploy).
const clientDist = path.resolve(__dirname, "../../client/dist");
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get(/^\/(?!matchmake|health).*/, (_req, res) =>
    res.sendFile(path.join(clientDist, "index.html")),
  );
}

const gameServer = new Server({ server: createServer(app) });

// Built-in realtime lobby (clients may also poll getAvailableRooms("game")).
gameServer.define("lobby", LobbyRoom);
gameServer.define("game", GameRoom).enableRealtimeListing();

gameServer.listen(PORT).then(() => {
  console.log(`[rr] colyseus listening on :${PORT}`);
});
