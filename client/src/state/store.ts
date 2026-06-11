import { create } from "zustand";
import type { GameView, PlayerView } from "@rr/shared";
import { storage } from "../platform/storage";

export type Screen = "menu" | "browser" | "connecting" | "game";

export interface ChatEntry {
  fromSeat: number;
  text: string;
  ts: number;
}

/** Discrete server events surfaced to the scene/HUD for animations. */
export interface FxEvent {
  seq: number;
  type:
    | "chamberLoaded"
    | "spinStarted"
    | "spinResult"
    | "shot"
    | "pass"
    | "eliminated"
    | "roundEnded"
    | "matchEnded";
  payload: Record<string, unknown>;
  at: number;
}

interface RRStore {
  screen: Screen;
  displayName: string;
  game: GameView | null;
  selfId: string;
  roomId: string;
  /** local immediate aim (seat index; own seat = self) for snappy camera */
  localAim: number;
  chat: ChatEntry[];
  chatOpen: boolean;
  fx: FxEvent | null;
  speaking: Record<number, boolean>;
  micMuted: boolean;
  voiceReady: boolean;
  error: string | null;

  setScreen: (s: Screen) => void;
  setDisplayName: (n: string) => void;
  setGame: (g: GameView | null) => void;
  setSelf: (id: string, roomId: string) => void;
  setLocalAim: (seat: number) => void;
  pushChat: (e: ChatEntry) => void;
  setChatOpen: (open: boolean) => void;
  pushFx: (type: FxEvent["type"], payload: Record<string, unknown>) => void;
  setSpeaking: (seat: number, on: boolean) => void;
  setMicMuted: (m: boolean) => void;
  setVoiceReady: (v: boolean) => void;
  setError: (e: string | null) => void;
  reset: () => void;
}

let fxSeq = 0;

export const useStore = create<RRStore>((set) => ({
  screen: "menu",
  displayName: storage.get("rr_name") ?? "",
  game: null,
  selfId: "",
  roomId: "",
  localAim: -1,
  chat: [],
  chatOpen: false,
  fx: null,
  speaking: {},
  micMuted: true,
  voiceReady: false,
  error: null,

  setScreen: (screen) => set({ screen }),
  setDisplayName: (displayName) => {
    storage.set("rr_name", displayName);
    set({ displayName });
  },
  setGame: (game) => set({ game }),
  setSelf: (selfId, roomId) => set({ selfId, roomId }),
  setLocalAim: (localAim) => set({ localAim }),
  pushChat: (e) => set((s) => ({ chat: [...s.chat.slice(-99), e] })),
  setChatOpen: (chatOpen) => set({ chatOpen }),
  pushFx: (type, payload) => set({ fx: { seq: ++fxSeq, type, payload, at: Date.now() } }),
  setSpeaking: (seat, on) =>
    set((s) => (s.speaking[seat] === on ? s : { speaking: { ...s.speaking, [seat]: on } })),
  setMicMuted: (micMuted) => set({ micMuted }),
  setVoiceReady: (voiceReady) => set({ voiceReady }),
  setError: (error) => set({ error }),
  reset: () =>
    set({
      screen: "menu",
      game: null,
      selfId: "",
      roomId: "",
      localAim: -1,
      chat: [],
      chatOpen: false,
      fx: null,
      speaking: {},
      voiceReady: false,
      error: null,
    }),
}));

/** Convenience selectors */
export function selfPlayer(g: GameView | null, selfId: string): PlayerView | undefined {
  return g?.players.find((p) => p.id === selfId);
}

export function playerBySeat(g: GameView | null, seat: number): PlayerView | undefined {
  return g?.players.find((p) => p.seatIndex === seat);
}

export function livingSeatsOf(g: GameView | null): number[] {
  return (g?.players ?? [])
    .filter((p) => p.isAlive)
    .map((p) => p.seatIndex)
    .sort((a, b) => a - b);
}
