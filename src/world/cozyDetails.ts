import * as THREE from 'three';
import { FoxController, FoxStepCallbacks } from '../player/fox';
import { clamp, lerp, mulberry32 } from './noise';
import { FOX_DEN_ENTRANCE_XZ, FOX_DEN_XZ, sampleHeight } from './terrain';

// ---------------------------------------------------------------------------
// BUTTERFLIES
// ---------------------------------------------------------------------------
interface ButterflyAgent {
  root: THREE.Group;
  leftWing: THREE.Mesh;
  rightWing: THREE.Mesh;
  home: THREE.Vector3;
  pos: THREE.Vector3;
  heading: number;
  phase: number;
  orbitRadius: number;
  orbitSpeed: number;
  altitude: number;
  state: 'flutter' | 'approach' | 'perched';
}

// ---------------------------------------------------------------------------
// AUTUMN LEAF PILES
// ---------------------------------------------------------------------------
interface LeafPile {
  pos: THREE.Vector3;
  cooldown: number;
  mound: THREE.Group;
}

interface SwirlingLeaf {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotSpeed: THREE.Vector3;
  swirlCenter: THREE.Vector3;
  age: number;
  maxAge: number;
}

// ---------------------------------------------------------------------------
// DIGGABLE & CARRYABLE DEN TREASURES
// ---------------------------------------------------------------------------
export type TreasureState = 'buried' | 'carried' | 'dropped' | 'placed';

export interface TreasureItem {
  id: number;
  name: string;
  kind: 'seaglass' | 'shell' | 'pinecone' | 'amber' | 'bell' | 'sanddollar' | 'feather' | 'coral';
  state: TreasureState;
  pos: THREE.Vector3;
  denSlotOffset: THREE.Vector3;
  mesh: THREE.Group;
  mound: THREE.Group;
  sparkle: THREE.Points;
}

export interface CozyInteractResult {
  action: 'digging' | 'pickup' | 'drop' | 'placed' | 'none';
  treasureName?: string;
  placedCount?: number;
  totalCount?: number;
}

export class CozyDetailsSystem {
  public readonly group = new THREE.Group();

  private readonly butterflies: ButterflyAgent[] = [];
  private perchedButterfly: ButterflyAgent | null = null;

  private readonly leafPiles: LeafPile[] = [];
  private readonly swirlingLeaves: SwirlingLeaf[] = [];
  private readonly leafGeo = new THREE.PlaneGeometry(0.24, 0.16);
  private readonly leafColors = ['#d95c26', '#e68c2e', '#f0ba43', '#b83c24', '#c96f2e'];
  private readonly leafMats: THREE.MeshStandardMaterial[];

  public readonly treasures: TreasureItem[] = [];
  private carriedTreasure: TreasureItem | null = null;
  private readonly nosePosTemp = new THREE.Vector3();

  constructor() {
    const rand = mulberry32(55281);

    this.leafMats = this.leafColors.map(
      (hex) =>
        new THREE.MeshStandardMaterial({
          color: hex,
          roughness: 0.85,
          side: THREE.DoubleSide,
          flatShading: true,
        }),
    );

    this.buildButterflies(rand);
    this.buildLeafPiles(rand);
    this.buildTreasures();
  }

