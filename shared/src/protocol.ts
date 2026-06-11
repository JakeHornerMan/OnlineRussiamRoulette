import type { ShotResult } from "./types";

/** Client → Server intents. */
export const MSG = {
  SET_READY: "setReady",
  START_GAME: "startGame",
  AIM: "aim",
  SHOOT: "shoot",
  PASS: "pass",
  CHAT: "chat",
  VOICE_SIGNAL: "voiceSignal",
  MIC_ACTIVE: "micActive",
} as const;

/** Server → Client discrete events (synced state deltas are automatic). */
export const EVT = {
  GAME_STARTED: "gameStarted",
  CHAMBER_LOADED: "chamberLoaded",
  SPIN_STARTED: "spinStarted",
  SPIN_RESULT: "spinResult",
  TURN_CHANGED: "turnChanged",
  SHOT_RESOLVED: "shotResolved",
  TURN_PASSED: "turnPassed",
  PLAYER_ELIMINATED: "playerEliminated",
  ROUND_ENDED: "roundEnded",
  MATCH_ENDED: "matchEnded",
  CHAT: "chat",
  VOICE_SIGNAL: "voiceSignal",
  ERROR: "error",
} as const;

// ---- Intent payloads ----
export interface AimMsg {
  dir: "left" | "right";
}
export interface ShootMsg {
  target: "self" | number; // seat index
}
export interface ChatMsg {
  text: string;
}
export interface SetReadyMsg {
  ready: boolean;
}
export interface MicActiveMsg {
  active: boolean;
}
/** WebRTC signaling relay payload (SDP or ICE, opaque to the server). */
export interface VoiceSignalMsg {
  toSeat: number;
  sdp?: { type: string; sdp: string };
  ice?: unknown;
}

// ---- Event payloads ----
export interface ChamberLoadedEvt {
  liveCount: number;
  blankCount: number;
}
export interface SpinResultEvt {
  seatIndex: number;
}
export interface TurnChangedEvt {
  seatIndex: number;
}
export interface ShotResolvedEvt {
  shooterSeat: number;
  targetSeat: number;
  result: ShotResult;
  targetLives: number;
}
export interface TurnPassedEvt {
  seatIndex: number;
}
export interface PlayerEliminatedEvt {
  seatIndex: number;
}
export interface RoundEndedEvt {
  roundNumber: number;
}
export interface MatchEndedEvt {
  winnerSeat: number;
}
export interface ChatEvt {
  fromSeat: number;
  text: string;
  ts: number;
}
export interface VoiceSignalEvt {
  fromSeat: number;
  sdp?: { type: string; sdp: string };
  ice?: unknown;
}
export interface ErrorEvt {
  code: string;
  message: string;
}
