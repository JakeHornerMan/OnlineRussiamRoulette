/**
 * Dev tool: spawn N bot players into an existing room. Bots are real
 * colyseus.js clients connecting over the wire (same path as humans, like the
 * smoke test), so GameRoom logic runs unmodified — no virtual-player branches.
 *
 * Strategy is deliberately dumb: on their turn they shoot themselves or a
 * random living other player (50/50). They tap the shared aim cycle first so
 * their avatars visibly turn onto the target before firing.
 *
 * Bots leave as soon as no human remains in the room, so abandoned test rooms
 * dispose instead of cycling forever on turn timeouts.
 */
import { Client, type Room } from "colyseus.js";
import { EVT, MSG, gameConfig, nextAimTarget } from "@rr/shared";

const TIME_SCALE = Number(process.env.RR_TIME_SCALE ?? "1") || 1;
const t = (base: number) => Math.max(1, Math.round(base * TIME_SCALE));

const ACT_DELAY_MIN_MS = 700;
const ACT_DELAY_JITTER_MS = 1100;
const AIM_TAP_MS = 170;

type BotPlayer = { id: string; seatIndex: number; isAlive: boolean; aimTargetSeat: number };
type BotRoomState = {
  status: string;
  currentTurnSeat: number;
  players: {
    get: (k: string) => BotPlayer | undefined;
    forEach: (cb: (p: BotPlayer) => void) => void;
  };
};

/** Session ids of every bot ever spawned (all batches) — lets a batch tell humans apart. */
const allBotIds = new Set<string>();

export async function spawnBots(wsUrl: string, roomId: string, count: number): Promise<number> {
  const batch: Room[] = [];
  let disbanding = false;

  const disbandIfNoHumans = (state: BotRoomState) => {
    if (disbanding) return;
    let humans = 0;
    state.players.forEach((p) => {
      if (!allBotIds.has(p.id)) humans++;
    });
    if (humans === 0) {
      disbanding = true;
      for (const r of batch) {
        try {
          r.leave(true);
        } catch {
          /* already gone */
        }
      }
    }
  };

  for (let i = 0; i < count; i++) {
    const room = await new Client(wsUrl).joinById(roomId, { displayName: `Bot ${i + 1}` });
    allBotIds.add(room.sessionId);
    batch.push(room);
    driveBot(room, disbandIfNoHumans);
  }
  return batch.length;
}

function driveBot(room: Room, onState: (s: BotRoomState) => void) {
  const send = (type: string, payload: unknown) => {
    try {
      room.send(type, payload);
    } catch {
      /* connection closed mid-action */
    }
  };
  const mySeat = () => (room.state as BotRoomState).players.get(room.sessionId)?.seatIndex ?? -1;

  const act = () => {
    const s = room.state as BotRoomState;
    const me = mySeat();
    if (me === -1 || s.status !== "turn" || s.currentTurnSeat !== me) return;

    const living: number[] = [];
    let myAim = -1;
    s.players.forEach((p) => {
      if (p.isAlive) living.push(p.seatIndex);
      if (p.id === room.sessionId) myAim = p.aimTargetSeat;
    });
    const others = living.filter((seat) => seat !== me);
    const target =
      others.length === 0 || Math.random() < 0.5
        ? me
        : others[Math.floor(Math.random() * others.length)];

    // walk the shared aim cycle so everyone watches the bot turn onto its target
    let taps = 0;
    let cur = myAim;
    while (cur !== target && taps <= gameConfig.MAX_PLAYERS) {
      cur = nextAimTarget(cur, "right", me, living);
      taps++;
    }
    for (let i = 0; i < taps; i++) {
      setTimeout(() => send(MSG.AIM, { dir: "right" }), i * t(AIM_TAP_MS));
    }
    setTimeout(
      () => {
        const now = room.state as BotRoomState;
        if (now.status !== "turn" || now.currentTurnSeat !== me) return;
        send(MSG.SHOOT, { target: target === me ? ("self" as const) : target });
      },
      taps * t(AIM_TAP_MS) + t(280),
    );
  };

  room.onStateChange((state) => onState(state as BotRoomState));
  room.onMessage("*", (type, payload) => {
    if (type === EVT.TURN_CHANGED && (payload as { seatIndex: number }).seatIndex === mySeat()) {
      setTimeout(act, t(ACT_DELAY_MIN_MS + Math.random() * ACT_DELAY_JITTER_MS));
    }
  });
}
