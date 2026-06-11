/**
 * End-to-end smoke test: boots the real server (time-scaled 20x), connects two
 * colyseus.js clients, hosts + joins via the lobby listing, plays random
 * actions until MATCH_ENDED, and asserts the secret chamber never crossed the
 * wire. Exits 0 on success.
 */
import { spawn } from "child_process";
import path from "path";
import { fileURLToPath } from "url";
import { Client, type Room } from "colyseus.js";
import { EVT, MSG, gameConfig } from "@rr/shared";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 2599;
const URL = `ws://127.0.0.1:${PORT}`;

function log(...args: unknown[]) {
  console.log("[smoke]", ...args);
}

function assertNoChamberLeak(label: string, payload: unknown) {
  const json = JSON.stringify(payload ?? {});
  if (/"chamber"|chamberPointer/.test(json)) {
    throw new Error(`SECRET LEAK in ${label}: ${json}`);
  }
}

async function waitFor(cond: () => boolean, what: string, timeoutMs = 120_000) {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > timeoutMs) throw new Error(`timeout waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

async function main() {
  const server = spawn("npx", ["tsx", "src/index.ts"], {
    cwd: path.resolve(__dirname, ".."),
    env: { ...process.env, PORT: String(PORT), RR_TIME_SCALE: "0.05" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stdout.on("data", (d) => process.stdout.write(`[server] ${d}`));
  server.stderr.on("data", (d) => process.stderr.write(`[server!] ${d}`));
  const kill = () => {
    try {
      server.kill("SIGKILL");
    } catch {
      /* already dead */
    }
  };
  process.on("exit", kill);

  try {
    // wait for the server to listen
    await waitFor(() => false, "boot", 1).catch(() => undefined);
    let booted = false;
    server.stdout.on("data", (d) => {
      if (String(d).includes("listening")) booted = true;
    });
    await waitFor(() => booted, "server boot", 15_000);

    const c1 = new Client(URL);
    const c2 = new Client(URL);

    log("hosting room…");
    const r1 = await c1.create("game", { name: "Smoke Room", displayName: "Host" });

    log("listing rooms…");
    await waitFor.call(null, () => true, "noop");
    const rooms = await c2.getAvailableRooms("game");
    if (rooms.length !== 1) throw new Error(`expected 1 listed room, got ${rooms.length}`);
    log(`browser sees: ${rooms[0].roomId} "${(rooms[0].metadata as { name?: string })?.name}"`);

    const r2 = await c2.joinById(rooms[0].roomId, { displayName: "Joiner" });

    let matchEnded = false;
    let shots = 0;
    let eliminations = 0;
    const states: Record<string, string> = {};

    const wire = (tag: string, room: Room) => {
      room.onMessage("*", (type, payload) => {
        assertNoChamberLeak(`${tag} msg ${String(type)}`, payload);
        if (type === EVT.CHAMBER_LOADED) {
          const p = payload as { liveCount: number; blankCount: number };
          log(`${tag} chamberLoaded: ${p.liveCount} live / ${p.blankCount} blank`);
        }
        if (type === EVT.SHOT_RESOLVED) {
          shots++;
          const p = payload as { shooterSeat: number; targetSeat: number; result: string };
          log(`${tag} shot: seat ${p.shooterSeat} -> seat ${p.targetSeat} = ${p.result}`);
        }
        if (type === EVT.PLAYER_ELIMINATED) eliminations++;
        if (type === EVT.MATCH_ENDED) {
          matchEnded = true;
          log(`${tag} MATCH ENDED, winner seat:`, (payload as { winnerSeat: number }).winnerSeat);
        }
      });
      room.onStateChange((state) => {
        assertNoChamberLeak(`${tag} state`, state.toJSON());
        states[tag] = (state as { status: string }).status;
      });
    };
    wire("host", r1);
    wire("joiner", r2);

    // both act randomly whenever it's their turn
    const act = (room: Room, mySeat: number) => {
      setInterval(() => {
        const s = room.state as {
          status: string;
          currentTurnSeat: number;
          players: { forEach: (cb: (p: { seatIndex: number; isAlive: boolean }) => void) => void };
        };
        if (s.status !== "turn" || s.currentTurnSeat !== mySeat) return;
        const living: number[] = [];
        s.players.forEach((p) => {
          if (p.isAlive) living.push(p.seatIndex);
        });
        const roll = Math.random();
        if (roll < 0.1) {
          room.send(MSG.PASS, {});
        } else if (roll < 0.45) {
          room.send(MSG.SHOOT, { target: "self" });
        } else {
          const others = living.filter((x) => x !== mySeat);
          if (others.length === 0) return;
          room.send(MSG.SHOOT, { target: others[Math.floor(Math.random() * others.length)] });
        }
      }, 120);
    };

    await waitFor(() => Object.keys(states).length === 2, "initial state sync", 10_000);
    const seatOf = (room: Room) => {
      const players = (room.state as { players: Map<string, { seatIndex: number }> }).players;
      const me = (players as unknown as { get: (k: string) => { seatIndex: number } }).get(
        room.sessionId,
      );
      return me.seatIndex;
    };
    act(r1, seatOf(r1));
    act(r2, seatOf(r2));

    log("starting game…");
    r1.send(MSG.START_GAME, {});

    await waitFor(() => matchEnded, "match end", 180_000);
    if (shots === 0) throw new Error("no shots were resolved");
    if (eliminations === 0) throw new Error("nobody was eliminated");

    // verify the room returns to waiting and is joinable again (rematch)
    await waitFor(() => states.host === "waiting", "rematch reset", 30_000);
    log(`OK — ${shots} shots, ${eliminations} eliminations, room reset for rematch.`);

    await r1.leave();
    await r2.leave();
    kill();
    process.exit(0);
  } catch (err) {
    console.error("[smoke] FAILED:", err);
    kill();
    process.exit(1);
  }
}

main();
