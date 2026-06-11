/**
 * Seat layout: the N OCCUPIED seats are spread evenly on a circle,
 * angle(i) = (2π / N) * orderIndex, ordered by seat index. Everyone —
 * including the local camera — computes positions from the same synced
 * roster, so all clients see the same arrangement.
 */
import * as THREE from "three";
import type { GameView } from "@rr/shared";

export const CIRCLE_RADIUS = 2.6;
export const EYE_HEIGHT = 1.35;
export const TABLE_CENTER = new THREE.Vector3(0, 1.0, 0);

export function occupiedSeats(game: GameView | null): number[] {
  return (game?.players ?? []).map((p) => p.seatIndex).sort((a, b) => a - b);
}

export function seatPosition(seat: number, occupied: number[]): THREE.Vector3 {
  const idx = occupied.indexOf(seat);
  const n = Math.max(occupied.length, 1);
  const angle = (Math.PI * 2 * (idx === -1 ? 0 : idx)) / n;
  return new THREE.Vector3(
    Math.sin(angle) * CIRCLE_RADIUS,
    EYE_HEIGHT,
    Math.cos(angle) * CIRCLE_RADIUS,
  );
}

/** Where a player at `seat` should look/point given an aim target seat. */
export function aimPoint(
  fromSeat: number,
  targetSeat: number,
  occupied: number[],
): THREE.Vector3 {
  if (targetSeat === -1) return TABLE_CENTER.clone();
  if (targetSeat === fromSeat) {
    // aiming at self: down toward own chin/chest
    const own = seatPosition(fromSeat, occupied);
    const inward = TABLE_CENTER.clone().sub(own).setY(0).normalize().multiplyScalar(0.25);
    return own.add(inward).add(new THREE.Vector3(0, -0.55, 0));
  }
  return seatPosition(targetSeat, occupied);
}
