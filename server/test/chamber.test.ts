import { describe, expect, it } from "vitest";
import { generateChamber, countLive } from "../src/game/chamber";
import { gameConfig } from "@rr/shared";

describe("chamber generation", () => {
  it("always has CHAMBER_SIZE positions", () => {
    for (let i = 0; i < 200; i++) {
      expect(generateChamber()).toHaveLength(gameConfig.CHAMBER_SIZE);
    }
  });

  it("live count stays within LIVE_RANGE", () => {
    const [min, max] = gameConfig.LIVE_RANGE;
    for (let i = 0; i < 500; i++) {
      const live = countLive(generateChamber());
      expect(live).toBeGreaterThanOrEqual(min);
      expect(live).toBeLessThanOrEqual(max);
    }
  });

  it("supports the classic single-live configuration", () => {
    for (let i = 0; i < 100; i++) {
      expect(countLive(generateChamber(6, [1, 1]))).toBe(1);
    }
  });

  it("shuffles: live round is not always first", () => {
    let firstIsLive = 0;
    for (let i = 0; i < 300; i++) {
      if (generateChamber(6, [1, 1])[0]) firstIsLive++;
    }
    // ~1/6 expected; assert it's neither never nor always
    expect(firstIsLive).toBeGreaterThan(0);
    expect(firstIsLive).toBeLessThan(150);
  });

  it("is deterministic given a seeded rng", () => {
    const seq = [0.1, 0.9, 0.3, 0.7, 0.5, 0.2, 0.8];
    const mkRng = () => {
      let i = 0;
      return () => seq[i++ % seq.length];
    };
    expect(generateChamber(6, [1, 4], mkRng())).toEqual(generateChamber(6, [1, 4], mkRng()));
  });
});
