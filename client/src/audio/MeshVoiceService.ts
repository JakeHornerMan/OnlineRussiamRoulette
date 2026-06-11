/**
 * MVP VoiceService: full WebRTC mesh (≤6 peers) with gun-holder priority
 * ducking. Signaling rides the Colyseus socket via a server relay.
 *
 * Initiator rule: for any pair, the LOWER seat index makes the offer. Both
 * sides learn the roster from synced state, so connections form without any
 * extra coordination messages.
 *
 * Swap seam: replace this module with an SFU-backed implementation (LiveKit /
 * mediasoup) without touching game code — the interface is join/leave/
 * setPriority/setMuted/onSignal/syncPeers.
 */
import { gameConfig, type VoiceSignalEvt } from "@rr/shared";
import { useStore } from "../state/store";
import { ensureAudio } from "./sfx";

type SignalSender = (toSeat: number, payload: { sdp?: unknown; ice?: unknown }) => void;

interface Peer {
  pc: RTCPeerConnection;
  gain: GainNode | null;
  analyser: AnalyserNode | null;
  audioEl: HTMLAudioElement | null; // Chrome workaround: stream must feed an <audio> for WebAudio to receive it
  pendingIce: RTCIceCandidateInit[];
  polite: boolean;
}

function iceServers(): RTCIceServer[] {
  const servers: RTCIceServer[] = [{ urls: "stun:stun.l.google.com:19302" }];
  const turnUrl = import.meta.env.VITE_TURN_URL as string | undefined;
  if (turnUrl) {
    servers.push({
      urls: turnUrl,
      username: (import.meta.env.VITE_TURN_USER as string | undefined) ?? "rr",
      credential: (import.meta.env.VITE_TURN_PASS as string | undefined) ?? "rr",
    });
  }
  return servers;
}

class MeshVoiceService {
  private peers = new Map<number, Peer>();
  private localStream: MediaStream | null = null;
  private send: SignalSender = () => undefined;
  private mySeat = -1;
  private prioritySeat = -1;
  private duckTimer: number | null = null;
  private joined = false;

  async join(selfSeat: number, send: SignalSender): Promise<void> {
    if (this.joined) return;
    this.mySeat = selfSeat;
    this.send = send;
    this.localStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    // respect the store's mute state (default: muted)
    this.applyMute(useStore.getState().micMuted);
    this.joined = true;
    this.duckTimer = window.setInterval(() => this.duckTick(), 100);
  }

  leave(): void {
    if (this.duckTimer !== null) window.clearInterval(this.duckTimer);
    this.duckTimer = null;
    this.peers.forEach((p) => this.teardownPeer(p));
    this.peers.clear();
    this.localStream?.getTracks().forEach((t) => t.stop());
    this.localStream = null;
    this.joined = false;
    this.mySeat = -1;
  }

  /** Called whenever currentTurnSeat changes — the gun-holder's voice rules. */
  setPriority(seat: number): void {
    this.prioritySeat = seat;
  }

  setMuted(muted: boolean): void {
    this.applyMute(muted);
  }

  /** Reconcile peer connections with the connected-roster from synced state. */
  syncPeers(otherSeats: number[]): void {
    if (!this.joined) return;
    for (const seat of otherSeats) {
      if (!this.peers.has(seat)) this.createPeer(seat);
    }
    for (const [seat, peer] of this.peers) {
      if (!otherSeats.includes(seat)) {
        this.teardownPeer(peer);
        this.peers.delete(seat);
        useStore.getState().setSpeaking(seat, false);
      }
    }
  }

