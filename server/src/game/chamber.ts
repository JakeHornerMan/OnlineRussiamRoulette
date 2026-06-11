/**
 * SERVER-ONLY chamber generation. The returned array is the secret sequence;
 * it must never be placed on the synced schema or sent in any message.
 */
import { gameConfig } from "@rr/shared";

export type Rng = () => number;

/** Generate a shuffled chamber: `true` = live round. */
export function generateChamber(
  size: number = gameConfig.CHAMBER_SIZE,
  liveRange: readonly [number, number] = gameConfig.LIVE_RANGE,
  rng: Rng = Math.random,
): boolean[] {
  const [min, max] = liveRange;
  const lo = Math.max(1, Math.min(min, size));
  const hi = Math.max(lo, Math.min(max, size));
  const liveCount = lo + Math.floor(rng() * (hi - lo + 1));

  const chamber = Array.from({ length: size }, (_, i) => i < liveCount);
  // Fisher–Yates shuffle
  for (let i = chamber.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [chamber[i], chamber[j]] = [chamber[j], chamber[i]];
  }
  return chamber;
}

export function countLive(chamber: readonly boolean[]): number {
  return chamber.filter(Boolean).length;
}
