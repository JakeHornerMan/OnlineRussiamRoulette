import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { PlayerView } from "@rr/shared";
import { assets, makeNameSprite } from "../assets/AssetProvider";
import { aimPoint, seatPosition } from "./seats";
import { useStore } from "../state/store";

interface Props {
  player: PlayerView;
  occupied: number[];
}

/** Floating head + hands for a remote player. Orients toward their synced aim target. */
export function PlayerAvatar({ player, occupied }: Props) {
  const group = useRef<THREE.Group>(null);
  const speaking = useStore((s) => s.speaking[player.seatIndex] ?? false);

  const head = useMemo(() => assets.head(player.seatIndex), [player.seatIndex]);
  const hands = useMemo(() => assets.hands(player.seatIndex), [player.seatIndex]);
  const nameTag = useMemo(() => makeNameSprite(player.displayName), [player.displayName]);

  const pos = seatPosition(player.seatIndex, occupied);

  useFrame((_, dt) => {
    const g = group.current;
    if (!g) return;

    // dead players sink to the floor and fade dark
    const targetY = player.isAlive ? pos.y : 0.25;
    g.position.set(pos.x, THREE.MathUtils.damp(g.position.y, targetY, 4, dt), pos.z);

    // face the synced aim target (table when idle)
    const look = aimPoint(player.seatIndex, player.aimTargetSeat, occupied);
    const m = new THREE.Matrix4().lookAt(g.position, look, THREE.Object3D.DEFAULT_UP);
    const q = new THREE.Quaternion().setFromRotationMatrix(m);
    g.quaternion.slerp(q, 1 - Math.exp(-6 * dt));

    // speaking pulse + death tint
    const skull = head.getObjectByName("skull") as THREE.Mesh | undefined;
    if (skull) {
      const mat = skull.material as THREE.MeshStandardMaterial;
      mat.emissive.set(speaking ? "#2a6" : "#000");
      const target = player.isAlive ? (player.connected ? 1 : 0.5) : 0.25;
      mat.color.multiplyScalar(1); // keep base color; tint via opacity-ish darkening below
      mat.opacity = target;
      mat.transparent = target < 1;
      const s = speaking ? 1.06 : 1;
      skull.scale.setScalar(THREE.MathUtils.damp(skull.scale.x, s, 8, dt));
    }
  });

  return (
    <group ref={group} position={pos}>
      <primitive object={head} />
      <primitive object={hands} />
      <primitive object={nameTag} position={[0, 0.45, 0]} />
    </group>
  );
}
