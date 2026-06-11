import { useEffect } from "react";
import { net } from "../net/NetClient";
import { playerBySeat, selfPlayer, useStore } from "../state/store";
import { voice } from "../audio/MeshVoiceService";

export function Controls() {
  const game = useStore((s) => s.game);
  const selfId = useStore((s) => s.selfId);
  const localAim = useStore((s) => s.localAim);
  const micMuted = useStore((s) => s.micMuted);
  const setMicMuted = useStore((s) => s.setMicMuted);
  const chatOpen = useStore((s) => s.chatOpen);
  const setChatOpen = useStore((s) => s.setChatOpen);
  const voiceReady = useStore((s) => s.voiceReady);

  const me = selfPlayer(game, selfId);
  const inGame = game && game.status !== "waiting";
  const myTurn = !!(game && me && game.status === "turn" && game.currentTurnSeat === me.seatIndex);
  const aimingSelf = me && localAim === me.seatIndex;
  const aimName = game
    ? aimingSelf
      ? "YOURSELF"
      : playerBySeat(game, localAim)?.displayName ?? "—"
    : "—";

  const toggleMic = () => {
    const next = !micMuted;
    setMicMuted(next);
    voice.setMuted(next);
    net.setMicActive(!next);
  };

  // desktop keyboard fallback
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT") return;
      if (e.key === "ArrowLeft") net.aim("left");
      if (e.key === "ArrowRight") net.aim("right");
      if (e.key === " " && myTurn) net.shoot();
      if (e.key.toLowerCase() === "p" && myTurn) net.pass();
      if (e.key.toLowerCase() === "t") setChatOpen(!chatOpen);
      if (e.key.toLowerCase() === "v" || e.key.toLowerCase() === "m") toggleMic();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!game) return null;

  return (
    <div className="controls">
      <div className="controls-left">
        <button className="btn ctl" disabled={!inGame} onClick={() => net.aim("left")}>
          ◀ Aim
        </button>
        <button className="btn ctl" disabled={!inGame} onClick={() => net.aim("right")}>
          Aim ▶
        </button>
        {inGame && <span className="aim-label">→ {aimName}</span>}
      </div>

      <div className="controls-right">
        <button className="btn ctl mic" data-on={!micMuted} onClick={toggleMic} title="toggle mic (V)">
          {voiceReady ? (micMuted ? "🔇 Mic off" : "🎙 Mic on") : "🎙 …"}
        </button>
        <button className="btn ctl" onClick={() => setChatOpen(!chatOpen)}>
          💬
        </button>
        <button className="btn ctl pass" disabled={!myTurn} onClick={() => net.pass()}>
          PASS
        </button>
        <button
          className="btn ctl shoot"
          disabled={!myTurn || localAim === -1}
          onClick={() => net.shoot()}
        >
          {aimingSelf ? "SHOOT SELF" : "SHOOT"}
        </button>
      </div>
    </div>
  );
}
