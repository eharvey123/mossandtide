import * as THREE from 'three';
import { mulberry32 } from './noise';
import { FOX_DEN_XZ, sampleHeight, TerrainSystem } from './terrain';

export class FoxDenLandmark {
  public readonly group = new THREE.Group();
  public readonly center: THREE.Vector3;
  public readonly nestPos: THREE.Vector3;

  private readonly interiorLight: THREE.PointLight;
  private readonly mushroomMats: THREE.MeshStandardMaterial[] = [];

  constructor(terrain: TerrainSystem) {
    const rand = mulberry32(90817);
    const cx = FOX_DEN_XZ.x;
    const cz = FOX_DEN_XZ.z;
    const floorY = sampleHeight(cx, cz);

    this.center = new THREE.Vector3(cx, floorY, cz);
    this.nestPos = new THREE.Vector3(cx - 0.4, floorY, cz - 1.8);

    const root = new THREE.Group();
    root.position.set(cx, floorY, cz);

    const earthMat = new THREE.MeshStandardMaterial({
      color: '#4f3f31',
      roughness: 0.96,
      flatShading: true,
    });
    const mossMat = new THREE.MeshStandardMaterial({
      color: '#3c6e42',
      roughness: 0.92,
      flatShading: true,
    });
    const rockMat = new THREE.MeshStandardMaterial({
      color: '#5a6469',
      roughness: 0.92,
      flatShading: true,
    });
    const barkMat = new THREE.MeshStandardMaterial({
      color: '#4e3929',
      roughness: 0.94,
      flatShading: true,
    });
    const leafNestMat = new THREE.MeshStandardMaterial({
      color: '#a86734',
      roughness: 0.9,
      flatShading: true,
    });
    const leafGoldMat = new THREE.MeshStandardMaterial({
      color: '#c98842',
      roughness: 0.88,
      flatShading: true,
    });

    // 1. Sculpted hollow mossy den walls & overarching dome (sealed everywhere except the South +Z hole entrance!)
    const wallCount = 16;
    const wallRadius = 7.4;
    for (let i = 0; i < wallCount; i++) {
      const t = i / (wallCount - 1);
      const angle = 0.22 * Math.PI + t * 1.56 * Math.PI; // skips south doorway cleanly
      const wx = Math.sin(angle) * wallRadius;
      const wz = Math.cos(angle) * wallRadius;

      // Outer rock/earth wall mass
      const wall = new THREE.Mesh(new THREE.DodecahedronGeometry(2.85, 0), i % 3 === 0 ? rockMat : earthMat);
      wall.position.set(wx, 1.55, wz);
      wall.scale.set(1.25, 1.15, 1.25);
      wall.rotation.set(rand() * 0.6, angle, rand() * 0.6);
      wall.castShadow = true;
      wall.receiveShadow = true;
      root.add(wall);

      // Thick emerald mossy cap hugging the outside and upper shoulder
      const mossCap = new THREE.Mesh(new THREE.DodecahedronGeometry(2.65, 0), mossMat);
      mossCap.position.set(wx * 1.04, 3.1, wz * 1.04);
      mossCap.scale.set(1.32, 0.58, 1.32);
      mossCap.rotation.set(0.2, angle, 0.15);
      mossCap.castShadow = true;
      mossCap.receiveShadow = true;
      root.add(mossCap);

      // Solid overlapping perimeter wall collider (walkable on top so fox can leap onto the mound, zero side gaps!)
      terrain.addCollider({
        x: cx + wx,
        z: cz + wz,
        radius: 2.55,
        baseY: floorY - 1.5,
        topY: floorY + 4.35,
        walkableTop: true,
      });
    }

    // 2. Solid Overarching Mossy Roof Dome (completely enclosed on top so the only way in is through the front hole!)
    const roofCount = 10;
    for (let i = 0; i < roofCount; i++) {
      const a = (i / roofCount) * Math.PI * 2;
      const isFront = Math.cos(a) > 0.65;
      const r = isFront ? 5.6 : 5.0;
      const rx = Math.sin(a) * r;
      const rz = Math.cos(a) * r;
      const ry = isFront ? 4.35 : 4.25;

      const roofChunk = new THREE.Mesh(new THREE.DodecahedronGeometry(2.75, 0), mossMat);
      roofChunk.position.set(rx, ry, rz);
      roofChunk.scale.set(1.48, 0.44, 1.48);
      roofChunk.rotation.set(0.2 * Math.cos(a), a, -0.2 * Math.sin(a));
      roofChunk.castShadow = true;
      roofChunk.receiveShadow = true;
      root.add(roofChunk);

      // Warm dark-earth underside ceiling lining
      const innerCeiling = new THREE.Mesh(new THREE.DodecahedronGeometry(2.2, 0), earthMat);
      innerCeiling.position.set(rx * 0.92, ry - 0.52, rz * 0.92);
      innerCeiling.scale.set(1.3, 0.42, 1.3);
      root.add(innerCeiling);
    }

    // Lush central mossy crown closing the top of the dome seamlessly
    const roofCrown = new THREE.Mesh(new THREE.DodecahedronGeometry(3.75, 0), mossMat);
    roofCrown.position.set(0, 4.6, -0.2);
    roofCrown.scale.set(1.38, 0.34, 1.38);
    roofCrown.castShadow = true;
    roofCrown.receiveShadow = true;
    root.add(roofCrown);

    const innerCrown = new THREE.Mesh(new THREE.DodecahedronGeometry(3.2, 0), earthMat);
    innerCrown.position.set(0, 4.05, -0.2);
    innerCrown.scale.set(1.3, 0.28, 1.3);
    root.add(innerCrown);

    // 3. Welcoming Root-Framed Burrow Entryway Arch on the South (+Z) side
    const archSegments = 7;
    for (let i = 0; i < archSegments; i++) {
      const t = i / (archSegments - 1);
      const a = t * Math.PI;
      const ax = Math.cos(a) * 3.8;
      const ay = 0.6 + Math.sin(a) * 3.55;
      const az = 7.45 + Math.sin(a) * 0.45;

      const knot = new THREE.Mesh(new THREE.DodecahedronGeometry(0.85, 0), barkMat);
      knot.position.set(ax, ay, az);
      knot.scale.set(1.15, 0.9, 1.25);
      knot.rotation.set(t * 1.1, i * 0.5, a - Math.PI / 2);
      knot.castShadow = true;
      root.add(knot);
    }

    // Solid entrance jamb colliders framing the open hole doorway cleanly
    for (const side of [-1, 1]) {
      terrain.addCollider({
        x: cx + side * 3.9,
        z: cz + 7.35,
        radius: 1.25,
        baseY: floorY - 1.0,
        topY: floorY + 4.15,
        walkableTop: true,
      });
    }

    // Gnarled guardian tree growing right atop the north-west roof of the Fox Den
    const treeGroup = new THREE.Group();
    treeGroup.position.set(-2.4, 4.8, -2.8);
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.88, 5.2, 7), barkMat);
    trunk.position.y = 2.4;
    trunk.rotation.z = 0.12;
    trunk.castShadow = true;
    treeGroup.add(trunk);

    // Rooftop trunk collider (only collides when the fox is up on the den roof, never inside the chamber below!)
    terrain.addCollider({
      x: cx - 2.4,
      z: cz - 2.8,
      radius: 0.78,
      baseY: floorY + 4.6,
      topY: floorY + 12.0,
      walkableTop: false,
    });

    const pineMat = new THREE.MeshStandardMaterial({
      color: '#254c38',
      roughness: 0.88,
      flatShading: true,
    });
    const tiers = [
      { r: 3.4, h: 4.0, y: 5.0 },
      { r: 2.6, h: 3.6, y: 7.4 },
      { r: 1.7, h: 3.0, y: 9.6 },
    ];
    for (const tier of tiers) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(tier.r, tier.h, 7), pineMat);
      cone.position.y = tier.y;
      cone.castShadow = true;
      treeGroup.add(cone);
    }
    root.add(treeGroup);

    // Twisting wooden roots draping down the doorway pillars
    for (const side of [-1, 1]) {
      const rootLog = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.42, 4.6, 6), barkMat);
      rootLog.position.set(side * 4.2, 1.85, 6.9);
      rootLog.rotation.set(0.32, 0, side * -0.28);
      rootLog.castShadow = true;
      root.add(rootLog);
    }

    // 4. Cozy Leaf & Fern Nest Bed inside the burrow
    const nestBase = new THREE.Mesh(new THREE.CylinderGeometry(2.35, 2.75, 0.24, 12), leafNestMat);
    nestBase.position.set(-0.4, 0.1, -1.8);
    nestBase.receiveShadow = true;
    root.add(nestBase);

    const nestInner = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 2.05, 0.16, 10), leafGoldMat);
    nestInner.position.set(-0.4, 0.18, -1.8);
    nestInner.receiveShadow = true;
    root.add(nestInner);

    // Small scattered autumn-gold leaves around the nest rim
    const leafGeo = new THREE.ConeGeometry(0.28, 0.08, 4);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + rand() * 0.25;
      const r = 1.65 + rand() * 0.9;
      const leaf = new THREE.Mesh(leafGeo, i % 2 === 0 ? leafGoldMat : leafNestMat);
      leaf.position.set(-0.4 + Math.cos(a) * r, 0.22, -1.8 + Math.sin(a) * r);
      leaf.rotation.set((rand() - 0.5) * 0.3, rand() * Math.PI, (rand() - 0.5) * 0.3);
      root.add(leaf);
    }

    // Cute fox keepsakes inside the den (bleached driftwood stick + glowing sea-glass pebbles)
    const stick = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.1, 1.35, 5),
      new THREE.MeshStandardMaterial({ color: '#bfb29c', roughness: 0.9, flatShading: true }),
    );
    stick.rotation.set(Math.PI / 2, 0, 0.6);
    stick.position.set(2.2, 0.12, -0.5);
    root.add(stick);

    const seaGlassMat = new THREE.MeshStandardMaterial({
      color: '#88f2de',
      emissive: '#45d1bd',
      emissiveIntensity: 0.85,
      roughness: 0.2,
      flatShading: true,
    });
    const pebbleSpots = [
      { x: 2.6, z: -1.4, s: 0.16 },
      { x: 2.9, z: -1.1, s: 0.12 },
      { x: 2.4, z: -1.7, s: 0.1 },
    ];
    for (const p of pebbleSpots) {
      const peb = new THREE.Mesh(new THREE.OctahedronGeometry(p.s, 0), seaGlassMat);
      peb.position.set(p.x, p.s * 0.7, p.z);
      peb.scale.set(1.2, 0.65, 1.0);
      root.add(peb);
    }

    // 5. Bioluminescent Warm Amber & Teal Lantern Mushrooms lining the interior & entrance
    const mushClusters = [
      { x: -3.5, z: 6.4, warm: true },  // Left of entrance
      { x: 3.6, z: 6.3, warm: true },   // Right of entrance
      { x: -4.4, z: 1.8, warm: true },  // Left interior wall
      { x: 4.5, z: 1.2, warm: false },  // Right interior wall
      { x: -3.1, z: -4.2, warm: true }, // Back-left near nest
      { x: 3.0, z: -3.8, warm: false }, // Back-right
    ];
    const stemMat = new THREE.MeshStandardMaterial({ color: '#ede4d3', roughness: 0.85, flatShading: true });
    for (const mc of mushClusters) {
      const capMat = new THREE.MeshStandardMaterial({
        color: mc.warm ? '#f7b96b' : '#7ef2d4',
        emissive: mc.warm ? '#ff9d42' : '#3ee0bd',
        emissiveIntensity: 1.45,
        roughness: 0.35,
        flatShading: true,
      });
      this.mushroomMats.push(capMat);

      for (let k = 0; k < 3; k++) {
        const s = 0.55 + k * 0.25;
        const ox = mc.x + (rand() - 0.5) * 0.8;
        const oz = mc.z + (rand() - 0.5) * 0.8;
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.06 * s, 0.09 * s, 0.38 * s, 5), stemMat);
        stem.position.set(ox, 0.19 * s, oz);
        const cap = new THREE.Mesh(new THREE.ConeGeometry(0.28 * s, 0.22 * s, 6), capMat);
        cap.position.set(ox, 0.42 * s, oz);
        root.add(stem, cap);
      }
    }

    // 6. Warm Cozy Hearth Glow inside the Fox Den
    this.interiorLight = new THREE.PointLight('#ffca84', 4.2, 22, 1.4);
    this.interiorLight.position.set(0, 2.7, -0.5);
    root.add(this.interiorLight);

    // Subtle entrance guide light so the burrow stands out warmly in the misty forest
    const entryLight = new THREE.PointLight('#ffd499', 1.6, 14, 1.6);
    entryLight.position.set(0, 1.8, 7.6);
    root.add(entryLight);

    this.group.add(root);
  }

  public update(time: number): void {
    // Gentle warm hearth-like breathing shimmer on den light & mushrooms
    this.interiorLight.intensity = 4.0 + Math.sin(time * 2.1) * 0.45 + Math.sin(time * 5.3) * 0.15;
    for (let i = 0; i < this.mushroomMats.length; i++) {
      this.mushroomMats[i].emissiveIntensity = 1.35 + Math.sin(time * 1.9 + i * 1.1) * 0.28;
    }
  }
}
