import { useEffect, useRef, useState } from "react";
import { net } from "../net/NetClient";
import { playerBySeat, useStore } from "../state/store";

export function Chat() {
  const chat = useStore((s) => s.chat);
  const chatOpen = useStore((s) => s.chatOpen);
  const setChatOpen = useStore((s) => s.setChatOpen);
  const game = useStore((s) => s.game);
  const [draft, setDraft] = useState("");
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [chat, chatOpen]);

  if (!chatOpen) return null;

  const submit = () => {
    const text = draft.trim();
    if (text) net.chat(text);
    setDraft("");
  };

  return (
    <div className="chat">
      <div className="chat-head">
        <span>Chat</span>
        <button className="btn small" onClick={() => setChatOpen(false)}>
          ✕
        </button>
      </div>
      <div className="chat-log" ref={logRef}>
        {chat.map((m, i) => (
          <div key={i} className="chat-msg">
            <strong>{playerBySeat(game, m.fromSeat)?.displayName ?? `Seat ${m.fromSeat}`}:</strong>{" "}
            {m.text}
          </div>
        ))}
      </div>
      <div className="chat-input">
        <input
          value={draft}
          maxLength={200}
          placeholder="Say something…"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && submit()}
        />
        <button className="btn small primary" onClick={submit}>
          Send
        </button>
      </div>
    </div>
  );
}
