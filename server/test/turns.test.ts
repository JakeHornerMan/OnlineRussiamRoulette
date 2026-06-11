import { describe, expect, it } from "vitest";
import { nextLivingSeat, livingSeats, type SeatInfo } from "../src/game/turns";

const seat = (seatIndex: number, isAlive = true, connected = true): SeatInfo => ({
  seatIndex,
  isAlive,
  connected,
});

describe("turn order", () => {
  it("advances clockwise (ascending seat, wrapping)", () => {
    const seats = [seat(0), seat(1), seat(2)];
    expect(nextLivingSeat(0, seats)).toBe(1);
    expect(nextLivingSeat(1, seats)).toBe(2);
    expect(nextLivingSeat(2, seats)).toBe(0);
  });

  it("skips dead players", () => {
    const seats = [seat(0), seat(1, false), seat(2)];
    expect(nextLivingSeat(0, seats)).toBe(2);
    expect(nextLivingSeat(2, seats)).toBe(0);
  });

  it("skips disconnected players when a connected one exists [OPEN-5]", () => {
    const seats = [seat(0), seat(1, true, false), seat(2)];
    expect(nextLivingSeat(0, seats)).toBe(2);
  });

  it("falls back to disconnected-but-alive players when nobody else is connected", () => {
    const seats = [seat(0, true, false), seat(1, true, false)];
    expect(nextLivingSeat(0, seats)).toBe(1);
  });

  it("returns -1 when no other living seat exists", () => {
    expect(nextLivingSeat(0, [seat(0)])).toBe(-1);
    expect(nextLivingSeat(0, [seat(0), seat(1, false)])).toBe(-1);
  });

  it("livingSeats lists alive seats sorted", () => {
    expect(livingSeats([seat(4), seat(1), seat(2, false)])).toEqual([1, 4]);
  });
});
