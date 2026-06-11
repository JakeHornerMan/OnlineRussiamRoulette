import { useEffect, useState } from "react";
import { gameConfig } from "@rr/shared";
import { net } from "../net/NetClient";
import { playerBySeat, selfPlayer, useStore } from "../state/store";

export function HUD() {
  const game = useStore((s) => s.game);
  const selfId = useStore((s) => s.selfId);
  const fx = useStore((s) => s.fx);
  const error = useStore((s) => s.error);
  const [banner, setBanner] = useState<string | null>(null);

  // discrete events → transient center banners
  useEffect(() => {
    if (!fx || !game) return;
    const nameOf = (seat: unknown) =>
      playerBySeat(game, Number(seat))?.displayName ?? `Seat ${seat}`;
    let text: string | null = null;
    switch (fx.type) {
      case "chamberLoaded":
        text = `LOADED: ${fx.payload.liveCount} LIVE • ${fx.payload.blankCount} BLANK`;
        break;
      case "spinStarted":
        text = "SPINNING…";
        break;
      case "spinResult":
        text = `${nameOf(fx.payload.seatIndex)} GOES FIRST`;
        break;
      case "shot": {
        const live = fx.payload.result === "live";
        text = `${nameOf(fx.payload.shooterSeat)} → ${nameOf(fx.payload.targetSeat)}: ${
          live ? "💥 LIVE" : "click… blank"
        }`;
        break;
      }
      case "pass":
        text = `${nameOf(fx.payload.seatIndex)} passes`;
        break;
      case "eliminated":
        text = `☠ ${nameOf(fx.payload.seatIndex)} IS OUT`;
        break;
      case "roundEnded":
        text = "CHAMBER EMPTY — RELOADING";
        break;
      case "matchEnded": {
        const w = Number(fx.payload.winnerSeat);
        text = w === -1 ? "NOBODY SURVIVED" : `🏆 ${nameOf(w)} WINS`;
        break;
      }
    }
    setBanner(text);
    const t = setTimeout(() => setBanner(null), 2600);
    return () => clearTimeout(t);
  }, [fx, game]);

  if (!game) return null;
  const me = selfPlayer(game, selfId);
  const isHost = game.hostId === selfId;
  const waiting = game.status === "waiting";
  const myTurn = game.status === "turn" && me?.seatIndex === game.currentTurnSeat;

  return (
    <>
      {/* top bar */}
      <div className="hud-top">
        {waiting ? (
          <span>
            WAITING FOR PLAYERS — {game.players.length}/{game.maxPlayers}
          </span>
        ) : (
          <span>
            ROUND {game.roundNumber} • {game.liveCount} LIVE / {game.blankCount} BLANK • FIRED{" "}
            {game.shotsFired}/{game.chamberSize}
          </span>
        )}
      </div>

      {/* players strip */}
      <div className="hud-players">
        {game.players.map((p) => {
          const speaking = useStore.getState().speaking[p.seatIndex];
          return (
            <div
              key={p.id}
              className={[
                "player-chip",
                p.seatIndex === game.currentTurnSeat ? "active" : "",
                !p.isAlive ? "dead" : "",
                !p.connected ? "away" : "",
              ].join(" ")}
            >
              <span className="chip-name">
                {speaking ? "🎙 " : ""}
                {p.displayName}
                {p.id === selfId ? " (you)" : ""}
                {p.id === game.hostId ? " ★" : ""}
              </span>
              <span className="chip-stats">
                {p.isAlive ? "❤".repeat(p.livesRemaining) : "☠"} ${p.currency}
              </span>
            </div>
          );
        })}
      </div>

      {/* center banner */}
      {banner && <div className="hud-banner">{banner}</div>}
      {myTurn && !banner && <div className="hud-banner subtle">YOUR TURN</div>}
      {error && <div className="hud-toast">{error}</div>}

      {/* waiting room: start button */}
      {waiting && (
        <div className="hud-center-stack">
          {isHost ? (
            <button
              className="btn primary big"
              disabled={game.players.length < gameConfig.MIN_PLAYERS}
              onClick={() => net.startGame()}
            >
              {game.players.length < gameConfig.MIN_PLAYERS
                ? `Need ${gameConfig.MIN_PLAYERS - game.players.length} more player(s)`
                : "START GAME"}
            </button>
          ) : (
            <p className="muted backdrop">Waiting for the host to start…</p>
          )}
        </div>
      )}
    </>
  );
}
