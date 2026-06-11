/**
 * All gameplay tunables live here — no magic numbers in logic.
 * [OPEN-*] defaults from the architecture doc are flagged inline.
 */
export const gameConfig = {
  MAX_PLAYERS: 6,
  MIN_PLAYERS: 2,
  CHAMBER_SIZE: 6,
  /** [OPEN-1] random live rounds per chamber, inclusive range. [1,1] = classic single live. */
  LIVE_RANGE: [1, 4] as readonly [number, number],
  STARTING_LIVES: 3,
  CASH_SHOOT_OTHER: 100,
  CASH_SHOOT_SELF: 250,
  /** [ASSUMPTION] idle turns auto-pass after this long. */
  TURN_TIMEOUT_MS: 30_000,

  // Phase pacing (server-driven; clients animate within these windows).
  REVEAL_MS: 3_000,
  SPIN_MS: 2_500,
  RESOLVE_MS: 2_200,
  PASS_RESOLVE_MS: 900,
  ROUND_END_MS: 2_500,
  MATCH_END_MS: 6_000,

  /** [OPEN-5] disconnected players may rejoin their seat within this window. */
  RECONNECT_GRACE_SEC: 60,
  /** Auto-pass a disconnected player's turn after this long. */
  DISCONNECT_AUTOPASS_MS: 5_000,

  CHAT_MAX_LENGTH: 200,
  CHAT_RATE_COUNT: 5,
  CHAT_RATE_WINDOW_MS: 5_000,

  /** Gun-holder priority ducking: gain applied to everyone else while the holder speaks (~ -12 dB). */
  VOICE_DUCK_GAIN: 0.25,
  VOICE_VAD_THRESHOLD: 0.04,
} as const;

export type GameConfig = typeof gameConfig;
