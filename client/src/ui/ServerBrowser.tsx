import { useEffect, useState } from "react";
import type { LobbyEntry } from "@rr/shared";
import { net } from "../net/NetClient";
import { useStore } from "../state/store";

export function ServerBrowser() {
  const { setScreen, setError } = useStore();
  const [rooms, setRooms] = useState<LobbyEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      try {
        const list = await net.listRooms();
        if (alive) {
          setRooms(list);
          setLoading(false);
        }
      } catch {
        if (alive) setLoading(false);
      }
    };
    refresh();
    const t = setInterval(refresh, 2000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  const join = async (roomId: string) => {
    setJoining(roomId);
    try {
      await net.join(roomId);
    } catch (err) {
      setError(`Could not join: ${(err as Error).message}`);
      setJoining(null);
    }
  };

  return (
    <div className="panel center-screen">
      <h2>Join a room</h2>
      <div className="room-list">
        {loading && <p className="muted">Looking for rooms…</p>}
        {!loading && rooms.length === 0 && (
          <p className="muted">No open rooms. Host one instead?</p>
        )}
        {rooms.map((r) => (
          <div key={r.roomId} className="room-entry">
            <div>
              <strong>{r.name}</strong>
              <span className="muted">
                {" "}
                {r.playerCount}/{r.maxPlayers}
              </span>
            </div>
            <button
              className="btn primary small"
              disabled={joining !== null || r.playerCount >= r.maxPlayers}
              onClick={() => join(r.roomId)}
            >
              {joining === r.roomId ? "Joining…" : "Join"}
            </button>
          </div>
        ))}
      </div>
      <button className="btn" onClick={() => setScreen("menu")}>
        Back
      </button>
    </div>
  );
}
