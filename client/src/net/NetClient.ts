import { Client, type Room } from "colyseus.js";
import {
  EVT,
  MSG,
  gameConfig,
  nextAimTarget,
  type ChatEvt,
  type ErrorEvt,
  type GameView,
  type LobbyEntry,
  type MatchEndedEvt,
  type PlayerEliminatedEvt,
  type PlayerView,
  type ShotResolvedEvt,
  type SpinResultEvt,
  type TurnChangedEvt,
  type TurnPassedEvt,
  type VoiceSignalEvt,
} from "@rr/shared";
import { livingSeatsOf, selfPlayer, useStore } from "../state/store";
import { voice } from "../audio/MeshVoiceService";
import { sfx } from "../audio/sfx";
import { hapticShot, isNativeApp } from "../platform/native";

function endpoint(): string {
  const env = import.meta.env.VITE_SERVER_URL as string | undefined;
  if (env) return env;
  // In the iOS/Android shell the page origin is the app itself — there is no
  // same-origin server. App bundles must be built with `npm run build:app`.
  if (isNativeApp) {
    throw new Error("app build is missing VITE_SERVER_URL — build with `npm run build:app`");
  }
  const { protocol, hostname, port, host } = window.location;
  const ws = protocol === "https:" ? "wss" : "ws";
  // vite dev server → assume the game server on :2567
  if (port === "5173" || port === "5174") return `${ws}://${hostname}:2567`;
  // served by the game server itself (or behind a tunnel) → same origin
  return `${ws}://${host}`;
}

function httpEndpoint(): string {
  return endpoint().replace(/^ws/, "http");
}

class NetClient {
  private clientInstance: Client | null = null;
  private room: Room | null = null;

  /** Lazy so a misconfigured endpoint surfaces as a Host/Join error toast, not a blank app. */
  private get client(): Client {
    if (!this.clientInstance) this.clientInstance = new Client(endpoint());
    return this.clientInstance;
  }

  async listRooms(): Promise<LobbyEntry[]> {
    const rooms = await this.client.getAvailableRooms("game");
    return rooms.map((r) => ({
      roomId: r.roomId,
      name: (r.metadata as { name?: string })?.name ?? "Room",
      playerCount: r.clients,
      maxPlayers: r.maxClients,
      status: "waiting" as const,
    }));
  }

  async host(roomName: string): Promise<void> {
    const { displayName } = useStore.getState();
    const room = await this.client.create("game", { name: roomName, displayName });
    this.bind(room);
  }

