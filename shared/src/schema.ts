/**
 * Colyseus synced schema — PUBLIC state only.
 *
 * THE ONE INVIOLABLE RULE: the chamber sequence (`chamber`, `chamberPointer`)
 * must NEVER be added here. It lives as plain private fields on GameRoom so it
 * physically cannot be serialized to clients.
 *
 * `defineTypes` is used instead of decorators so no special transpiler flags
 * are needed anywhere in the workspace.
 */
import { Schema, MapSchema, defineTypes } from "@colyseus/schema";
import { gameConfig } from "./gameConfig";

export class PlayerState extends Schema {
  declare id: string;
  declare displayName: string;
  declare seatIndex: number;
  declare livesRemaining: number;
  declare currency: number;
  declare isAlive: boolean;
  declare isReady: boolean;
  declare aimTargetSeat: number;
  declare micActive: boolean;
  declare connected: boolean;

  constructor(id: string, displayName: string, seatIndex: number) {
    super();
    this.id = id;
    this.displayName = displayName;
    this.seatIndex = seatIndex;
    this.livesRemaining = gameConfig.STARTING_LIVES;
    this.currency = 0;
    this.isAlive = true;
    this.isReady = false;
    this.aimTargetSeat = -1;
    this.micActive = false;
    this.connected = true;
  }
}

defineTypes(PlayerState, {
  id: "string",
  displayName: "string",
  seatIndex: "int8",
  livesRemaining: "int8",
  currency: "int32",
  isAlive: "boolean",
  isReady: "boolean",
  aimTargetSeat: "int8",
  micActive: "boolean",
  connected: "boolean",
});

export class GameState extends Schema {
  declare status: string;
  declare hostId: string;
  declare roundNumber: number;
  declare currentTurnSeat: number;
  declare maxPlayers: number;
  // PUBLIC chamber info only — counts, never the order.
  declare chamberSize: number;
  declare liveCount: number;
  declare blankCount: number;
  declare shotsFired: number;
  declare winnerSeat: number;
  declare players: MapSchema<PlayerState>;

  constructor() {
    super();
    this.status = "waiting";
    this.hostId = "";
    this.roundNumber = 0;
    this.currentTurnSeat = -1;
    this.maxPlayers = gameConfig.MAX_PLAYERS;
    this.chamberSize = gameConfig.CHAMBER_SIZE;
    this.liveCount = 0;
    this.blankCount = 0;
    this.shotsFired = 0;
    this.winnerSeat = -1;
    this.players = new MapSchema<PlayerState>();
  }
}

defineTypes(GameState, {
  status: "string",
  hostId: "string",
  roundNumber: "uint16",
  currentTurnSeat: "int8",
  maxPlayers: "uint8",
  chamberSize: "uint8",
  liveCount: "uint8",
  blankCount: "uint8",
  shotsFired: "uint8",
  winnerSeat: "int8",
  players: { map: PlayerState },
});
