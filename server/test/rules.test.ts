import { describe, expect, it } from "vitest";
import { resolveAction } from "../src/game/rules";
import { gameConfig } from "@rr/shared";

const chamber = [false, true, false, true, false, false]; // blanks at 0,2,4,5; live at 1,3

describe("rules engine", () => {
  it("shootOther on a blank: consumed, no damage signal, standard cash", () => {
    const o = resolveAction({ kind: "shootOther", chamber, shotsFired: 0 });
    expect(o).toEqual({
      consumed: true,
      result: "blank",
      cashAwarded: gameConfig.CASH_SHOOT_OTHER,
    });
  });

  it("shootOther on a live round: result is live", () => {
    const o = resolveAction({ kind: "shootOther", chamber, shotsFired: 1 });
    expect(o.result).toBe("live");
    expect(o.consumed).toBe(true);
  });

  it("shootSelf earns more cash than shootOther", () => {
    const self = resolveAction({ kind: "shootSelf", chamber, shotsFired: 0 });
    const other = resolveAction({ kind: "shootOther", chamber, shotsFired: 0 });
    expect(self.cashAwarded).toBe(gameConfig.CASH_SHOOT_SELF);
    expect(self.cashAwarded).toBeGreaterThan(other.cashAwarded);
  });

  it("shootSelf reads the same chamber position as any shot", () => {
    expect(resolveAction({ kind: "shootSelf", chamber, shotsFired: 3 }).result).toBe("live");
    expect(resolveAction({ kind: "shootSelf", chamber, shotsFired: 4 }).result).toBe("blank");
  });

  it("pass consumes nothing and earns nothing [OPEN-3]", () => {
    const o = resolveAction({ kind: "pass", chamber, shotsFired: 2 });
    expect(o).toEqual({ consumed: false, result: null, cashAwarded: 0 });
  });

  it("throws when the chamber is exhausted (room must end the round first)", () => {
    expect(() =>
      resolveAction({ kind: "shootOther", chamber, shotsFired: chamber.length }),
    ).toThrow();
  });
});