  /** Dev tool: host a room and have the server fill it with bot players. */
  async hostTest(roomName: string, botCount: number): Promise<void> {
    await this.host(roomName);
    const roomId = this.room?.roomId;
    if (!roomId) throw new Error("no room after hosting");
    const res = await fetch(`${httpEndpoint()}/dev/bots`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ roomId, count: botCount }),
    });
    if (!res.ok) throw new Error(`bot spawn failed (HTTP ${res.status})`);
  }

  async join(roomId: string): Promise<void> {
    const { displayName } = useStore.getState();
    const room = await this.client.joinById(roomId, { displayName });
    this.bind(room);
  }

  leave(): void {
    voice.leave();
    this.room?.leave(true);
    this.room = null;
    useStore.getState().reset();
  }

  // ── intents ──────────────────────────────────────────────────────────────

  startGame() {
    this.room?.send(MSG.START_GAME, {});
  }

  aim(dir: "left" | "right") {
    const st = useStore.getState();
    const me = selfPlayer(st.game, st.selfId);
    if (!me || !st.game || st.game.status === "waiting") return;
    // optimistic local camera tween via the same shared pure function
    const next = nextAimTarget(st.localAim, dir, me.seatIndex, livingSeatsOf(st.game));
    st.setLocalAim(next);
    this.room?.send(MSG.AIM, { dir });
  }

  shoot() {
    const st = useStore.getState();
    const me = selfPlayer(st.game, st.selfId);
    if (!me || st.localAim === -1) return;
    const target = st.localAim === me.seatIndex ? ("self" as const) : st.localAim;
    this.room?.send(MSG.SHOOT, { target });
  }

  pass() {
    this.room?.send(MSG.PASS, {});
  }

  chat(text: string) {
    this.room?.send(MSG.CHAT, { text });
  }

  sendVoiceSignal(toSeat: number, payload: { sdp?: unknown; ice?: unknown }) {
    this.room?.send(MSG.VOICE_SIGNAL, { toSeat, ...payload });
  }

  setMicActive(active: boolean) {
    this.room?.send(MSG.MIC_ACTIVE, { active });
  }

  // ── state + event binding ────────────────────────────────────────────────

  private bind(room: Room) {
    this.room = room;
    const st = useStore.getState();
    st.setSelf(room.sessionId, room.roomId);
    st.setScreen("game");

    room.onStateChange((state) => {
      const view = toView(state);
      const store = useStore.getState();
      store.setGame(view);

      const me = view.players.find((p) => p.id === room.sessionId);
      if (me) {
        // adopt the server's aim when we have none locally (e.g. turn start)
        if (store.localAim === -1 && me.aimTargetSeat !== -1) {
          store.setLocalAim(me.aimTargetSeat);
        }
        // dead targets: snap local aim back to something valid
        const living = livingSeatsOf(view);
        if (store.localAim !== -1 && !living.includes(store.localAim)) {
          store.setLocalAim(me.aimTargetSeat !== -1 ? me.aimTargetSeat : -1);
        }
      }
      // keep the voice mesh in sync with the roster
      voice.syncPeers(
        view.players.filter((p) => p.id !== room.sessionId && p.connected).map((p) => p.seatIndex),
      );
    });

    room.onMessage(EVT.GAME_STARTED, () => {
      useStore.getState().setLocalAim(-1);
    });
    room.onMessage(EVT.CHAMBER_LOADED, (m: { liveCount: number; blankCount: number }) => {
      useStore.getState().pushFx("chamberLoaded", m);
      sfx.reload();
    });
    room.onMessage(EVT.SPIN_STARTED, () => {
      useStore.getState().pushFx("spinStarted", {});
      sfx.spin();
    });
    room.onMessage(EVT.SPIN_RESULT, (m: SpinResultEvt) => {
      useStore.getState().pushFx("spinResult", { ...m });
    });
    room.onMessage(EVT.TURN_CHANGED, (m: TurnChangedEvt) => {
      const store = useStore.getState();
      voice.setPriority(m.seatIndex);
      const me = selfPlayer(store.game, store.selfId);
      if (me && me.seatIndex === m.seatIndex) {
        store.setLocalAim(-1); // re-adopt server default for the new turn
        sfx.yourTurn();
      }
    });
    room.onMessage(EVT.SHOT_RESOLVED, (m: ShotResolvedEvt) => {
      useStore.getState().pushFx("shot", { ...m });
      if (m.result === "live") sfx.bang();
      else sfx.click();
      hapticShot(m.result);
    });
    room.onMessage(EVT.TURN_PASSED, (m: TurnPassedEvt) => {
      useStore.getState().pushFx("pass", { ...m });
    });
    room.onMessage(EVT.PLAYER_ELIMINATED, (m: PlayerEliminatedEvt) => {
      useStore.getState().pushFx("eliminated", { ...m });
      sfx.eliminated();
    });
    room.onMessage(EVT.ROUND_ENDED, (m: { roundNumber: number }) => {
      useStore.getState().pushFx("roundEnded", { ...m });
    });
    room.onMessage(EVT.MATCH_ENDED, (m: MatchEndedEvt) => {
      useStore.getState().pushFx("matchEnded", { ...m });
      sfx.victory();
    });
    room.onMessage(EVT.CHAT, (m: ChatEvt) => {
      useStore.getState().pushChat(m);
    });
    room.onMessage(EVT.VOICE_SIGNAL, (m: VoiceSignalEvt) => {
      voice.onSignal(m);
    });
    room.onMessage(EVT.ERROR, (m: ErrorEvt) => {
      const store = useStore.getState();
      store.setError(m.message);
      setTimeout(() => useStore.getState().setError(null), 4000);
    });

    room.onLeave(() => {
      voice.leave();
      useStore.getState().reset();
    });

    // join the voice mesh (mic permission prompt happens here, post-click)
    const me = () => {
      const g = useStore.getState();
      return selfPlayer(g.game, g.selfId);
    };
    const tryVoice = () => {
      const m = me();
      if (!m) {
        setTimeout(tryVoice, 250);
        return;
      }
      voice
        .join(m.seatIndex, (toSeat, payload) => this.sendVoiceSignal(toSeat, payload))
        .then(() => useStore.getState().setVoiceReady(true))
        .catch((err) => console.warn("[voice] unavailable:", err));
    };
    tryVoice();
  }
}

function toView(state: unknown): GameView {
  const s = state as {
    status: GameView["status"];
    hostId: string;
    roundNumber: number;
    currentTurnSeat: number;
    maxPlayers: number;
    chamberSize: number;
    liveCount: number;
    blankCount: number;
    shotsFired: number;
    winnerSeat: number;
    players: { forEach: (cb: (p: PlayerView, key: string) => void) => void };
  };
  const players: PlayerView[] = [];
  s.players.forEach((p) => {
    players.push({
      id: p.id,
      displayName: p.displayName,
      seatIndex: p.seatIndex,
      livesRemaining: p.livesRemaining,
      currency: p.currency,
      isAlive: p.isAlive,
      isReady: p.isReady,
      aimTargetSeat: p.aimTargetSeat,
      micActive: p.micActive,
      connected: p.connected,
    });
  });
  players.sort((a, b) => a.seatIndex - b.seatIndex);
  return {
    status: s.status,
    hostId: s.hostId,
    roundNumber: s.roundNumber,
    currentTurnSeat: s.currentTurnSeat,
    maxPlayers: s.maxPlayers ?? gameConfig.MAX_PLAYERS,
    chamberSize: s.chamberSize,
    liveCount: s.liveCount,
    blankCount: s.blankCount,
    shotsFired: s.shotsFired,
    winnerSeat: s.winnerSeat,
    players,
  };
}

export const net = new NetClient();
