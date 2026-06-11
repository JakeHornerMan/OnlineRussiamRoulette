/**
 * The art seam. MVP ships PrimitiveAssetProvider (everything generated in
 * code); a future GltfAssetProvider loads real .glb models without touching
 * any scene component.
 */
import * as THREE from "three";

export interface AssetProvider {
  room(): THREE.Object3D;
  table(): THREE.Object3D;
  gun(): THREE.Object3D;
  head(seat: number): THREE.Object3D;
  hands(seat: number): THREE.Object3D;
}

export const SEAT_COLORS = [
  "#e74c3c",
  "#3498db",
  "#2ecc71",
  "#f1c40f",
  "#9b59b6",
  "#e67e22",
] as const;

export function seatColor(seat: number): string {
  return SEAT_COLORS[((seat % SEAT_COLORS.length) + SEAT_COLORS.length) % SEAT_COLORS.length];
}

class PrimitiveAssetProvider implements AssetProvider {
  room(): THREE.Object3D {
    const group = new THREE.Group();
    const walls = new THREE.Mesh(
      new THREE.BoxGeometry(14, 6, 14),
      new THREE.MeshStandardMaterial({ color: "#15151a", side: THREE.BackSide, roughness: 1 }),
    );
    walls.position.y = 2.6;
    group.add(walls);
    return group;
  }

  table(): THREE.Object3D {
    const group = new THREE.Group();
    const top = new THREE.Mesh(
      new THREE.CylinderGeometry(1.5, 1.5, 0.1, 24),
      new THREE.MeshStandardMaterial({ color: "#3a2a1a", roughness: 0.8 }),
    );
    top.position.y = 0.95;
    const leg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.15, 0.25, 0.95, 12),
      new THREE.MeshStandardMaterial({ color: "#241a10", roughness: 1 }),
    );
    leg.position.y = 0.47;
    group.add(top, leg);
    return group;
  }

  gun(): THREE.Object3D {
    const group = new THREE.Group();
    const metal = new THREE.MeshStandardMaterial({
      color: "#9aa0a8",
      metalness: 0.8,
      roughness: 0.35,
    });
    const dark = new THREE.MeshStandardMaterial({ color: "#2b2017", roughness: 0.9 });

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.28, 10), metal);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.045, 0.17);

    const cylinder = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.09, 6), metal);
    cylinder.rotation.x = Math.PI / 2;
    cylinder.position.set(0, 0.04, 0.02);
    cylinder.name = "cylinder"; // spun during the SPIN phase

    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.05, 0.16), metal);
    frame.position.set(0, 0.075, 0.05);

    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.12, 0.05), dark);
    grip.rotation.x = -0.35;
    grip.position.set(0, -0.04, -0.05);

    group.add(barrel, cylinder, frame, grip);
    // gun "forward" (muzzle) is +Z
    return group;
  }

  head(seat: number): THREE.Object3D {
    const group = new THREE.Group();
    const color = seatColor(seat);
    const skull = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 24, 18),
      new THREE.MeshStandardMaterial({ color, roughness: 0.6 }),
    );
    skull.name = "skull";
    const eyeMat = new THREE.MeshStandardMaterial({ color: "#111" });
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), eyeMat);
      // eyes on +Z so the head visibly "faces" its aim target
      eye.position.set(side * 0.08, 0.05, 0.19);
      group.add(eye);
    }
    group.add(skull);
    return group;
  }

  hands(seat: number): THREE.Object3D {
    const group = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: seatColor(seat), roughness: 0.7 });
    for (const side of [-1, 1]) {
      const hand = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.06, 0.12), mat);
      hand.position.set(side * 0.28, -0.45, 0.25);
      group.add(hand);
    }
    return group;
  }
}

export const assets: AssetProvider = new PrimitiveAssetProvider();

/** Canvas-texture name tag sprite (no font/asset dependencies). */
export function makeNameSprite(name: string): THREE.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 64;
  const g = canvas.getContext("2d")!;
  g.fillStyle = "rgba(0,0,0,0.55)";
  g.roundRect(0, 0, 256, 64, 16);
  g.fill();
  g.font = "bold 30px system-ui, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = "#fff";
  g.fillText(name.slice(0, 14), 128, 34);
  const tex = new THREE.CanvasTexture(canvas);
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }),
  );
  sprite.scale.set(0.9, 0.225, 1);
  return sprite;
}
