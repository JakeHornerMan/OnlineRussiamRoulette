import { describe, expect, it } from "vitest";
import { aimCycle, nextAimTarget } from "@rr/shared";

describe("aim cycling (shared client/server)", () => {
  it("cycle = other living seats clockwise from self, then SELF last", () => {
    expect(aimCycle(2, [0, 1, 2, 4, 5])).toEqual([4, 5, 0, 1, 2]);
  });

  it("right steps forward and wraps through self", () => {
    const living = [0, 1, 2];
    expect(nextAimTarget(-1, "right", 0, living)).toBe(1); // first target
    expect(nextAimTarget(1, "right", 0, living)).toBe(2);
    expect(nextAimTarget(2, "right", 0, living)).toBe(0); // self
    expect(nextAimTarget(0, "right", 0, living)).toBe(1); // wraps
  });

  it("left steps backward", () => {
    const living = [0, 1, 2];
    expect(nextAimTarget(1, "left", 0, living)).toBe(0); // self (wrap back)
    expect(nextAimTarget(0, "left", 0, living)).toBe(2);
  });

  it("skips dead players (they're simply absent from livingSeats)", () => {
    const living = [0, 2]; // seat 1 died
    expect(nextAimTarget(-1, "right", 0, living)).toBe(2);
    expect(nextAimTarget(2, "right", 0, living)).toBe(0);
  });

  it("degenerates to self when alone", () => {
    expect(nextAimTarget(-1, "right", 3, [3])).toBe(3);
  });
});
