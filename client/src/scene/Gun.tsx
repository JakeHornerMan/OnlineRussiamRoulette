import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { assets } from "../assets/AssetProvider";
import { aimPoint, seatPosition, TABLE_CENTER } from "./seats";
import { playerBySeat, useStore } from "../state/store";

/**
 * The single shared revolver. On the table while waiting/loading, spins
 * during SPIN, then floats at the current holder's hand pointing at their
 * synced aim target. Muzzle flash on live shots.
 */
export function Gun({ occupied }: { occupied: number[] }) {
  const group = useRef<THREE.Group>(null);
  const flash = useRef<THREE.PointLight>(null);
  const gun = useMemo(() => assets.gun(), []);
  const spinVel = useRef(0);
  const lastFxSeq = useRef(0);
  const flashUntil = useRef(0);

  useFrame((state, dt) => {
    const g = group.current;
    if (!g) return;
    const { game, fx } = useStore.getState();
    if (!game) return;

    // consume new fx
    if (fx && fx.seq !== lastFxSeq.current) {
      lastFxSeq.current = fx.seq;
      if (fx.type === "spinStarted") spinVel.current = 18;
      if (fx.type === "shot" && fx.payload.result === "live") {
        flashUntil.current = state.clock.elapsedTime + 0.12;
      }
    }

    const holder = game.currentTurnSeat;
    let targetPos: THREE.Vector3;
    let lookAt: THREE.Vector3;

    if ((game.status === "turn" || game.status === "resolve") && holder !== -1) {
      const holderPos = seatPosition(holder, occupied);
      const holderView = playerBySeat(game, holder);
      lookAt = aimPoint(holder, holderView?.aimTargetSeat ?? -1, occupied);
      // hold the gun slightly in front of and below the holder's head, toward the target
      const dir = lookAt.clone().sub(holderPos).normalize();
      targetPos = holderPos.clone().add(dir.multiplyScalar(0.45)).add(new THREE.Vector3(0, -0.25, 0));
    } else {
      targetPos = TABLE_CENTER.clone().add(new THREE.Vector3(0, 0.06, 0));
      lookAt = targetPos.clone().add(new THREE.Vector3(1, 0, 0));
    }

    g.position.lerp(targetPos, 1 - Math.exp(-8 * dt));

    if (game.status === "spin") {
      // decelerating tabletop spin
      spinVel.current = Math.max(spinVel.current - dt * 6, 2);
      g.rotation.y += spinVel.current * dt;
      g.rotation.x = 0;
    } else {
      const m = new THREE.Matrix4().lookAt(g.position, lookAt, THREE.Object3D.DEFAULT_UP);
      const q = new THREE.Quaternion().setFromRotationMatrix(m);
      g.quaternion.slerp(q, 1 - Math.exp(-10 * dt));
    }

    // revolver cylinder always idles a little
    const cyl = gun.getObjectByName("cylinder");
    if (cyl) cyl.rotation.y += dt * (game.status === "spin" ? 30 : 0.5);

    if (flash.current) {
      flash.current.intensity = state.clock.elapsedTime < flashUntil.current ? 8 : 0;
    }
  });

  return (
    <group ref={group} position={TABLE_CENTER}>
      <primitive object={gun} />
      <pointLight ref={flash} color="#ffba5c" intensity={0} distance={6} position={[0, 0.05, 0.3]} />
    </group>
  );
}
