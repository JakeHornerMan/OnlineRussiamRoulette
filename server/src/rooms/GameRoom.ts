import { Room, type Client, type Delayed } from "colyseus";
import { GameState, PlayerState } from "@rr/shared/schema";
import {
  EVT,
  MSG,
  gameConfig,
  nextAimTarget,
  type AimMsg,
  type ChatMsg,
  type MicActiveMsg,
  type SetReadyMsg,
  type ShootMsg,
  type VoiceSignalMsg,
} from "@rr/shared";
import { generateChamber, countLive } from "../game/chamber";
import { resolveAction, type ActionKind } from "../game/rules";
import { nextLivingSeat, livingSeats, type SeatInfo } from "../game/turns";

/** Test/dev hook: RR_TIME_SCALE=0.05 makes all phase pacing 20x faster. */
const TIME_SCALE = Number(process.env.RR_TIME_SCALE ?? "1") || 1;
const ms = (base: number) => Math.max(1, Math.round(base * TIME_SCALE));

export class GameRoom extends Room<GameState> {
  maxClients = gameConfig.MAX_PLAYERS;

  // ── SECRET STATE — never on the schema, never serialized ────────────────
  private chamber: boolean[] = [];
  private chamberPointer = 0; // mirrors state.shotsFired; defense in depth
  // ─────────────────────────────────────────────────────────────────────────

  private turnTimer?: Delayed;
  private phaseTimer?: Delayed;
  private chatLog = new Map<string, number[]>(); // sessionId -> recent msg timestamps

  onCreate(options: { name?: string }) {
    this.setState(new GameState());
    const name = sanitizeText(options?.name ?? "", 32) || "Roulette Room";
    this.setMetadata({ name, status: "waiting" });

    this.onMessage(MSG.START_GAME, (client) => this.handleStartGame(client));
    this.onMessage(MSG.SET_READY, (client, m: SetReadyMsg) => this.handleSetReady(client, m));
    this.onMessage(MSG.AIM, (client, m: AimMsg) => this.handleAim(client, m));
    this.onMessage(MSG.SHOOT, (client, m: ShootMsg) => this.handleShoot(client, m));
    this.onMessage(MSG.PASS, (client) => this.handlePass(client));
    this.onMessage(MSG.CHAT, (client, m: ChatMsg) => this.handleChat(client, m));
    this.onMessage(MSG.VOICE_SIGNAL, (client, m: VoiceSignalMsg) => this.relayVoice(client, m));
    this.onMessage(MSG.MIC_ACTIVE, (client, m: MicActiveMsg) => {
      const p = this.player(client);
      if (p) p.micActive = !!m?.active;
    });
  }

  onJoin(client: Client, options: { displayName?: string }) {
    if (this.state.status !== "waiting") {
      throw new Error("game already started");
    }
    const seat = this.lowestFreeSeat();
    if (seat === -1) throw new Error("room full");
    const displayName =
      sanitizeText(options?.displayName ?? "", 20) || `Player ${seat + 1}`;
    const p = new PlayerState(client.sessionId, displayName, seat);
    this.state.players.set(client.sessionId, p);
    if (!this.state.hostId) this.state.hostId = client.sessionId;
  }

  async onLeave(client: Client, consented: boolean) {
    const p = this.player(client);
    if (!p) return;
    p.connected = false;
    p.micActive = false;

    const inGame = this.state.status !== "waiting";
    if (!consented && inGame) {
      // [OPEN-5] skip their turns while away; allow seat rejoin within grace.
      if (this.isCurrentActor(p.seatIndex)) this.scheduleDisconnectAutoPass(p.seatIndex);
      try {
        await this.allowReconnection(client, gameConfig.RECONNECT_GRACE_SEC);
        const back = this.state.players.get(client.sessionId);
        if (back) back.connected = true;
        return;
      } catch {
        // grace expired — fall through to permanent removal
      }
    }
    this.removePlayerPermanently(client.sessionId);
  }

  onDispose() {
    this.clearTimers();
  }

  // ── Phase transitions (server-only) ─────────────────────────────────────