  /** Inbound SDP/ICE relayed from the server. */
  async onSignal(msg: VoiceSignalEvt): Promise<void> {
    if (!this.joined) return;
    let peer = this.peers.get(msg.fromSeat);
    if (!peer) peer = this.createPeer(msg.fromSeat);
    if (!peer) return;
    const { pc } = peer;

    try {
      if (msg.sdp) {
        const desc = msg.sdp as RTCSessionDescriptionInit;
        const collision = desc.type === "offer" && pc.signalingState !== "stable";
        if (collision && !peer.polite) return; // impolite side ignores; polite side rolls back implicitly
        await pc.setRemoteDescription(desc);
        for (const ice of peer.pendingIce.splice(0)) {
          await pc.addIceCandidate(ice).catch(() => undefined);
        }
        if (desc.type === "offer") {
          await pc.setLocalDescription(await pc.createAnswer());
          this.send(msg.fromSeat, { sdp: pc.localDescription?.toJSON() });
        }
      } else if (msg.ice) {
        const ice = msg.ice as RTCIceCandidateInit;
        if (pc.remoteDescription) await pc.addIceCandidate(ice).catch(() => undefined);
        else peer.pendingIce.push(ice);
      }
    } catch (err) {
      console.warn("[voice] signal error from seat", msg.fromSeat, err);
    }
  }

  // ── internals ────────────────────────────────────────────────────────────

  private createPeer(seat: number): Peer | undefined {
    if (!this.localStream) return undefined;
    const initiator = this.mySeat < seat;
    const pc = new RTCPeerConnection({ iceServers: iceServers() });
    const peer: Peer = {
      pc,
      gain: null,
      analyser: null,
      audioEl: null,
      pendingIce: [],
      polite: !initiator,
    };
    this.peers.set(seat, peer);

    for (const track of this.localStream.getTracks()) pc.addTrack(track, this.localStream);

    pc.onicecandidate = (e) => {
      if (e.candidate) this.send(seat, { ice: e.candidate.toJSON() });
    };
    pc.ontrack = (e) => this.attachRemote(seat, peer, e.streams[0]);
    pc.onnegotiationneeded = async () => {
      if (!initiator) return;
      try {
        await pc.setLocalDescription(await pc.createOffer());
        this.send(seat, { sdp: pc.localDescription?.toJSON() });
      } catch (err) {
        console.warn("[voice] negotiation failed for seat", seat, err);
      }
    };
    return peer;
  }

  private attachRemote(seat: number, peer: Peer, stream: MediaStream) {
    const ctx = ensureAudio();
    // Chrome quirk: a remote stream only produces audio in WebAudio if it's
    // also attached to a media element.
    const el = new Audio();
    el.srcObject = stream;
    el.muted = true;
    void el.play().catch(() => undefined);
    peer.audioEl = el;

    const src = ctx.createMediaStreamSource(stream);
    const gain = ctx.createGain();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    src.connect(analyser);
    src.connect(gain);
    gain.connect(ctx.destination);
    peer.gain = gain;
    peer.analyser = analyser;
  }

  private rms(analyser: AnalyserNode): number {
    const data = new Uint8Array(analyser.fftSize);
    analyser.getByteTimeDomainData(data);
    let sum = 0;
    for (const v of data) {
      const x = (v - 128) / 128;
      sum += x * x;
    }
    return Math.sqrt(sum / data.length);
  }

  /**
   * Priority ducking: when the gun-holder is speaking, everyone else's remote
   * gain drops to VOICE_DUCK_GAIN. The holder is never ducked. Pure function
   * of synced state + local VAD, so all clients agree without a media server.
   */
  private duckTick() {
    const store = useStore.getState();
    let holderSpeaking = false;

    for (const [seat, peer] of this.peers) {
      if (!peer.analyser) continue;
      const speaking = this.rms(peer.analyser) > gameConfig.VOICE_VAD_THRESHOLD;
      store.setSpeaking(seat, speaking);
      if (seat === this.prioritySeat && speaking) holderSpeaking = true;
    }

    for (const [seat, peer] of this.peers) {
      if (!peer.gain) continue;
      const target =
        seat === this.prioritySeat ? 1 : holderSpeaking ? gameConfig.VOICE_DUCK_GAIN : 1;
      // short ramp avoids zipper noise
      peer.gain.gain.linearRampToValueAtTime(
        target,
        ensureAudio().currentTime + 0.08,
      );
    }
  }

  private applyMute(muted: boolean) {
    this.localStream?.getAudioTracks().forEach((t) => {
      t.enabled = !muted;
    });
  }

  private teardownPeer(peer: Peer) {
    try {
      peer.pc.close();
    } catch {
      /* already closed */
    }
    if (peer.audioEl) {
      peer.audioEl.srcObject = null;
      peer.audioEl = null;
    }
  }
}

export const voice = new MeshVoiceService();
