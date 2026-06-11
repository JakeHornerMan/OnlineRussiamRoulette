/**
 * Native shell (Capacitor) integration. The same dist bundle runs on web, iOS,
 * and Android; everything here no-ops on the web so game code stays
 * platform-free — components ask `isNativeApp` or call these helpers, never
 * Capacitor APIs directly.
 */
import { Capacitor } from "@capacitor/core";
import { Haptics, ImpactStyle } from "@capacitor/haptics";
import { StatusBar } from "@capacitor/status-bar";
import { KeepAwake } from "@capacitor-community/keep-awake";
import { useStore } from "../state/store";

export const isNativeApp = Capacitor.isNativePlatform();

/** Call once at startup. Hides the status bar and keeps the screen awake in-game. */
export function initNativeShell(): void {
  if (!isNativeApp) return;

  StatusBar.hide().catch(() => undefined);

  // keep the screen on while at the table; release it on the menus
  let awake = false;
  const apply = (screen: string) => {
    const want = screen === "game";
    if (want === awake) return;
    awake = want;
    (want ? KeepAwake.keepAwake() : KeepAwake.allowSleep()).catch(() => undefined);
  };
  apply(useStore.getState().screen);
  useStore.subscribe((s) => apply(s.screen));
}

/** Gunshot/elimination feedback. No-op on web. */
export function hapticShot(result: "live" | "blank"): void {
  if (!isNativeApp) return;
  Haptics.impact({ style: result === "live" ? ImpactStyle.Heavy : ImpactStyle.Light }).catch(
    () => undefined,
  );
}