  private handleStartGame(client: Client) {
    if (client.sessionId !== this.state.hostId) {
      return this.fail(client, "not_host", "Only the host can start.");
    }
    if (this.state.status !== "waiting") return;
    if (this.state.players.size < gameConfig.MIN_PLAYERS) {
      return this.fail(
        client,
        "not_enough_players",
        `Need at least ${gameConfig.MIN_PLAYERS} players.`,
      );
    }
    this.state.players.forEach((p) => {
      p.livesRemaining = gameConfig.STARTING_LIVES;
      p.isAlive = true;
      p.aimTargetSeat = -1;
    });
    this.state.roundNumber = 0;
    this.state.winnerSeat = -1;
    this.lock(); // drops the room out of the joinable lobby list
    this.setMetadata({ ...this.metadata, status: "playing" });
    this.broadcast(EVT.GAME_STARTED, {});
    this.startRoundIntro();
  }

  private startRoundIntro() {
    this.clearTimers();
    this.state.status = "round_intro";
    this.state.roundNumber++;

    // Fresh secret chamber; only the counts go public.
    this.chamber = generateChamber();
    this.chamberPointer = 0;
    this.state.shotsFired = 0;
    this.state.liveCount = countLive(this.chamber);
    this.state.blankCount = this.chamber.length - this.state.liveCount;
    this.state.chamberSize = this.chamber.length;
    this.state.currentTurnSeat = -1;

    this.broadcast(EVT.CHAMBER_LOADED, {
      liveCount: this.state.liveCount,
      blankCount: this.state.blankCount,
    });
    this.phaseTimer = this.clock.setTimeout(() => this.startSpin(), ms(gameConfig.REVEAL_MS));
  }

  private startSpin() {
    this.clearTimers();
    this.state.status = "spin";
    this.broadcast(EVT.SPIN_STARTED, {});

    const connected = this.seatInfos().filter((s) => s.isAlive && s.connected);
    const pool = connected.length > 0 ? connected : this.seatInfos().filter((s) => s.isAlive);
    if (pool.length === 0) return this.endMatch();
    const first = pool[Math.floor(Math.random() * pool.length)].seatIndex;

    this.phaseTimer = this.clock.setTimeout(() => {
      this.broadcast(EVT.SPIN_RESULT, { seatIndex: first });
      this.beginTurn(first);
    }, ms(gameConfig.SPIN_MS));
  }

  private beginTurn(seat: number) {
    this.clearTimers();
    this.state.status = "turn";
    this.state.currentTurnSeat = seat;

    // Give the holder a sensible default aim if theirs is stale.
    const p = this.playerBySeat(seat);
    if (p) {
      const living = livingSeats(this.seatInfos());
      if (p.aimTargetSeat === -1 || !living.includes(p.aimTargetSeat)) {
        p.aimTargetSeat = nextAimTarget(-1, "right", seat, living);
      }
    }

    this.broadcast(EVT.TURN_CHANGED, { seatIndex: seat });
    this.turnTimer = this.clock.setTimeout(
      () => this.autoPass(seat),
      ms(gameConfig.TURN_TIMEOUT_MS),
    );
    if (p && !p.connected) this.scheduleDisconnectAutoPass(seat);
  }

  private handleShoot(client: Client, m: ShootMsg) {
    const p = this.player(client);
    if (!p || !this.isCurrentActor(p.seatIndex)) return;

    let targetSeat: number;
    if (m?.target === "self") {
      targetSeat = p.seatIndex;
    } else if (Number.isInteger(m?.target)) {
      targetSeat = m.target as number;
    } else {
      return this.fail(client, "bad_target", "Invalid target.");
    }
    const target = this.playerBySeat(targetSeat);
    if (!target || !target.isAlive) {
      return this.fail(client, "bad_target", "Target is not a living player.");
    }

    const kind: ActionKind = targetSeat === p.seatIndex ? "shootSelf" : "shootOther";
    const outcome = resolveAction({
      kind,
      chamber: this.chamber,
      shotsFired: this.state.shotsFired,
    });

    this.clearTimers();
    this.state.status = "resolve";
    this.state.shotsFired++;
    this.chamberPointer++;
    p.currency += outcome.cashAwarded;

    if (outcome.result === "live") {
      target.livesRemaining = Math.max(0, target.livesRemaining - 1);
      if (target.livesRemaining === 0) target.isAlive = false;
    }

    this.broadcast(EVT.SHOT_RESOLVED, {
      shooterSeat: p.seatIndex,
      targetSeat,
      result: outcome.result,
      targetLives: target.livesRemaining,
    });
    if (!target.isAlive) {
      this.broadcast(EVT.PLAYER_ELIMINATED, { seatIndex: targetSeat });
    }

    const from = p.seatIndex;
    this.phaseTimer = this.clock.setTimeout(
      () => this.afterResolve(from),
      ms(gameConfig.RESOLVE_MS),
    );
  }

