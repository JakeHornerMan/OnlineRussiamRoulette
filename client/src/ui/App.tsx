import { useStore } from "../state/store";
import { MainMenu } from "./MainMenu";
import { ServerBrowser } from "./ServerBrowser";
import { GameScene } from "../scene/GameScene";
import { HUD } from "./HUD";
import { Controls } from "./Controls";
import { Chat } from "./Chat";
import { net } from "../net/NetClient";
import { isNativeApp } from "../platform/native";

export function App() {
  const screen = useStore((s) => s.screen);
  const error = useStore((s) => s.error);

  return (
    <div className="app">
      {screen === "menu" && <MainMenu />}
      {screen === "browser" && <ServerBrowser />}
      {screen === "game" && (
        <>
          <GameScene />
          <HUD />
          <Controls />
          <Chat />
          <button className="btn leave" onClick={() => net.leave()}>
            Leave
          </button>
        </>
      )}
      {screen !== "game" && error && <div className="hud-toast">{error}</div>}
      {/* the native shells lock landscape at the OS level — no prompt needed */}
      {!isNativeApp && (
        <div className="rotate-prompt">
          <div>
            <div className="rotate-icon">📱↻</div>
            Rotate your device to landscape
          </div>
        </div>
      )}
    </div>
  );
}
