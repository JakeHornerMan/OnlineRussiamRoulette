export type GamePhase =
  | "waiting"
  | "round_intro"
  | "spin"
  | "turn"
  | "resolve"
  | "round_end"
  | "match_end";

export type ShotResult = "live" | "blank";

/** Plain (non-Schema) view of a player, as mirrored on the client. */
export interface PlayerView {
  id: string;
  displayName: string;
  seatIndex: number;
  livesRemaining: number;
  currency: number;
  isAlive: boolean;
  isReady: boolean;
  aimTargetSeat: number; // -1 = none; own seat = aiming at self
  micActive: boolean;
  connected: boolean;
}

/** Plain view of the synced room state. */
export interface GameView {
  status: GamePhase;
  hostId: string;
  roundNumber: number;
  currentTurnSeat: number;
  maxPlayers: number;
  chamberSize: number;
  liveCount: number;
  blankCount: number;
  shotsFired: number;
  winnerSeat: number;
  players: PlayerView[];
}

/** Server-browser listing entry. */
export interface LobbyEntry {
  roomId: string;
  name: string;
  playerCount: number;
  maxPlayers: number;
  status: "waiting";
}
