/**
 * Pure rules engine: given the secret chamber + an action, produce a
 * deterministic outcome. No room/network/state-machine concerns here.
 */
import { gameConfig, type ShotResult } from "@rr/shared";

export type ActionKind = "shootSelf" | "shootOther" | "pass";

export interface ResolveInput {
  kind: ActionKind;
  chamber: readonly boolean[];
  shotsFired: number; // index of the next chamber position
}

export interface ResolveOutcome {
  /** Did this action consume a chamber position? [OPEN-3]: pass does not. */
  consumed: boolean;
  result: ShotResult | null; // null for pass
  cashAwarded: number;
}

export function resolveAction(input: ResolveInput): ResolveOutcome {
  if (input.kind === "pass") {
    return { consumed: false, result: null, cashAwarded: 0 };
  }
  if (input.shotsFired < 0 || input.shotsFired >= input.chamber.length) {
    throw new Error(`chamber exhausted: shotsFired=${input.shotsFired}`);
  }
  const live = input.chamber[input.shotsFired];
  return {
    consumed: true,
    result: live ? "live" : "blank",
    cashAwarded:
      input.kind === "shootSelf" ? gameConfig.CASH_SHOOT_SELF : gameConfig.CASH_SHOOT_OTHER,
  };
}
