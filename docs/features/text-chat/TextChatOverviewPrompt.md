# Text Chat — Feature Overview (As Built)

> In-room text chat with server-side hygiene.
> Companion to `applicationOverviewPrompt.md` §5.7 and §7.3.

---

## 1. What the feature is

A collapsible chat overlay available the whole time you're in a room (waiting and in-game,
alive or dead). Messages are attributed by seat, timestamped by the server, and broadcast
to everyone in the room. No history persistence — chat lives and dies with your session.

## 2. The one design decision that matters

**All hygiene is server-side; the client is just a textbox.** The server sanitizes
(control characters stripped by code-point comparison — deliberately *not* a regex
character class, after a build incident where literal control bytes landed in source),
caps length (`CHAT_MAX_LENGTH` 200), and rate-limits per client (sliding window,
`CHAT_RATE_COUNT` 5 per `CHAT_RATE_WINDOW_MS` 5 s → `error` toast when exceeded). A
modified client gains nothing by bypassing UI limits.

## 3. Components and data flow

```
Chat.tsx (Enter) ─▶ MSG.chat {text} ─▶ GameRoom.handleChat
                                          ├─ sanitize → cap → rate-limit
                                          └─▶ broadcast EVT.chat {fromSeat, text, ts}
                                                  └─▶ NetClient → store.pushChat → Chat.tsx log
```

- **`client/src/ui/Chat.tsx`** — collapsible overlay (≤45 vw on phones), auto-scrolling
  log, Enter-to-send, seat → display-name resolution at render time.
- **`client/src/state/store.ts`** — `chat` array capped at the last 100 entries;
  `chatOpen` toggle (T key / chat button in `Controls`).
- **`server/src/rooms/GameRoom.ts` `handleChat` + `sanitizeText`** — the pipeline above;
  per-session timestamp log in `chatLog`, cleaned up on permanent leave.

## 4. Details worth knowing

- Attribution is by **seat**, not session id, on the wire — consistent with everything
  else player-facing, and meaningless to spoof since the server stamps it.
- The server timestamps (`ts`) so ordering is consistent for everyone.
- Dead and spectating players can chat; there is no dead-only channel (information games
  about the chamber don't apply — the dead know nothing the living don't).

## 5. Testing

No dedicated unit tests; the sanitizer and rate limit are exercised in any manual session.
If chat grows features, `sanitizeText` and the rate-limit window are the natural first
unit-test targets (pure-ish, no networking).

## 6. Extension points

- **Moderation** (profanity filter, mute-player) slots into `handleChat` server-side and a
  local seat-filter client-side.
- **Emotes/quick-chat** would be a new small intent reusing the same broadcast pattern —
  keep them discrete events, not state.
- **Persistence** is deliberately absent; if ever wanted, it's a server-side sink in
  `handleChat`, not a client concern.