  private handlePass(client: Client) {
    const p = this.player(client);
    if (!p || !this.isCurrentActor(p.seatIndex)) return;
    this.doPass(p.seatIndex);
  }

  private autoPass(seat: number) {
    if (this.isCurrentActor(seat)) this.doPass(seat);
  }

  private doPass(seat: number) {
    // [OPEN-3] pass consumes no chamber and earns nothing; the turn timer is the stall guard.
    this.clearTimers();
    this.state.status = "resolve";
    this.broadcast(EVT.TURN_PASSED, { seatIndex: seat });
    this.phaseTimer = this.clock.setTimeout(
      () => this.afterResolve(seat),
      ms(gameConfig.PASS_RESOLVE_MS),
    );
  }

  private afterResolve(fromSeat: number) {
    if (this.state.status !== "resolve") return;
    if (this.countLiving() <= 1) return this.endMatch();
    if (this.state.shotsFired >= this.state.chamberSize) return this.endRound();
    const next = nextLivingSeat(fromSeat, this.seatInfos());
    if (next === -1) return this.endMatch();
    this.beginTurn(next);
  }

  private endRound() {
    this.clearTimers();
    this.state.status = "round_end";
    this.broadcast(EVT.ROUND_ENDED, { roundNumber: this.state.roundNumber });
    this.phaseTimer = this.clock.setTimeout(
      () => this.startRoundIntro(),
      ms(gameConfig.ROUND_END_MS),
    );
  }

  private endMatch() {
    this.clearTimers();
    this.state.status = "match_end";
    this.state.currentTurnSeat = -1;
    const living = this.seatInfos().filter((s) => s.isAlive);
    this.state.winnerSeat = living.length === 1 ? living[0].seatIndex : -1;
    this.broadcast(EVT.MATCH_ENDED, { winnerSeat: this.state.winnerSeat });
    this.phaseTimer = this.clock.setTimeout(
      () => this.resetToWaiting(),
      ms(gameConfig.MATCH_END_MS),
    );
  }

  private resetToWaiting() {
    // [OPEN-4] rematch: lives reset, currency retained for the session.
    this.clearTimers();
    this.state.status = "waiting";
    this.state.roundNumber = 0;
    this.state.currentTurnSeat = -1;
    this.state.winnerSeat = -1;
    this.state.liveCount = 0;
    this.state.blankCount = 0;
    this.state.shotsFired = 0;
    this.chamber = [];
    this.chamberPointer = 0;
    this.state.players.forEach((p) => {
      p.livesRemaining = gameConfig.STARTING_LIVES;
      p.isAlive = true;
      p.isReady = false;
      p.aimTargetSeat = -1;
    });
    this.unlock(); // joinable + listed in the server browser again
    this.setMetadata({ ...this.metadata, status: "waiting" });
  }

  // ── Other intents ────────────────────────────────────────────────────────

  private handleAim(client: Client, m: AimMsg) {
    const p = this.player(client);
    if (!p) return;
    if (m?.dir !== "left" && m?.dir !== "right") return;
    if (this.state.status === "waiting") return;
    const living = livingSeats(this.seatInfos());
    p.aimTargetSeat = nextAimTarget(p.aimTargetSeat, m.dir, p.seatIndex, living);
  }

  private handleSetReady(client: Client, m: SetReadyMsg) {
    const p = this.player(client);
    if (p && this.state.status === "waiting") p.isReady = !!m?.ready;
  }

  private handleChat(client: Client, m: ChatMsg) {
    const p = this.player(client);
    if (!p) return;
    const text = sanitizeText(m?.text ?? "", gameConfig.CHAT_MAX_LENGTH);
    if (!text) return;

    const now = Date.now();
    const recent = (this.chatLog.get(client.sessionId) ?? []).filter(
      (t) => now - t < gameConfig.CHAT_RATE_WINDOW_MS,
    );
    if (recent.length >= gameConfig.CHAT_RATE_COUNT) {
      return this.fail(client, "chat_rate_limited", "You're sending messages too fast.");
    }
    recent.push(now);
    this.chatLog.set(client.sessionId, recent);

    this.broadcast(EVT.CHAT, { fromSeat: p.seatIndex, text, ts: now });
  }

