/**
 * THE inviolable rule: the chamber sequence must never be serializable.
 * This test inspects the Colyseus schema definitions and fails the build
 * if anyone ever adds chamber data to the synced state.
 */
import { describe, expect, it } from "vitest";
import { GameState, PlayerState } from "@rr/shared/schema";

function syncedFields(klass: { _definition?: { schema?: Record<string, unknown> } }): string[] {
  return Object.keys(klass._definition?.schema ?? {});
}

describe("secret state never leaves the server", () => {
  it("GameState syncs only public fields — no chamber order", () => {
    const fields = syncedFields(GameState as never);
    expect(fields.length).toBeGreaterThan(0);
    for (const banned of ["chamber", "chamberPointer", "sequence", "rounds"]) {
      expect(fields).not.toContain(banned);
    }
    // counts are public by design
    expect(fields).toContain("liveCount");
    expect(fields).toContain("blankCount");
    expect(fields).toContain("shotsFired");
  });

  it("PlayerState has no hidden-info fields", () => {
    const fields = syncedFields(PlayerState as never);
    expect(fields).not.toContain("chamber");
    expect(fields).toContain("livesRemaining");
  });
});
