import { useState } from "react";
import { net } from "../net/NetClient";
import { useStore } from "../state/store";
import { ensureAudio } from "../audio/sfx";
import { isNativeApp } from "../platform/native";

export function MainMenu() {
  const { displayName, setDisplayName, setScreen, setError } = useStore();
  const [roomName, setRoomName] = useState("");
  const [busy, setBusy] = useState(false);
  const [testPlayers, setTestPlayers] = useState(4);

  const hostRoom = async () => {
    ensureAudio();
    setBusy(true);
    try {
      await net.host(roomName.trim() || `${displayName || "Someone"}'s room`);
    } catch (err) {
      setError(`Could not host: ${(err as Error).message}`);
      setBusy(false);
    }
  };

  const hostTestRoom = async () => {
    ensureAudio();
    setBusy(true);
    try {
      const players = Math.min(6, Math.max(2, testPlayers));
      await net.hostTest(`Test room (${players}p)`, players - 1);
    } catch (err) {
      setError(`Test room: ${(err as Error).message}`);
      setBusy(false);
    }
  };

  return (
    <div className="panel center-screen">
      <h1 className="title">RUSSIAN ROULETTE</h1>
      <p className="subtitle">2–6 players • 3 lives • don’t trust anyone</p>

      <label className="field">
        <span>Your name</span>
        <input
          value={displayName}
          maxLength={20}
          placeholder="Player"
          onChange={(e) => setDisplayName(e.target.value)}
        />
      </label>

      <label className="field">
        <span>Room name (for hosting)</span>
        <input
          value={roomName}
          maxLength={32}
          placeholder="Late night chamber"
          onChange={(e) => setRoomName(e.target.value)}
        />
      </label>

      <div className="row">
        <button className="btn primary" disabled={busy} onClick={hostRoom}>
          Host a room
        </button>
        <button
          className="btn"
          disabled={busy}
          onClick={() => {
            ensureAudio();
            setScreen("browser");
          }}
        >
          Join a room
        </button>
      </div>

      {/* [OPEN-2 in the mobile feature request]: dev tools stay out of store builds */}
      {!isNativeApp && (
      <div className="row" style={{ marginTop: 14, opacity: 0.75, alignItems: "flex-end" }}>
        <label className="field" style={{ margin: 0 }}>
          <span>Dev: players (you + bots)</span>
          <input
            type="number"
            min={2}
            max={6}
            value={testPlayers}
            onChange={(e) => setTestPlayers(Number(e.target.value) || 2)}
          />
        </label>
        <button className="btn" disabled={busy} onClick={hostTestRoom}>
          🤖 Host test room
        </button>
      </div>
      )}
    </div>
  );
}