  // ---------------------------------------------------------------------------
  // 1. COASTAL BUTTERFLIES
  // ---------------------------------------------------------------------------
  private buildButterflies(rand: () => number): void {
    const palettes = ['#ffd266', '#9cd8ff', '#ff9e7d', '#c9ffe4', '#f7b2e6'];
    const wingGeo = new THREE.BufferGeometry();
    // Stylized double-lobed butterfly wing silhouette
    wingGeo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [
          0, 0, 0,
          0.16, 0.04, 0.11,
          0.19, 0.02, -0.02,

          0, 0, 0,
          0.14, 0.01, -0.03,
          0.11, -0.02, -0.12,
        ],
        3,
      ),
    );
    wingGeo.computeVertexNormals();

    const bodyMat = new THREE.MeshStandardMaterial({ color: '#2b2421', roughness: 0.8 });

    const spots = [
      // Driftwood Cove sunny upper beach & shrine meadow
      { x: -66, z: 78 },
      { x: -58, z: 68 },
      { x: -50, z: 60 },
      { x: -46, z: 50 },
      // Fox Den sunny clearing!
      { x: FOX_DEN_ENTRANCE_XZ.x - 4, z: FOX_DEN_ENTRANCE_XZ.z + 5 },
      { x: FOX_DEN_ENTRANCE_XZ.x + 4, z: FOX_DEN_ENTRANCE_XZ.z + 4 },
      { x: FOX_DEN_ENTRANCE_XZ.x, z: FOX_DEN_ENTRANCE_XZ.z + 9 },
      // Mossy Canopy sunlit pockets
      { x: -44, z: -12 },
      { x: -56, z: -44 },
      { x: -24, z: -30 },
      { x: -12, z: 6 },
      { x: 10, z: 24 },
      { x: 16, z: 54 },
      // Sea Stack Overlook windswept wildflowers
      { x: 64, z: -4 },
      { x: 82, z: -16 },
      { x: 92, z: -20 },
      { x: 46, z: 14 },
      { x: 26, z: -26 },
    ];

    spots.forEach((s, idx) => {
      const y = sampleHeight(s.x, s.z);
      if (y < 2.5) return;

      const wingMat = new THREE.MeshStandardMaterial({
        color: palettes[idx % palettes.length],
        emissive: palettes[idx % palettes.length],
        emissiveIntensity: 0.22,
        side: THREE.DoubleSide,
        roughness: 0.6,
        flatShading: true,
      });

      const root = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.14, 4), bodyMat);
      body.rotation.x = Math.PI / 2;
      root.add(body);

      const leftWing = new THREE.Mesh(wingGeo, wingMat);
      const rightWing = new THREE.Mesh(wingGeo, wingMat);
      rightWing.scale.x = -1;
      root.add(leftWing, rightWing);

      const home = new THREE.Vector3(s.x, y + 1.3 + rand() * 0.9, s.z);
      root.position.copy(home);
      this.group.add(root);

      this.butterflies.push({
        root,
        leftWing,
        rightWing,
        home,
        pos: home.clone(),
        heading: rand() * Math.PI * 2,
        phase: rand() * Math.PI * 2,
        orbitRadius: 2.2 + rand() * 3.8,
        orbitSpeed: 0.45 + rand() * 0.35,
        altitude: 1.15 + rand() * 1.1,
        state: 'flutter',
      });
    });
  }

  // ---------------------------------------------------------------------------
  // 2. AUTUMN LEAF PILES
  // ---------------------------------------------------------------------------
  private buildLeafPiles(rand: () => number): void {
    const spots = [
      // Right along Driftwood Cove -> Shrine 1 -> Fox Den path!
      { x: -60, z: 72 },
      { x: -48, z: 54 },
      { x: -38, z: 38 },
      { x: FOX_DEN_ENTRANCE_XZ.x - 5.2, z: FOX_DEN_ENTRANCE_XZ.z + 5.5 },
      { x: FOX_DEN_ENTRANCE_XZ.x + 5.0, z: FOX_DEN_ENTRANCE_XZ.z + 6.0 },
      // Mossy Canopy & Central Trails
      { x: -42, z: 2 },
      { x: -50, z: -24 },
      { x: -36, z: -38 },
      { x: -60, z: -48 },
      { x: -18, z: -20 },
      { x: 4, z: -4 },
      { x: 24, z: 10 },
      { x: 14, z: 42 },
      { x: -12, z: 52 },
      // Overlook Approach
      { x: 56, z: 2 },
      { x: 76, z: -12 },
    ];

    for (const s of spots) {
      const y = sampleHeight(s.x, s.z);
      if (y < 2.8) continue;

      const mound = new THREE.Group();
      mound.position.set(s.x, y, s.z);

      // Soft sculpted base cushion of crisp autumn leaves
      const cushion = new THREE.Mesh(
        new THREE.DodecahedronGeometry(1.15, 0),
        this.leafMats[Math.floor(rand() * this.leafMats.length)],
      );
      cushion.scale.set(1.25, 0.24, 1.18);
      cushion.position.y = 0.08;
      cushion.receiveShadow = true;
      mound.add(cushion);

      // Scattered individual angled leaf planes on & around the pile
      for (let i = 0; i < 16; i++) {
        const a = rand() * Math.PI * 2;
        const r = Math.sqrt(rand()) * 1.45;
        const mat = this.leafMats[i % this.leafMats.length];
        const leaf = new THREE.Mesh(this.leafGeo, mat);
        leaf.position.set(Math.cos(a) * r, 0.08 + (1 - r / 1.6) * 0.2 + rand() * 0.06, Math.sin(a) * r);
        leaf.rotation.set(-Math.PI / 2 + (rand() - 0.5) * 0.5, rand() * Math.PI * 2, (rand() - 0.5) * 0.5);
        leaf.scale.setScalar(0.85 + rand() * 0.55);
        mound.add(leaf);
      }

      this.group.add(mound);
      this.leafPiles.push({
        pos: new THREE.Vector3(s.x, y, s.z),
        cooldown: 0,
        mound,
      });
    }
  }

  private spawnLeafVortex(center: THREE.Vector3, bigPounce: boolean): void {
    const count = bigPounce ? 28 : 15;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const r = 0.25 + Math.random() * 1.1;
      const mat = this.leafMats[i % this.leafMats.length];
      const mesh = new THREE.Mesh(this.leafGeo, mat);
      mesh.position.set(center.x + Math.cos(a) * r, center.y + 0.25 + Math.random() * 0.3, center.z + Math.sin(a) * r);
      mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      mesh.scale.setScalar(0.9 + Math.random() * 0.55);
      this.group.add(mesh);

      const speed = bigPounce ? 3.8 + Math.random() * 2.4 : 2.2 + Math.random() * 1.5;
      const up = bigPounce ? 4.8 + Math.random() * 3.0 : 2.8 + Math.random() * 1.8;
      this.swirlingLeaves.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(a) * speed, up, Math.sin(a) * speed),
        rotSpeed: new THREE.Vector3(
          (Math.random() - 0.5) * 10,
          (Math.random() - 0.5) * 10,
          (Math.random() - 0.5) * 10,
        ),
        swirlCenter: center.clone(),
        age: 0,
        maxAge: bigPounce ? 2.1 + Math.random() * 0.8 : 1.5 + Math.random() * 0.6,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 3. DIGGABLE & CARRYABLE COASTAL TREASURES FOR THE FOX DEN
  // ---------------------------------------------------------------------------
  private createTreasureMesh(kind: TreasureItem['kind']): THREE.Group {
    const g = new THREE.Group();

    switch (kind) {
      case 'seaglass': {
        const mat = new THREE.MeshStandardMaterial({
          color: '#7ef7e6',
          emissive: '#3cdcc6',
          emissiveIntensity: 0.9,
          roughness: 0.18,
          flatShading: true,
        });
        const a = new THREE.Mesh(new THREE.OctahedronGeometry(0.15, 0), mat);
        a.scale.set(0.8, 1.35, 0.8);
        const b = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), mat);
        b.position.set(0.1, -0.03, 0.04);
        b.rotation.z = -0.5;
        g.add(a, b);
        break;
      }
      case 'shell': {
        const mat = new THREE.MeshStandardMaterial({
          color: '#f7d6c1',
          emissive: '#d69772',
          emissiveIntensity: 0.35,
          roughness: 0.45,
          flatShading: true,
        });
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.32, 6), mat);
        cone.rotation.z = Math.PI / 2;
        const whorl = new THREE.Mesh(new THREE.DodecahedronGeometry(0.12, 0), mat);
        whorl.position.x = -0.06;
        g.add(cone, whorl);
        break;
      }
      case 'pinecone': {
        const mat = new THREE.MeshStandardMaterial({
          color: '#9c622e',
          emissive: '#d99838',
          emissiveIntensity: 0.3,
          roughness: 0.72,
          flatShading: true,
        });
        const cone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.14, 0), mat);
        cone.scale.set(0.85, 1.25, 0.85);
        g.add(cone);
        break;
      }
      case 'amber': {
        const mat = new THREE.MeshStandardMaterial({
          color: '#ffb94a',
          emissive: '#ff8f1f',
          emissiveIntensity: 1.0,
          roughness: 0.2,
          flatShading: true,
        });
        const gem = new THREE.Mesh(new THREE.DodecahedronGeometry(0.15, 0), mat);
        gem.scale.set(1.1, 0.85, 0.9);
        g.add(gem);
        break;
      }
      case 'bell': {
        const mat = new THREE.MeshStandardMaterial({
          color: '#e6c26e',
          emissive: '#c49635',
          emissiveIntensity: 0.45,
          metalness: 0.4,
          roughness: 0.35,
          flatShading: true,
        });
        const bell = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.22, 7), mat);
        const top = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.018, 5, 10), mat);
        top.position.y = 0.12;
        g.add(bell, top);
        break;
      }
      case 'sanddollar': {
        const mat = new THREE.MeshStandardMaterial({
          color: '#f5efe2',
          emissive: '#bfe8df',
          emissiveIntensity: 0.45,
          roughness: 0.5,
          flatShading: true,
        });
        const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.05, 8), mat);
        const star = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.07, 0),
          new THREE.MeshStandardMaterial({ color: '#7ef2d4', emissive: '#55d9be', emissiveIntensity: 0.8 }),
        );
        star.scale.set(1.3, 0.4, 1.3);
        star.position.y = 0.03;
        g.add(disc, star);
        break;
      }
      case 'feather': {
        const orange = new THREE.MeshStandardMaterial({
          color: '#f5762c',
          emissive: '#ff9642',
          emissiveIntensity: 0.45,
          roughness: 0.6,
          flatShading: true,
        });
        const white = new THREE.MeshStandardMaterial({ color: '#fbf8f0', roughness: 0.65, flatShading: true });
        const quill = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.34, 4), orange);
        quill.rotation.z = Math.PI / 2;
        const tip = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.16, 4), white);
        tip.rotation.z = -Math.PI / 2;
        tip.position.x = -0.14;
        g.add(quill, tip);
        break;
      }
      case 'coral': {
        const mat = new THREE.MeshStandardMaterial({
          color: '#ff8da1',
          emissive: '#ff6384',
          emissiveIntensity: 0.95,
          roughness: 0.3,
          flatShading: true,
        });
        const main = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.07, 0.28, 5), mat);
        const br1 = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.05, 0.2, 5), mat);
        br1.position.set(0.07, 0.06, 0);
        br1.rotation.z = -0.6;
        const br2 = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.05, 0.18, 5), mat);
        br2.position.set(-0.07, 0.04, 0.03);
        br2.rotation.z = 0.55;
        g.add(main, br1, br2);
        break;
      }
    }

    return g;
  }

  private buildTreasures(): void {
    const specs: {
      name: string;
      kind: TreasureItem['kind'];
      x: number;
      z: number;
      denSlot: [number, number, number];
    }[] = [
      { name: 'Aquamarine Sea-Glass', kind: 'seaglass', x: -64, z: 79, denSlot: [-2.1, 0.24, -1.6] },
      { name: 'Pearl Conch Shell', kind: 'shell', x: -78, z: 81, denSlot: [-1.5, 0.22, -3.1] },
      { name: 'Golden Pinecone', kind: 'pinecone', x: -43, z: 42, denSlot: [0.4, 0.22, -3.5] },
      { name: 'Lantern Forest Amber', kind: 'amber', x: -44, z: -22, denSlot: [1.7, 0.24, -2.5] },
      { name: 'Driftwood Tide Bell', kind: 'bell', x: -14, z: 42, denSlot: [-2.4, 0.24, -0.3] },
      { name: 'Starlight Sand Dollar', kind: 'sanddollar', x: 18, z: 56, denSlot: [2.1, 0.2, -0.9] },
      { name: 'Puffin Feather Charm', kind: 'feather', x: 84, z: -14, denSlot: [-0.8, 0.24, 0.2] },
      { name: 'Cavern Coral Crystal', kind: 'coral', x: 20, z: -148, denSlot: [1.0, 0.26, 0.1] },
    ];

    const moundMat = new THREE.MeshStandardMaterial({
      color: '#7a6852',
      roughness: 0.96,
      flatShading: true,
    });

    specs.forEach((s, idx) => {
      const y = sampleHeight(s.x, s.z);
      const pos = new THREE.Vector3(s.x, y, s.z);

      // Buried dig mound
      const mound = new THREE.Group();
      mound.position.copy(pos);
      const hill = new THREE.Mesh(new THREE.DodecahedronGeometry(0.58, 0), moundMat);
      hill.scale.set(1.25, 0.36, 1.15);
      hill.position.y = 0.07;
      mound.add(hill);

      // Sparkle indicator particles gently rising above the buried mound
      const spCount = 12;
      const spPos = new Float32Array(spCount * 3);
      for (let i = 0; i < spCount; i++) {
        const a = (i / spCount) * Math.PI * 2;
        spPos[i * 3] = Math.cos(a) * (0.2 + (i % 3) * 0.14);
        spPos[i * 3 + 1] = 0.25 + (i / spCount) * 1.1;
        spPos[i * 3 + 2] = Math.sin(a) * (0.2 + (i % 3) * 0.14);
      }
      const spGeo = new THREE.BufferGeometry();
      spGeo.setAttribute('position', new THREE.BufferAttribute(spPos, 3));
      const spMat = new THREE.PointsMaterial({
        color: '#ffe599',
        size: 0.24,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const sparkle = new THREE.Points(spGeo, spMat);
      mound.add(sparkle);
      this.group.add(mound);

      // Actual 3D treasure mesh (hidden while buried, revealed when dug!)
      const mesh = this.createTreasureMesh(s.kind);
      mesh.visible = false;
      this.group.add(mesh);

      this.treasures.push({
        id: idx,
        name: s.name,
        kind: s.kind,
        state: 'buried',
        pos,
        denSlotOffset: new THREE.Vector3(...s.denSlot),
        mesh,
        mound,
        sparkle,
      });
    });
  }

  public getPlacedCount(): number {
    let count = 0;
    for (const t of this.treasures) {
      if (t.state === 'placed') count++;
    }
    return count;
  }

  public getCarriedTreasureName(): string | null {
    return this.carriedTreasure ? this.carriedTreasure.name : null;
  }

  public getInteractionContext(
    foxPos: THREE.Vector3,
    insideDen: boolean,
  ): 'dig' | 'pickup' | 'place' | 'drop' | 'none' {
    if (this.carriedTreasure) {
      return insideDen ? 'place' : 'drop';
    }
    let bestKind: 'dig' | 'pickup' | 'none' = 'none';
    let bestDist = 3.6;
    for (const t of this.treasures) {
      if (t.state === 'buried' || t.state === 'dropped') {
        const d = t.pos.distanceTo(foxPos);
        if (d < bestDist) {
          bestDist = d;
          bestKind = t.state === 'buried' ? 'dig' : 'pickup';
        }
      }
    }
    return bestKind;
  }

  public getPrompt(foxPos: THREE.Vector3, insideDen: boolean, isTouch = false): string | null {
    if (this.carriedTreasure) {
      if (insideDen) {
        return isTouch
          ? `Tap Place to put ${this.carriedTreasure.name} in the Fox Den`
          : `Press G to place ${this.carriedTreasure.name} in the Fox Den`;
      }
      return null;
    }

    let closestBuried: TreasureItem | null = null;
    let closestDropped: TreasureItem | null = null;
    let bestDist = 3.6;

    for (const t of this.treasures) {
      if (t.state === 'buried' || t.state === 'dropped') {
        const d = t.pos.distanceTo(foxPos);
        if (d < bestDist) {
          bestDist = d;
          if (t.state === 'buried') {
            closestBuried = t;
            closestDropped = null;
          } else {
            closestDropped = t;
            closestBuried = null;
          }
        }
      }
    }

    if (closestBuried) {
      return isTouch ? 'Tap Dig to unearth the buried treasure' : 'Press G to dig up the buried treasure';
    }
    if (closestDropped) {
      return isTouch ? `Tap Take to carry ${closestDropped.name}` : `Press G to carry ${closestDropped.name}`;
    }
    return null;
  }

  public tryInteract(
    fox: FoxController,
    insideDen: boolean,
    foxCallbacks: FoxStepCallbacks,
    onTreasureDug: (name: string) => void,
  ): CozyInteractResult {
    if (fox.isDigging()) return { action: 'none' };

    // 1. If already carrying a treasure: place in Fox Den or gently drop it on the ground
    if (this.carriedTreasure) {
      const item = this.carriedTreasure;
      fox.mouthSocket.remove(item.mesh);
      this.group.add(item.mesh);
      this.carriedTreasure = null;

      if (insideDen) {
        const denFloorY = sampleHeight(FOX_DEN_XZ.x, FOX_DEN_XZ.z);
        item.state = 'placed';
        item.pos.set(
          FOX_DEN_XZ.x + item.denSlotOffset.x,
          denFloorY + item.denSlotOffset.y,
          FOX_DEN_XZ.z + item.denSlotOffset.z,
        );
        item.mesh.position.copy(item.pos);
        item.mesh.rotation.set(0, item.id * 1.1, 0);
        item.mesh.scale.setScalar(1.35);
        item.mesh.visible = true;
        return {
          action: 'placed',
          treasureName: item.name,
          placedCount: this.getPlacedCount(),
          totalCount: this.treasures.length,
        };
      } else {
        const dropX = fox.position.x + Math.sin(fox.heading) * 1.1;
        const dropZ = fox.position.z + Math.cos(fox.heading) * 1.1;
        const dropY = sampleHeight(dropX, dropZ) + 0.16;
        item.state = 'dropped';
        item.pos.set(dropX, dropY, dropZ);
        item.mesh.position.copy(item.pos);
        item.mesh.rotation.set(0, 0, 0);
        item.mesh.scale.setScalar(1.15);
        item.mesh.visible = true;
        return { action: 'drop', treasureName: item.name };
      }
    }

    // 2. Otherwise check for a nearby buried or dropped treasure
    let target: TreasureItem | null = null;
    let bestDist = 3.8;
    for (const t of this.treasures) {
      if (t.state === 'buried' || t.state === 'dropped') {
        const d = t.pos.distanceTo(fox.position);
        if (d < bestDist) {
          bestDist = d;
          target = t;
        }
      }
    }
    if (!target) return { action: 'none' };

    const attachToMouth = (item: TreasureItem) => {
      item.state = 'carried';
      item.mound.visible = false;
      this.group.remove(item.mesh);
      fox.mouthSocket.add(item.mesh);
      item.mesh.position.set(0, 0, 0);
      item.mesh.rotation.set(0, 0, 0);
      item.mesh.scale.setScalar(0.92);
      item.mesh.visible = true;
      this.carriedTreasure = item;
    };

    if (target.state === 'buried') {
      // Face the mound and perform the adorable front-paw dig!
      fox.heading = Math.atan2(target.pos.x - fox.position.x, target.pos.z - fox.position.z);
      const chosen = target;
      fox.triggerDig(() => {
        attachToMouth(chosen);
        onTreasureDug(chosen.name);
      }, foxCallbacks);
      return { action: 'digging', treasureName: chosen.name };
    } else {
      attachToMouth(target);
      return { action: 'pickup', treasureName: target.name };
    }
  }

  public scatterButterflies(origin: THREE.Vector3): void {
    if (this.perchedButterfly) {
      this.perchedButterfly.state = 'flutter';
      this.perchedButterfly = null;
    }
    for (const b of this.butterflies) {
      if (b.pos.distanceTo(origin) < 12) {
        b.state = 'flutter';
        b.phase += 1.5;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // FRAME UPDATE
  // ---------------------------------------------------------------------------
  public update(
    dt: number,
    time: number,
    fox: FoxController,
    onLeafRustle: (bigPounce: boolean) => void,
    onButterflyLand?: () => void,
  ): void {
    const foxSpeed = Math.hypot(fox.velocity.x, fox.velocity.z);
    const foxCalm = fox.isResting || fox.idleStillTime > 2.0;

    // 1. Update Butterflies & Nose-Landing Magic
    if (!foxCalm && this.perchedButterfly) {
      this.perchedButterfly.state = 'flutter';
      this.perchedButterfly = null;
    }

    if (foxCalm && !this.perchedButterfly) {
      let best: ButterflyAgent | null = null;
      let bestDist = 16;
      for (const b of this.butterflies) {
        const d = b.pos.distanceTo(fox.position);
        if (d < bestDist) {
          bestDist = d;
          best = b;
        }
      }
      if (best) {
        best.state = 'approach';
        this.perchedButterfly = best;
      }
    }

    if (this.perchedButterfly) {
      fox.getNoseWorldPosition(this.nosePosTemp);
    }

    for (const b of this.butterflies) {
      if (b.state === 'approach') {
        const toNose = this.nosePosTemp.clone().sub(b.pos);
        const dist = toNose.length();
        if (dist < 0.14) {
          b.state = 'perched';
          b.pos.copy(this.nosePosTemp);
          onButterflyLand?.();
        } else {
          toNose.normalize();
          b.pos.addScaledVector(toNose, Math.min(dist, dt * 3.8));
          b.pos.y += Math.sin(time * 9 + b.phase) * dt * 0.35;
          b.heading = Math.atan2(toNose.x, toNose.z);
        }
        const flap = Math.sin(time * 22 + b.phase) * 0.95;
        b.leftWing.rotation.z = flap;
        b.rightWing.rotation.z = -flap;
      } else if (b.state === 'perched') {
        b.pos.copy(this.nosePosTemp);
        b.heading = fox.heading + Math.PI;
        // Peaceful slow wing opening & closing on the fox's nose!
        const slowFlap = 0.2 + Math.sin(time * 2.6 + b.phase) * 0.55;
        b.leftWing.rotation.z = slowFlap;
        b.rightWing.rotation.z = -slowFlap;
      } else {
        const angle = time * b.orbitSpeed + b.phase;
        const tx = b.home.x + Math.cos(angle) * b.orbitRadius;
        const tz = b.home.z + Math.sin(angle * 1.3) * b.orbitRadius;
        const ty = sampleHeight(tx, tz) + b.altitude + Math.sin(time * 2.4 + b.phase) * 0.42;
        const prevX = b.pos.x;
        const prevZ = b.pos.z;
        b.pos.x = lerp(b.pos.x, tx, Math.min(1, dt * 2.2));
        b.pos.y = lerp(b.pos.y, ty, Math.min(1, dt * 2.6));
        b.pos.z = lerp(b.pos.z, tz, Math.min(1, dt * 2.2));
        b.heading = Math.atan2(b.pos.x - prevX, b.pos.z - prevZ);
        const flap = Math.sin(time * 18 + b.phase) * 0.92;
        b.leftWing.rotation.z = flap;
        b.rightWing.rotation.z = -flap;
      }

      b.root.position.copy(b.pos);
      b.root.rotation.y = b.heading;
    }

    // 2. Update Autumn Leaf Piles & Swirling Leaves
    for (const pile of this.leafPiles) {
      pile.cooldown = Math.max(0, pile.cooldown - dt);
      const horizDist = Math.hypot(fox.position.x - pile.pos.x, fox.position.z - pile.pos.z);
      const vertDist = Math.abs(fox.position.y - pile.pos.y);

      if (pile.cooldown <= 0 && horizDist < 1.85 && vertDist < 1.35 && (foxSpeed > 1.8 || !fox.isGrounded)) {
        const bigPounce = fox.isPouncingAirborne || !fox.isGrounded || fox.isSprinting;
        pile.cooldown = bigPounce ? 1.15 : 0.95;
        this.spawnLeafVortex(pile.pos, bigPounce);
        onLeafRustle(bigPounce);
      }
    }

    for (let i = this.swirlingLeaves.length - 1; i >= 0; i--) {
      const l = this.swirlingLeaves[i];
      l.age += dt;
      if (l.age >= l.maxAge) {
        this.group.remove(l.mesh);
        this.swirlingLeaves.splice(i, 1);
      } else {
        // Gentle upward vortex swirl + fluttering fall
        const dx = l.mesh.position.x - l.swirlCenter.x;
        const dz = l.mesh.position.z - l.swirlCenter.z;
        const swirlForce = clamp(1 - l.age / 1.1, 0, 1) * 3.8;
        l.vel.x += (-dz * swirlForce - l.vel.x * 0.9) * dt;
        l.vel.z += (dx * swirlForce - l.vel.z * 0.9) * dt;
        l.vel.y = Math.max(-1.35, l.vel.y - 4.6 * dt);

        l.mesh.position.addScaledVector(l.vel, dt);
        l.mesh.rotation.x += l.rotSpeed.x * dt;
        l.mesh.rotation.y += l.rotSpeed.y * dt;
        l.mesh.rotation.z += l.rotSpeed.z * dt;

        const floor = sampleHeight(l.mesh.position.x, l.mesh.position.z) + 0.06;
        if (l.mesh.position.y < floor) {
          l.mesh.position.y = floor;
          l.vel.multiplyScalar(0.5);
        }
      }
    }

    // 3. Animate Buried Treasure Sparkles & Gentle Bob on Dropped Treasures
    for (const t of this.treasures) {
      if (t.state === 'buried') {
        const attr = t.sparkle.geometry.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < attr.count; i++) {
          const phase = (time * 0.7 + i / attr.count) % 1;
          const a = time * 1.1 + i * 0.85;
          const r = 0.22 + Math.sin(phase * Math.PI) * 0.35;
          attr.setXYZ(i, Math.cos(a) * r, 0.2 + phase * 1.35, Math.sin(a) * r);
        }
        attr.needsUpdate = true;
      } else if (t.state === 'dropped') {
        t.mesh.position.y = t.pos.y + Math.sin(time * 2.5 + t.id) * 0.06;
        t.mesh.rotation.y += dt * 1.1;
      }
    }
  }
}
