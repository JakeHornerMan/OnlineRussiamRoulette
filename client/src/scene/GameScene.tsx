import { Canvas } from "@react-three/fiber";
import { useMemo } from "react";
import { assets } from "../assets/AssetProvider";
import { useStore } from "../state/store";
import { occupiedSeats } from "./seats";
import { PlayerAvatar } from "./PlayerAvatar";
import { Gun } from "./Gun";
import { CameraRig } from "./CameraRig";

export function GameScene() {
  const game = useStore((s) => s.game);
  const selfId = useStore((s) => s.selfId);

  const room = useMemo(() => assets.room(), []);
  const table = useMemo(() => assets.table(), []);

  const occupied = occupiedSeats(game);
  const others = (game?.players ?? []).filter((p) => p.id !== selfId);

  return (
    <Canvas
      dpr={[1, 2]}
      camera={{ fov: 65, near: 0.05, far: 50, position: [0, 1.35, 2.6] }}
      gl={{ antialias: true, powerPreference: "low-power" }}
      style={{ position: "absolute", inset: 0 }}
    >
      <color attach="background" args={["#070709"]} />
      <ambientLight intensity={0.25} />
      {/* one moody spotlight over the table — the dark room */}
      <spotLight
        position={[0, 4.6, 0]}
        angle={0.75}
        penumbra={0.6}
        intensity={40}
        color="#ffe7c4"
        castShadow={false}
      />
      <primitive object={room} />
      <primitive object={table} />
      {others.map((p) => (
        <PlayerAvatar key={p.id} player={p} occupied={occupied} />
      ))}
      <Gun occupied={occupied} />
      <CameraRig />
    </Canvas>
  );
}
