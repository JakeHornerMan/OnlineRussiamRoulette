/**
 * Next-living-player logic. "Clockwise" = ascending seat index, wrapping.
 * Disconnected-but-alive players are skipped when a connected one exists
 * [OPEN-5]; if everyone left alive is disconnected we still pick one so the
 * turn timer / auto-pass keeps the game moving.
 */
export interface SeatInfo {
  seatIndex: number;
  isAlive: boolean;
  connected: boolean;
}

/** Next living seat clockwise after `fromSeat`, or -1 if none other exists. */
export function nextLivingSeat(fromSeat: number, seats: readonly SeatInfo[]): number {
  const alive = seats.filter((s) => s.isAlive).sort((a, b) => a.seatIndex - b.seatIndex);
  if (alive.length === 0) return -1;

  const pick = (pool: readonly SeatInfo[]): number => {
    const after = pool.filter((s) => s.seatIndex > fromSeat);
    const ordered = [...after, ...pool.filter((s) => s.seatIndex <= fromSeat)];
    const candidate = ordered.find((s) => s.seatIndex !== fromSeat);
    return candidate ? candidate.seatIndex : -1;
  };

  const connectedAlive = alive.filter((s) => s.connected);
  const viaConnected = pick(connectedAlive);
  if (viaConnected !== -1) return viaConnected;
  return pick(alive);
}

export function livingSeats(seats: readonly SeatInfo[]): number[] {
  return seats
    .filter((s) => s.isAlive)
    .map((s) => s.seatIndex)
    .sort((a, b) => a - b);
}
