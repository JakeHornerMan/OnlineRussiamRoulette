/**
 * The server browser is backed by Colyseus' built-in matchmaking:
 *  - realtime: the built-in LobbyRoom registered in index.ts ("lobby")
 *  - polling: client.getAvailableRooms("game")
 * Both only list unlocked rooms; GameRoom locks itself on start, so only
 * "waiting" rooms are joinable — exactly the product rule.
 */
export { LobbyRoom } from "colyseus";
