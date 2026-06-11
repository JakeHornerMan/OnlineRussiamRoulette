import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { selfPlayer, useStore } from "../state/store";
import { aimPoint, seatPosition, TABLE_CENTER } from "./seats";
import { occupiedSeats } from "./seats";

/**
 * First person, NO free look. The camera sits at the local player's seat and
 * slerps between discrete aim targets (other heads, self, or the table).
 */
export function CameraRig() {
  const camera = useThree((s) => s.camera);

  useFrame((_, dt) => {
    const { game, selfId, localAim } = useStore.getState();
    if (!game) return;
    const me = selfPlayer(game, selfId);
    if (!me) return;

    const occupied = occupiedSeats(game);
    const eye = seatPosition(me.seatIndex, occupied);
    camera.position.lerp(eye, 1 - Math.exp(-10 * dt));

    const aim = localAim !== -1 ? localAim : me.aimTargetSeat;
    const look =
      game.status === "waiting" || aim === -1
        ? TABLE_CENTER.clone()
        : aimPoint(me.seatIndex, aim, occupied);

    const m = new THREE.Matrix4().lookAt(camera.position, look, THREE.Object3D.DEFAULT_UP);
    const q = new THREE.Quaternion().setFromRotationMatrix(m);
    camera.quaternion.slerp(q, 1 - Math.exp(-7 * dt));
  });

  return null;
}