  private relayVoice(client: Client, m: VoiceSignalMsg) {
    const from = this.player(client);
    if (!from || !Number.isInteger(m?.toSeat)) return;
    const target = this.clientBySeat(m.toSeat);
    if (!target) return;
    target.send(EVT.VOICE_SIGNAL, { fromSeat: from.seatIndex, sdp: m.sdp, ice: m.ice });
  }

  // ── Player lifecycle helpers ─────────────────────────────────────────────

  private removePlayerPermanently(sessionId: string) {
    const p = this.state.players.get(sessionId);
    if (!p) return;
    const seat = p.seatIndex;
    const wasAlive = p.isAlive;
    this.state.players.delete(sessionId);
    this.chatLog.delete(sessionId);

    if (this.state.players.size === 0) return; // autoDispose cleans up

    // Host migration: lowest seat takes over.
    if (this.state.hostId === sessionId) {
      let next: PlayerState | undefined;
      this.state.players.forEach((q) => {
        if (!next || q.seatIndex < next.seatIndex) next = q;
      });
      if (next) this.state.hostId = next.id;
    }

    const inGame = this.state.status !== "waiting" && this.state.status !== "match_end";
    if (!inGame) return;

    if (wasAlive && this.countLiving() <= 1) {
      this.broadcast(EVT.PLAYER_ELIMINATED, { seatIndex: seat });
      return this.endMatch();
    }
    if (this.state.status === "turn" && this.state.currentTurnSeat === seat) {
      this.doPass(seat);
    }
  }

  private scheduleDisconnectAutoPass(seat: number) {
    this.clock.setTimeout(() => {
      const p = this.playerBySeat(seat);
      if (p && !p.connected && this.isCurrentActor(seat)) this.doPass(seat);
    }, ms(gameConfig.DISCONNECT_AUTOPASS_MS));
  }

  // ── Small utilities ──────────────────────────────────────────────────────

  private player(client: Client): PlayerState | undefined {
    return this.state.players.get(client.sessionId);
  }

  private playerBySeat(seat: number): PlayerState | undefined {
    let found: PlayerState | undefined;
    this.state.players.forEach((p) => {
      if (p.seatIndex === seat) found = p;
    });
    return found;
  }

  private clientBySeat(seat: number): Client | undefined {
    const p = this.playerBySeat(seat);
    if (!p) return undefined;
    return this.clients.find((c) => c.sessionId === p.id);
  }

  private seatInfos(): SeatInfo[] {
    const out: SeatInfo[] = [];
    this.state.players.forEach((p) => {
      out.push({ seatIndex: p.seatIndex, isAlive: p.isAlive, connected: p.connected });
    });
    return out;
  }

  private countLiving(): number {
    return this.seatInfos().filter((s) => s.isAlive).length;
  }

  private isCurrentActor(seat: number): boolean {
    return this.state.status === "turn" && this.state.currentTurnSeat === seat;
  }

  private lowestFreeSeat(): number {
    const taken = new Set<number>();
    this.state.players.forEach((p) => taken.add(p.seatIndex));
    for (let i = 0; i < gameConfig.MAX_PLAYERS; i++) {
      if (!taken.has(i)) return i;
    }
    return -1;
  }

  private clearTimers() {
    this.turnTimer?.clear();
    this.turnTimer = undefined;
    this.phaseTimer?.clear();
    this.phaseTimer = undefined;
  }

  private fail(client: Client, code: string, message: string) {
    client.send(EVT.ERROR, { code, message });
  }
}

/** Replace control characters with spaces (no regex escapes — avoids literal-byte issues). */
function sanitizeText(raw: string, maxLen: number): string {
  let out = "";
  for (const ch of String(raw)) {
    const code = ch.codePointAt(0) ?? 0;
    out += code < 32 || code === 127 ? " " : ch;
  }
  return out.replace(/ {2,}/g, " ").trim().slice(0, maxLen);
}
