/**
 * Aim cycling — pure and shared so client (instant camera tween) and server
 * (authoritative `aimTargetSeat`) deterministically agree on the same cycle.
 *
 * The cycle for a player is: other living seats in clockwise order starting
 * from their own seat, then SELF (their own seat) last.
 */

/** Other living seats clockwise from selfSeat, then selfSeat (= aim at self). */
export function aimCycle(selfSeat: number, livingSeats: readonly number[]): number[] {
  const others = livingSeats
    .filter((s) => s !== selfSeat)
    .sort((a, b) => clockwiseDist(selfSeat, a) - clockwiseDist(selfSeat, b));
  return [...others, selfSeat];
}

function clockwiseDist(from: number, to: number): number {
  // Seat indices are small; 64 safely exceeds any MAX_PLAYERS.
  return (to - from + 64) % 64;
}

/** Step the aim target left/right around the cycle, wrapping and skipping the dead. */
export function nextAimTarget(
  current: number,
  dir: "left" | "right",
  selfSeat: number,
  livingSeats: readonly number[],
): number {
  const cycle = aimCycle(selfSeat, livingSeats);
  if (cycle.length === 0) return selfSeat;
  const idx = cycle.indexOf(current);
  if (idx === -1) return cycle[0];
  const step = dir === "right" ? 1 : -1;
  return cycle[(idx + step + cycle.length) % cycle.length];
}
