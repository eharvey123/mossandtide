import * as THREE from 'three';
import { clamp, lerp, mulberry32 } from './noise';
import { FOX_DEN_ENTRANCE_XZ, FOX_DEN_XZ, getZone, sampleHeight } from './terrain';

export interface WildlifeYipResponse {
  birdsScattered: number;
  crabsScattered: number;
  squirrelsScattered: number;
  adultFoxReplied: boolean;
  babyFoxReplied: boolean;
  kitsJoinedParade: number;
  kitsReleasedHome: number;
  paradeCount: number;
}

interface NpcFoxAgent {
  root: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  tail: THREE.Group;
  legs: THREE.Group[];
  isBaby: boolean;
  home: THREE.Vector3;
  pos: THREE.Vector3;
  target: THREE.Vector3;
  heading: number;
  speed: number;
  maxWanderRadius: number;
  waitTimer: number;
  gaitPhase: number;
  hopVel: number;
  hopY: number;
  copyHopDelay: number;
  copyHopVel: number;
  excitedTimer: number;
  replyDelay: number;
  curled: number; // 0..1
  inDen: boolean;
  inParade: boolean;
}

interface SquirrelAgent {
  root: THREE.Group;
  body: THREE.Group;
  tail: THREE.Group;
  home: THREE.Vector3;
  pos: THREE.Vector3;
  target: THREE.Vector3;
  heading: number;
  state: 'sit' | 'dart' | 'flee';
  timer: number;
  hopPhase: number;
}

interface GullAgent {
  group: THREE.Group;
  leftWing: THREE.Mesh;
  rightWing: THREE.Mesh;
  mode: 'soar' | 'perch' | 'flee';
  center: THREE.Vector3;
  radius: number;
  angle: number;
  speed: number;
  altitude: number;
  wingPhase: number;
  vel: THREE.Vector3;
  fleeTimer: number;
}

interface PuffinAgent {
  root: THREE.Group;
  leftWing: THREE.Mesh;
  rightWing: THREE.Mesh;
  home: THREE.Vector3;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  heading: number;
  waddlePhase: number;
  hopY: number;
  hopVel: number;
  wanderTarget: THREE.Vector3;
  waitTimer: number;
  flutterTimer: number;
  flyTimer: number;
}

interface SandpiperAgent {
  root: THREE.Group;
  leftWing: THREE.Mesh;
  rightWing: THREE.Mesh;
  home: THREE.Vector3;
  pos: THREE.Vector3;
  target: THREE.Vector3;
  heading: number;
  stepPhase: number;
  waitTimer: number;
  flyTimer: number;
  vel: THREE.Vector3;
}

interface HeronAgent {
  root: THREE.Group;
  neck: THREE.Group;
  leftWing: THREE.Mesh;
  rightWing: THREE.Mesh;
  home: THREE.Vector3;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  center: THREE.Vector3;
  orbitRadius: number;
  altitude: number;
  heading: number;
  mode: 'wade' | 'takeoff' | 'glide' | 'land';
  stateTimer: number;
  angle: number;
  phase: number;
}

interface CrabAgent {
  mesh: THREE.Group;
  home: THREE.Vector3;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  scaredTimer: number;
  phase: number;
}

interface MiniRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  maxAge: number;
}

export class WildlifeSystem {
  public readonly group = new THREE.Group();

  private readonly npcFoxes: NpcFoxAgent[] = [];
  private readonly paradeOrder: NpcFoxAgent[] = [];
  private readonly squirrels: SquirrelAgent[] = [];
  private readonly gulls: GullAgent[] = [];
  private readonly puffins: PuffinAgent[] = [];
  private readonly sandpipers: SandpiperAgent[] = [];
  private readonly herons: HeronAgent[] = [];
  private readonly crabs: CrabAgent[] = [];
  private readonly miniRings: MiniRing[] = [];

  constructor() {
    const rand = mulberry32(73109);
    this.buildNpcFoxesAndKits();
    this.buildSquirrels(rand);
    this.buildGulls(rand);
    this.buildPuffins(rand);
    this.buildSandpipers(rand);
    this.buildHerons(rand);
    this.buildCrabs(rand);
  }

  // ---------------------------------------------------------------------------
  // 1. OTHER ADULT FOXES & BABY FOX KITS
  // ---------------------------------------------------------------------------
  private createStylizedFoxRig(
    coatHex: string,
    bellyHex: string,
    pawHex: string,
    isBaby: boolean,
  ): { root: THREE.Group; body: THREE.Group; head: THREE.Group; tail: THREE.Group; legs: THREE.Group[] } {
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);

    const coatMat = new THREE.MeshStandardMaterial({ color: coatHex, roughness: 0.74, flatShading: true });
    const whiteMat = new THREE.MeshStandardMaterial({ color: bellyHex, roughness: 0.76, flatShading: true });
    const darkMat = new THREE.MeshStandardMaterial({ color: pawHex, roughness: 0.82, flatShading: true });

    const s = isBaby ? 0.54 : 0.96;
    root.scale.setScalar(s);

    // Torso (slightly chubbier/rounder for baby fox kits!)
    const torso = new THREE.Mesh(
      new THREE.BoxGeometry(isBaby ? 0.5 : 0.44, isBaby ? 0.42 : 0.36, isBaby ? 0.88 : 1.0),
      coatMat,
    );
    torso.position.set(0, 0.54, 0);
    torso.castShadow = true;
    torso.receiveShadow = true;
    body.add(torso);

    const chest = new THREE.Mesh(new THREE.DodecahedronGeometry(0.26, 0), whiteMat);
    chest.position.set(0, 0.51, isBaby ? 0.36 : 0.42);
    chest.scale.set(0.92, 0.9, 0.92);
    body.add(chest);

    const belly = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.13, isBaby ? 0.7 : 0.82), whiteMat);
    belly.position.set(0, 0.36, -0.02);
    body.add(belly);

    // Head (oversized & extra expressive for baby kits!)
    const head = new THREE.Group();
    head.position.set(0, 0.74, isBaby ? 0.44 : 0.52);
    if (isBaby) head.scale.setScalar(1.22);
    body.add(head);

    const skull = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24, 0), coatMat);
    skull.scale.set(1.06, 0.92, 1.1);
    skull.position.set(0, 0.06, 0.08);
    skull.castShadow = true;
    head.add(skull);

    const cheekL = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.22, 5), whiteMat);
    cheekL.rotation.z = -Math.PI * 0.45;
    cheekL.position.set(0.18, -0.01, 0.07);
    const cheekR = cheekL.clone();
    cheekR.rotation.z = Math.PI * 0.45;
    cheekR.position.x = -0.18;
    head.add(cheekL, cheekR);

    const snout = new THREE.Mesh(new THREE.ConeGeometry(0.12, isBaby ? 0.28 : 0.36, 6), coatMat);
    snout.rotation.x = Math.PI / 2;
    snout.position.set(0, 0.0, isBaby ? 0.28 : 0.33);
    head.add(snout);

    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.044, 6, 6), darkMat);
    nose.position.set(0, 0.01, isBaby ? 0.42 : 0.5);
    head.add(nose);

    const eyeGeo = new THREE.SphereGeometry(isBaby ? 0.044 : 0.036, 6, 6);
    const eyeL = new THREE.Mesh(eyeGeo, darkMat);
    eyeL.position.set(0.13, 0.1, 0.2);
    const eyeR = eyeL.clone();
    eyeR.position.x = -0.13;
    head.add(eyeL, eyeR);

    // Perky big ears
    const earScale = isBaby ? 1.24 : 1.0;
    for (const side of [-1, 1]) {
      const ear = new THREE.Group();
      ear.position.set(side * 0.14, 0.22, 0.03);
      ear.scale.setScalar(earScale);
      ear.rotation.z = -side * 0.22;
      const outer = new THREE.Mesh(new THREE.ConeGeometry(0.095, 0.28, 4), coatMat);
      outer.position.y = 0.12;
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.1, 4), darkMat);
      tip.position.y = 0.24;
      const inner = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.15, 4), whiteMat);
      inner.position.set(0, 0.1, 0.03);
      ear.add(outer, tip, inner);
      head.add(ear);
    }

    // 4 legs
    const legs: THREE.Group[] = [];
    const legCoords = [
      [0.15, 0.3],
      [-0.15, 0.3],
      [0.15, -0.3],
      [-0.15, -0.3],
    ];
    for (const [lx, lz] of legCoords) {
      const hip = new THREE.Group();
      hip.position.set(lx, 0.4, lz);
      const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.052, 0.24, 6), coatMat);
      upper.position.y = -0.12;
      const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.04, 0.18, 6), darkMat);
      sock.position.y = -0.29;
      hip.add(upper, sock);
      body.add(hip);
      legs.push(hip);
    }

    // Fluffy white-tipped tail
    const tail = new THREE.Group();
    tail.position.set(0, 0.56, isBaby ? -0.42 : -0.48);
    const tBase = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.1, 0.46, 6), coatMat);
    tBase.rotation.x = -Math.PI / 2;
    tBase.position.z = -0.22;
    const tTip = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.38, 6), whiteMat);
    tTip.rotation.x = -Math.PI / 2;
    tTip.position.z = -0.6;
    tail.add(tBase, tTip);
    body.add(tail);

    return { root, body, head, tail, legs };
  }

  private buildNpcFoxesAndKits(): void {
    const specs: {
      x: number;
      z: number;
      coat: string;
      belly: string;
      paw: string;
      isBaby: boolean;
      radius: number;
      inDen: boolean;
    }[] = [
      // Den Mother (warm amber-russet coat) greeting outside/around the Fox Den
      { x: FOX_DEN_ENTRANCE_XZ.x + 2.8, z: FOX_DEN_ENTRANCE_XZ.z + 2.2, coat: '#c95f28', belly: '#f7efe3', paw: '#2e241f', isBaby: false, radius: 7.5, inDen: false },
      // Silver-Cream Coastal Fox roaming Sea Stack Overlook
      { x: 74, z: -8, coat: '#d4cfc4', belly: '#fcfaf5', paw: '#45423f', isBaby: false, radius: 14, inDen: false },
      // Autumn-Red Forest Fox wandering The Mossy Canopy
      { x: -34, z: -26, coat: '#b5431e', belly: '#f4ece0', paw: '#281f1b', isBaby: false, radius: 13, inDen: false },

      // Baby Fox Kit #1 — Cozy inside the Fox Den near the leafy nest!
      { x: FOX_DEN_XZ.x - 0.6, z: FOX_DEN_XZ.z - 1.2, coat: '#e3672b', belly: '#fff7eb', paw: '#382c26', isBaby: true, radius: 3.4, inDen: true },
      // Baby Fox Kit #2 — Bouncing playfully right outside the Fox Den entrance!
      { x: FOX_DEN_ENTRANCE_XZ.x - 2.2, z: FOX_DEN_ENTRANCE_XZ.z + 3.2, coat: '#df7838', belly: '#fff8ee', paw: '#3a2d27', isBaby: true, radius: 6.5, inDen: false },
      // Baby Fox Kit #3 — Curious cinnamon kit playing along the upper Driftwood Cove trail (guides curiosity inland toward the Den!)
      { x: -46, z: 46, coat: '#e88240', belly: '#fff7eb', paw: '#3b2e28', isBaby: true, radius: 7.5, inDen: false },
    ];

    for (const s of specs) {
      const rig = this.createStylizedFoxRig(s.coat, s.belly, s.paw, s.isBaby);
      const y = sampleHeight(s.x, s.z);
      const home = new THREE.Vector3(s.x, y, s.z);
      rig.root.position.copy(home);
      this.group.add(rig.root);

      this.npcFoxes.push({
        root: rig.root,
        body: rig.body,
        head: rig.head,
        tail: rig.tail,
        legs: rig.legs,
        isBaby: s.isBaby,
        home,
        pos: home.clone(),
        target: home.clone(),
        heading: Math.random() * Math.PI * 2,
        speed: s.isBaby ? 3.8 : 3.2,
        maxWanderRadius: s.radius,
        waitTimer: 1 + Math.random() * 2.5,
        gaitPhase: Math.random() * 6,
        hopVel: 0,
        hopY: 0,
        copyHopDelay: -1,
        copyHopVel: 0,
        excitedTimer: 0,
        replyDelay: -1,
        curled: s.inDen ? 0.6 : 0,
        inDen: s.inDen,
        inParade: false,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 2. FOREST SQUIRRELS
  // ---------------------------------------------------------------------------
  private buildSquirrels(rand: () => number): void {
    const russetMat = new THREE.MeshStandardMaterial({ color: '#8f4f28', roughness: 0.82, flatShading: true });
    const grayMat = new THREE.MeshStandardMaterial({ color: '#78716a', roughness: 0.84, flatShading: true });
    const bellyMat = new THREE.MeshStandardMaterial({ color: '#e6d8c3', roughness: 0.85, flatShading: true });
    const eyeMat = new THREE.MeshStandardMaterial({ color: '#1e1916', roughness: 0.5 });

    const spots: { x: number; z: number }[] = [
      // Around Fox Den woods & trail from Cove
      { x: -42, z: 34 },
      { x: -20, z: 26 },
      { x: -46, z: 12 },
      // Deep inside The Mossy Canopy
      { x: -58, z: -18 },
      { x: -40, z: -38 },
      { x: -66, z: -42 },
      { x: -22, z: -48 },
      { x: -12, z: -16 },
      { x: 6, z: -24 },
      { x: 14, z: 8 },
      { x: -28, z: 4 },
      { x: -74, z: -12 },
      { x: 34, z: 24 },
      { x: 26, z: -42 },
    ];

    for (let i = 0; i < spots.length; i++) {
      const spot = spots[i];
      const y = sampleHeight(spot.x, spot.z);
      if (y < 3.0) continue;

      const fur = i % 3 === 0 ? grayMat : russetMat;
      const root = new THREE.Group();
      const body = new THREE.Group();
      root.add(body);

      const torso = new THREE.Mesh(new THREE.DodecahedronGeometry(0.18, 0), fur);
      torso.scale.set(0.85, 0.9, 1.35);
      torso.position.set(0, 0.19, 0);
      torso.castShadow = true;
      body.add(torso);

      const chest = new THREE.Mesh(new THREE.SphereGeometry(0.11, 5, 5), bellyMat);
      chest.position.set(0, 0.16, 0.11);
      body.add(chest);

      const head = new THREE.Mesh(new THREE.DodecahedronGeometry(0.12, 0), fur);
      head.position.set(0, 0.3, 0.22);
      body.add(head);

      const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.022, 5, 5), eyeMat);
      eyeL.position.set(0.075, 0.33, 0.29);
      const eyeR = eyeL.clone();
      eyeR.position.x = -0.075;
      body.add(eyeL, eyeR);

      for (const side of [-1, 1]) {
        const ear = new THREE.Mesh(new THREE.ConeGeometry(0.036, 0.08, 4), fur);
        ear.position.set(side * 0.07, 0.4, 0.19);
        body.add(ear);
      }

      // Signature huge bushy curled squirrel tail!
      const tail = new THREE.Group();
      tail.position.set(0, 0.22, -0.18);
      const t1 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.14, 0), fur);
      t1.scale.set(0.8, 1.3, 0.95);
      t1.position.set(0, 0.14, -0.06);
      const t2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.15, 0), fur);
      t2.scale.set(0.85, 1.35, 1.0);
      t2.position.set(0, 0.34, -0.02);
      const t3 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.11, 0), bellyMat);
      t3.position.set(0, 0.47, 0.08);
      tail.add(t1, t2, t3);
      body.add(tail);

      const home = new THREE.Vector3(spot.x, y, spot.z);
      root.position.copy(home);
      this.group.add(root);

      this.squirrels.push({
        root,
        body,
        tail,
        home,
        pos: home.clone(),
        target: home.clone(),
        heading: rand() * Math.PI * 2,
        state: 'sit',
        timer: 1 + rand() * 3,
        hopPhase: rand() * 6,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 3. SEABIRDS: GULLS, PUFFINS, SANDPIPERS, AND COASTAL HERONS
  // ---------------------------------------------------------------------------
  private buildGulls(rand: () => number): void {
    const bodyMat = new THREE.MeshStandardMaterial({ color: '#f4f2ec', roughness: 0.7, flatShading: true });
    const wingMat = new THREE.MeshStandardMaterial({ color: '#cfd8de', roughness: 0.75, flatShading: true });
    const beakMat = new THREE.MeshStandardMaterial({ color: '#e6a532', roughness: 0.6 });

    const createGull = () => {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.62, 5), bodyMat);
      body.rotation.x = Math.PI / 2;
      g.add(body);
      const beak = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.18, 4), beakMat);
      beak.rotation.x = Math.PI / 2;
      beak.position.z = 0.36;
      g.add(beak);

      const wingGeo = new THREE.BoxGeometry(0.68, 0.04, 0.22);
      wingGeo.translate(0.34, 0, 0);
      const leftWing = new THREE.Mesh(wingGeo, wingMat);
      const rightWing = new THREE.Mesh(wingGeo, wingMat);
      rightWing.scale.x = -1;
      g.add(leftWing, rightWing);
      return { g, leftWing, rightWing };
    };

    // 14 soaring gulls across the expanded 500x500m headland & sea stacks
    for (let i = 0; i < 14; i++) {
      const { g, leftWing, rightWing } = createGull();
      const center = new THREE.Vector3((rand() - 0.5) * 240, 0, (rand() - 0.5) * 240);
      this.group.add(g);
      this.gulls.push({
        group: g,
        leftWing,
        rightWing,
        mode: 'soar',
        center,
        radius: 26 + rand() * 48,
        angle: rand() * Math.PI * 2,
        speed: 0.16 + rand() * 0.14,
        altitude: 24 + rand() * 18,
        wingPhase: rand() * Math.PI * 2,
        vel: new THREE.Vector3(),
        fleeTimer: 0,
      });
    }

    // 8 perched gulls on Driftwood Cove & Sea Stack Overlook
    const perchSpots = [
      { x: -78, z: 76 },
      { x: -62, z: 82 },
      { x: -56, z: 76 },
      { x: -82, z: 68 },
      { x: 84, z: -14 },
      { x: 96, z: -30 },
      { x: 18, z: -146 },
      { x: 26, z: 64 },
    ];
    for (const s of perchSpots) {
      const { g, leftWing, rightWing } = createGull();
      const y = sampleHeight(s.x, s.z) + 0.18;
      g.position.set(s.x, y, s.z);
      g.rotation.y = rand() * Math.PI * 2;
      this.group.add(g);
      this.gulls.push({
        group: g,
        leftWing,
        rightWing,
        mode: 'perch',
        center: new THREE.Vector3(s.x, y, s.z),
        radius: 22 + rand() * 14,
        angle: rand() * Math.PI * 2,
        speed: 0.36,
        altitude: y + 18,
        wingPhase: rand() * Math.PI * 2,
        vel: new THREE.Vector3(),
        fleeTimer: 0,
      });
    }
  }

  private buildPuffins(rand: () => number): void {
    const blackMat = new THREE.MeshStandardMaterial({ color: '#22262b', roughness: 0.72, flatShading: true });
    const whiteMat = new THREE.MeshStandardMaterial({ color: '#f7f5f0', roughness: 0.78, flatShading: true });
    const orangeMat = new THREE.MeshStandardMaterial({ color: '#f26a21', roughness: 0.55, flatShading: true });

    // Coastal cliff ledges on Sea Stack Overlook, South Cliffs, and Sunken Arch
    const spots = [
      { x: 98, z: -14 },
      { x: 102, z: -20 },
      { x: 94, z: -32 },
      { x: 88, z: -34 },
      { x: 104, z: -26 },
      { x: 32, z: -150 },
      { x: 16, z: -152 },
      { x: 34, z: 58 },
      { x: 38, z: 54 },
    ];

    for (const s of spots) {
      const y = sampleHeight(s.x, s.z);
      if (y < 2.2) continue;

      const root = new THREE.Group();
      // Plump upright body
      const back = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.24, 4, 6), blackMat);
      back.position.set(0, 0.28, -0.02);
      back.castShadow = true;
      root.add(back);

      const front = new THREE.Mesh(new THREE.SphereGeometry(0.145, 6, 6), whiteMat);
      front.scale.set(0.9, 1.25, 0.75);
      front.position.set(0, 0.26, 0.07);
      root.add(front);

      const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 6, 6), blackMat);
      head.position.set(0, 0.5, 0.03);
      root.add(head);

      const face = new THREE.Mesh(new THREE.SphereGeometry(0.09, 5, 5), whiteMat);
      face.position.set(0, 0.49, 0.08);
      root.add(face);

      // Iconic colorful triangular orange puffin beak
      const beak = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.18, 4), orangeMat);
      beak.rotation.x = Math.PI / 2;
      beak.position.set(0, 0.48, 0.19);
      root.add(beak);

      // Bright orange feet
      for (const side of [-1, 1]) {
        const foot = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.03, 0.11), orangeMat);
        foot.position.set(side * 0.07, 0.02, 0.04);
        root.add(foot);
      }

      // Short stubby black wings
      const wingGeo = new THREE.BoxGeometry(0.24, 0.04, 0.15);
      wingGeo.translate(0.12, 0, 0);
      const leftWing = new THREE.Mesh(wingGeo, blackMat);
      leftWing.position.set(0.12, 0.34, 0);
      const rightWing = new THREE.Mesh(wingGeo, blackMat);
      rightWing.scale.x = -1;
      rightWing.position.set(-0.12, 0.34, 0);
      root.add(leftWing, rightWing);

      const home = new THREE.Vector3(s.x, y, s.z);
      root.position.copy(home);
      this.group.add(root);

      this.puffins.push({
        root,
        leftWing,
        rightWing,
        home,
        pos: home.clone(),
        vel: new THREE.Vector3(),
        heading: rand() * Math.PI * 2,
        waddlePhase: rand() * 6,
        hopY: 0,
        hopVel: 0,
        wanderTarget: home.clone(),
        waitTimer: rand() * 3,
        flutterTimer: 0,
        flyTimer: 0,
      });
    }
  }

  private buildSandpipers(rand: () => number): void {
    const taupeMat = new THREE.MeshStandardMaterial({ color: '#9c8d7a', roughness: 0.78, flatShading: true });
    const whiteMat = new THREE.MeshStandardMaterial({ color: '#f5f2eb', roughness: 0.8, flatShading: true });
    const darkMat = new THREE.MeshStandardMaterial({ color: '#332d28', roughness: 0.7 });

    // Skittering along Driftwood Cove's visible sandy beach above the waterline
    const spots = [
      { x: -72, z: 81 },
      { x: -67, z: 83 },
      { x: -63, z: 84 },
      { x: -58, z: 85 },
      { x: -77, z: 77 },
      { x: -51, z: 82 },
      { x: -47, z: 83 },
      { x: -55, z: 86 },
    ];

    for (const s of spots) {
      const y = sampleHeight(s.x, s.z);
      const root = new THREE.Group();

      const body = new THREE.Mesh(new THREE.SphereGeometry(0.1, 5, 5), taupeMat);
      body.scale.set(0.85, 0.82, 1.35);
      body.position.set(0, 0.18, 0);
      root.add(body);

      const belly = new THREE.Mesh(new THREE.SphereGeometry(0.085, 5, 5), whiteMat);
      belly.position.set(0, 0.14, 0.02);
      root.add(belly);

      const head = new THREE.Mesh(new THREE.SphereGeometry(0.065, 5, 5), taupeMat);
      head.position.set(0, 0.25, 0.11);
      root.add(head);

      const bill = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.13, 4), darkMat);
      bill.rotation.x = Math.PI / 2;
      bill.position.set(0, 0.24, 0.21);
      root.add(bill);

      // Tiny slender legs
      for (const side of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.14, 4), darkMat);
        leg.position.set(side * 0.04, 0.07, 0);
        root.add(leg);
      }

      const wingGeo = new THREE.BoxGeometry(0.22, 0.025, 0.11);
      wingGeo.translate(0.11, 0, 0);
      const leftWing = new THREE.Mesh(wingGeo, taupeMat);
      leftWing.position.set(0.07, 0.19, 0);
      const rightWing = new THREE.Mesh(wingGeo, taupeMat);
      rightWing.scale.x = -1;
      rightWing.position.set(-0.07, 0.19, 0);
      root.add(leftWing, rightWing);

      const home = new THREE.Vector3(s.x, y, s.z);
      root.position.copy(home);
      this.group.add(root);

      this.sandpipers.push({
        root,
        leftWing,
        rightWing,
        home,
        pos: home.clone(),
        target: home.clone(),
        heading: rand() * Math.PI * 2,
        stepPhase: rand() * 6,
        waitTimer: rand() * 1.5,
        flyTimer: 0,
        vel: new THREE.Vector3(),
      });
    }
  }

  private buildHerons(rand: () => number): void {
    const slateMat = new THREE.MeshStandardMaterial({ color: '#7a8f9c', roughness: 0.75, flatShading: true });
    const whiteMat = new THREE.MeshStandardMaterial({ color: '#eff2f4', roughness: 0.78, flatShading: true });
    const billMat = new THREE.MeshStandardMaterial({ color: '#e6b84c', roughness: 0.6 });
    const legMat = new THREE.MeshStandardMaterial({ color: '#45494a', roughness: 0.8 });

    // Wading peacefully near the Driftwood Cove shallow tide pools
    const spots = [
      { x: -84, z: 84 },
      { x: -50, z: 93 },
    ];

    for (const s of spots) {
      const y = sampleHeight(s.x, s.z);
      const root = new THREE.Group();

      // Long wading legs
      for (const side of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.02, 0.82, 5), legMat);
        leg.position.set(side * 0.08, 0.41, 0);
        root.add(leg);
      }

      const torso = new THREE.Mesh(new THREE.DodecahedronGeometry(0.26, 0), slateMat);
      torso.scale.set(0.8, 0.85, 1.5);
      torso.position.set(0, 0.92, 0);
      torso.castShadow = true;
      root.add(torso);

      // Graceful curved neck + head + pointed yellow beak
      const neck = new THREE.Group();
      neck.position.set(0, 1.04, 0.25);
      const neckCyl = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 0.62, 6), whiteMat);
      neckCyl.position.set(0, 0.28, 0.05);
      neckCyl.rotation.x = 0.2;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.1, 6, 6), whiteMat);
      head.position.set(0, 0.58, 0.14);
      const crest = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.22, 4), slateMat);
      crest.rotation.x = -Math.PI * 0.42;
      crest.position.set(0, 0.62, 0.02);
      const beak = new THREE.Mesh(new THREE.ConeGeometry(0.036, 0.34, 4), billMat);
      beak.rotation.x = Math.PI / 2;
      beak.position.set(0, 0.57, 0.35);
      neck.add(neckCyl, head, crest, beak);
      root.add(neck);

      // Broad wings
      const wingGeo = new THREE.BoxGeometry(0.95, 0.05, 0.34);
      wingGeo.translate(0.475, 0, 0);
      const leftWing = new THREE.Mesh(wingGeo, slateMat);
      leftWing.position.set(0.18, 0.98, 0);
      const rightWing = new THREE.Mesh(wingGeo, slateMat);
      rightWing.scale.x = -1;
      rightWing.position.set(-0.18, 0.98, 0);
      root.add(leftWing, rightWing);

      const home = new THREE.Vector3(s.x, y, s.z);
      root.position.copy(home);
      this.group.add(root);

      this.herons.push({
        root,
        neck,
        leftWing,
        rightWing,
        home,
        pos: home.clone(),
        vel: new THREE.Vector3(),
        center: home.clone(),
        orbitRadius: 24,
        altitude: 14,
        heading: rand() * Math.PI * 2,
        mode: 'wade',
        stateTimer: 0,
        angle: rand() * Math.PI * 2,
        phase: rand() * 6,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 4. TIDE-POOL CRABS
  // ---------------------------------------------------------------------------
  private buildCrabs(rand: () => number): void {
    const shellMat = new THREE.MeshStandardMaterial({ color: '#c45b47', roughness: 0.65, flatShading: true });
    const spots = [
      { x: -82, z: 85 },
      { x: -76, z: 88 },
      { x: -66, z: 89 },
      { x: -58, z: 91 },
      { x: -50, z: 92 },
      { x: -88, z: 80 },
      { x: -72, z: 82 },
      { x: -62, z: 85 },
      { x: 18, z: -145 },
      { x: 24, z: -148 },
    ];
    for (const s of spots) {
      const g = new THREE.Group();
      const shell = new THREE.Mesh(new THREE.DodecahedronGeometry(0.18, 0), shellMat);
      shell.scale.set(1.25, 0.55, 0.95);
      g.add(shell);
      const y = sampleHeight(s.x, s.z) + 0.1;
      g.position.set(s.x, y, s.z);
      this.group.add(g);
      this.crabs.push({
        mesh: g,
        home: new THREE.Vector3(s.x, y, s.z),
        pos: new THREE.Vector3(s.x, y, s.z),
        vel: new THREE.Vector3(),
        scaredTimer: 0,
        phase: rand() * Math.PI * 2,
      });
    }
  }

  private spawnMiniYipRing(pos: THREE.Vector3, isBaby: boolean): void {
    const geo = new THREE.RingGeometry(0.16, 0.23, 24);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: isBaby ? '#ffe7a3' : '#a9ffea',
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(pos.x, pos.y + (isBaby ? 0.55 : 0.85), pos.z);
    this.group.add(mesh);
    this.miniRings.push({ mesh, mat, age: 0, maxAge: 0.7 });
  }

  private getAwayDir(from: THREE.Vector3, threat: THREE.Vector3): THREE.Vector3 {
    const away = from.clone().sub(threat);
    away.y = 0;
    if (away.lengthSq() < 0.01) {
      away.set(Math.cos(Math.random() * Math.PI * 2), 0, Math.sin(Math.random() * Math.PI * 2));
    }
    return away.normalize();
  }

  private launchGull(g: GullAgent, threat: THREE.Vector3): void {
    const away = this.getAwayDir(g.group.position, threat);
    g.mode = 'flee';
    g.fleeTimer = 4.6;
    g.vel.set(away.x * 8.4, 5.6, away.z * 8.4);
  }

  private launchPuffin(p: PuffinAgent, threat: THREE.Vector3): void {
    const away = this.getAwayDir(p.pos, threat);
    p.flyTimer = 2.1;
    p.flutterTimer = 2.1;
    p.hopY = 0;
    p.hopVel = 0;
    p.vel.set(away.x * 7.2, 4.5, away.z * 7.2);
  }

  private launchSandpiper(sp: SandpiperAgent, threat: THREE.Vector3): void {
    const away = this.getAwayDir(sp.pos, threat);
    sp.flyTimer = 2.2;
    sp.vel.set(away.x * 7.8, 4.2, away.z * 7.8);
  }

  private launchHeron(h: HeronAgent, threat: THREE.Vector3): void {
    const away = this.getAwayDir(h.pos, threat);
    h.mode = 'takeoff';
    h.stateTimer = 3.2;
    h.vel.set(away.x * 6.8, 4.3, away.z * 6.8);
  }

  // ---------------------------------------------------------------------------
  // INTERACTIONS: YIP RESPONSE, BABY KIT PARADE & NEAREST LOOK-AT TARGET
  // ---------------------------------------------------------------------------
  public getParadeCount(): number {
    return this.paradeOrder.length;
  }

  public notifyPlayerJump(isPounce: boolean): void {
    // Staggered adorable copycat hops down the baby fox parade line!
    this.paradeOrder.forEach((kit, idx) => {
      kit.copyHopDelay = 0.12 + idx * 0.14;
      kit.copyHopVel = isPounce ? 6.8 : 5.1;
      if (isPounce) {
        kit.excitedTimer = Math.max(kit.excitedTimer, 1.8);
        kit.replyDelay = 0.14 + idx * 0.14;
      }
    });
  }

  public celebrateDenTreasure(): void {
    for (const f of this.npcFoxes) {
      if (f.inParade || f.pos.distanceTo(new THREE.Vector3(FOX_DEN_XZ.x, f.pos.y, FOX_DEN_XZ.z)) < 16) {
        f.excitedTimer = 4.0;
        f.hopVel = f.isBaby ? 6.4 : 4.8;
        f.replyDelay = 0.15 + Math.random() * 0.25;
      }
    }
  }

  public handleFoxYip(origin: THREE.Vector3, radius = 19, insideDen = false): WildlifeYipResponse {
    let birdsScattered = 0;
    let crabsScattered = 0;
    let squirrelsScattered = 0;
    let adultFoxReplied = false;
    let babyFoxReplied = false;
    let kitsJoinedParade = 0;
    let kitsReleasedHome = 0;

    // If yipping inside the Fox Den while leading a parade, let the kits happily play home in the den!
    if (insideDen && this.paradeOrder.length > 0) {
      for (const kit of this.paradeOrder) {
        kit.inParade = false;
        kit.home.set(FOX_DEN_XZ.x + (Math.random() - 0.5) * 4, sampleHeight(FOX_DEN_XZ.x, FOX_DEN_XZ.z), FOX_DEN_XZ.z + (Math.random() - 0.5) * 4);
        kit.target.copy(kit.home);
        kit.excitedTimer = 3.2;
        kit.hopVel = 5.8;
        kit.replyDelay = 0.2 + Math.random() * 0.22;
        kitsReleasedHome++;
      }
      this.paradeOrder.length = 0;
      babyFoxReplied = true;
    }

    // 1. Other foxes & baby kits react playfully, yip back, and nearby free kits join the Parade!
    for (const f of this.npcFoxes) {
      const dist = f.pos.distanceTo(origin);
      if (dist < radius + 5) {
        f.excitedTimer = 3.5;
        f.hopVel = f.isBaby ? 5.8 : 4.2;
        if (f.replyDelay <= 0) {
          f.replyDelay = f.isBaby ? 0.2 + Math.random() * 0.22 : 0.32 + Math.random() * 0.18;
        }
        if (f.isBaby) {
          babyFoxReplied = true;
          if (!f.inParade && !insideDen && dist < 17) {
            f.inParade = true;
            this.paradeOrder.push(f);
            kitsJoinedParade++;
          }
        } else {
          adultFoxReplied = true;
        }
      }
    }

    // 2. Squirrels dart away playfully
    for (const sq of this.squirrels) {
      if (sq.pos.distanceTo(origin) < radius) {
        const away = sq.pos.clone().sub(origin);
        away.y = 0;
        if (away.lengthSq() < 0.01) away.set(1, 0, 0);
        away.normalize();
        sq.target.copy(sq.pos).addScaledVector(away, 10 + Math.random() * 6);
        sq.state = 'flee';
        sq.timer = 2.4;
        squirrelsScattered++;
      }
    }

    // 3. Perched gulls launch into flight
    for (const g of this.gulls) {
      if (g.mode === 'perch' && g.group.position.distanceTo(origin) < radius) {
        this.launchGull(g, origin);
        birdsScattered++;
      }
    }

    // 4. Puffins burst into an energetic low-arc coastal flight
    for (const p of this.puffins) {
      if (p.flyTimer <= 0 && p.pos.distanceTo(origin) < radius) {
        this.launchPuffin(p, origin);
        birdsScattered++;
      }
    }

    // 5. Sandpipers flutter upward and fly away along the beach
    for (const sp of this.sandpipers) {
      if (sp.flyTimer <= 0 && sp.pos.distanceTo(origin) < radius) {
        this.launchSandpiper(sp, origin);
        birdsScattered++;
      }
    }

    // 6. Herons spread wide wings and take off smoothly over the bay
    for (const h of this.herons) {
      if (h.mode === 'wade' && h.pos.distanceTo(origin) < radius * 0.95) {
        this.launchHeron(h, origin);
        birdsScattered++;
      }
    }

    // 7. Crabs scuttle away
    for (const c of this.crabs) {
      if (c.pos.distanceTo(origin) < radius * 0.85) {
        const away = c.pos.clone().sub(origin);
        away.y = 0;
        if (away.lengthSq() < 0.01) away.set(1, 0, 0);
        away.normalize();
        c.vel.set(away.x * 3.8, 0, away.z * 3.8);
        c.scaredTimer = 2.6;
        crabsScattered++;
      }
    }

    return {
      birdsScattered,
      crabsScattered,
      squirrelsScattered,
      adultFoxReplied,
      babyFoxReplied,
      kitsJoinedParade,
      kitsReleasedHome,
      paradeCount: this.paradeOrder.length,
    };
  }

  public getNearestInterestPoint(origin: THREE.Vector3, maxDist = 15): THREE.Vector3 | null {
    let best: THREE.Vector3 | null = null;
    let bestDist = maxDist;

    for (const f of this.npcFoxes) {
      const d = f.pos.distanceTo(origin);
      if (d < bestDist) {
        bestDist = d;
        best = f.pos;
      }
    }
    for (const sq of this.squirrels) {
      const d = sq.pos.distanceTo(origin);
      if (d < bestDist) {
        bestDist = d;
        best = sq.pos;
      }
    }
    for (const p of this.puffins) {
      const d = p.pos.distanceTo(origin);
      if (d < bestDist) {
        bestDist = d;
        best = p.pos;
      }
    }
    for (const g of this.gulls) {
      const d = g.group.position.distanceTo(origin);
      if (d < bestDist) {
        bestDist = d;
        best = g.group.position;
      }
    }
    return best;
  }

  // ---------------------------------------------------------------------------
  // FRAME UPDATE
  // ---------------------------------------------------------------------------
  public update(
    dt: number,
    time: number,
    foxPos: THREE.Vector3,
    foxHeading: number,
    playerResting: boolean,
    onNpcFoxYip: (isBaby: boolean) => void,
  ): void {
    // 1. Update Other Foxes & Baby Fox Kits (including Baby Fox Parade single-file follow!)
    for (const f of this.npcFoxes) {
      f.excitedTimer = Math.max(0, f.excitedTimer - dt);

      if (f.replyDelay > 0) {
        f.replyDelay -= dt;
        if (f.replyDelay <= 0) {
          f.replyDelay = -1;
          this.spawnMiniYipRing(f.pos, f.isBaby);
          onNpcFoxYip(f.isBaby);
        }
      }

      // Trigger staggered copycat jump when player jumped/pounced!
      if (f.copyHopDelay > 0) {
        f.copyHopDelay -= dt;
        if (f.copyHopDelay <= 0) {
          f.copyHopDelay = -1;
          if (f.hopY <= 0.05) {
            f.hopVel = f.copyHopVel;
          }
        }
      }

      const distToPlayer = f.pos.distanceTo(foxPos);
      const paradeIdx = f.inParade ? this.paradeOrder.indexOf(f) : -1;

      // Playful hop physics
      if (f.hopY > 0 || f.hopVel > 0) {
        f.hopY += f.hopVel * dt;
        f.hopVel -= 19.5 * dt;
        if (f.hopY <= 0) {
          f.hopY = 0;
          f.hopVel = 0;
        }
      }

      let moving = false;
      let moveSpeed = f.speed * (f.excitedTimer > 0 ? 1.35 : 1.0);
      let stopDist = 0.85;

      if (paradeIdx >= 0) {
        // Parade mode! Follow cleanly in a wobbling single-file line behind the player (or cozy circle when player rests!)
        if (playerResting) {
          const restAngle = foxHeading + Math.PI * 0.72 + (paradeIdx - 1) * 0.82;
          f.target.set(
            foxPos.x + Math.sin(restAngle) * 1.95,
            foxPos.y,
            foxPos.z + Math.cos(restAngle) * 1.95,
          );
          stopDist = 0.45;
          moveSpeed = 4.6;
        } else {
          const leaderPos = paradeIdx === 0 ? foxPos : this.paradeOrder[paradeIdx - 1].pos;
          const leaderHeading = paradeIdx === 0 ? foxHeading : this.paradeOrder[paradeIdx - 1].heading;
          const spacing = paradeIdx === 0 ? 2.25 : 1.95;
          const wobble = Math.sin(time * 3.8 + paradeIdx * 1.7) * 0.42;
          const behindX = -Math.sin(leaderHeading);
          const behindZ = -Math.cos(leaderHeading);
          const sideX = Math.cos(leaderHeading);
          const sideZ = -Math.sin(leaderHeading);

          f.target.set(
            leaderPos.x + behindX * spacing + sideX * wobble,
            leaderPos.y,
            leaderPos.z + behindZ * spacing + sideZ * wobble,
          );
          stopDist = 0.6;
          const gap = Math.hypot(f.target.x - f.pos.x, f.target.z - f.pos.z);
          moveSpeed = gap > 4.5 ? clamp(gap * 2.2, 6.5, 14.5) : 5.6;

          // If player vaulted a huge cliff and left a kit far behind, let the kit bound smoothly back up
          if (gap > 42) {
            f.pos.set(f.target.x, sampleHeight(f.target.x, f.target.z), f.target.z);
          }
        }

        const shouldCurl = playerResting && Math.hypot(f.target.x - f.pos.x, f.target.z - f.pos.z) < 0.75;
        f.curled = lerp(f.curled, shouldCurl ? 1 : 0, Math.min(1, dt * 3.8));
      } else {
        const shouldCurl = playerResting && distToPlayer < 8.5;
        f.curled = lerp(f.curled, shouldCurl ? 1 : 0, Math.min(1, dt * 3.5));

        if (f.curled < 0.35) {
          // Non-parade baby kits playfully trot closer to greet the player when nearby
          if (f.isBaby && distToPlayer < 12 && distToPlayer > 3.1 && f.pos.distanceTo(f.home) < f.maxWanderRadius + 8) {
            f.target.copy(foxPos);
            f.waitTimer = 0;
            stopDist = 2.8;
          } else {
            const distToTarget = Math.hypot(f.target.x - f.pos.x, f.target.z - f.pos.z);
            if (distToTarget < 0.9) {
              f.waitTimer -= dt;
              if (f.waitTimer <= 0) {
                const a = Math.random() * Math.PI * 2;
                const r = Math.random() * f.maxWanderRadius;
                const tx = f.home.x + Math.cos(a) * r;
                const tz = f.home.z + Math.sin(a) * r;
                if (sampleHeight(tx, tz) > 2.6) {
                  f.target.set(tx, sampleHeight(tx, tz), tz);
                }
                f.waitTimer = f.isBaby ? 1.2 + Math.random() * 2.2 : 2.5 + Math.random() * 4.0;
              }
            }
          }
        }
      }

      if (f.curled < 0.35) {
        const dx = f.target.x - f.pos.x;
        const dz = f.target.z - f.pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist > stopDist) {
          moving = true;
          const step = Math.min(dist, moveSpeed * dt);
          f.pos.x += (dx / dist) * step;
          f.pos.z += (dz / dist) * step;

          const desiredHeading = Math.atan2(dx, dz);
          let diff = desiredHeading - f.heading;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          f.heading += diff * Math.min(1, dt * 8.5);
        } else if (distToPlayer < 10) {
          const lookHeading = Math.atan2(foxPos.x - f.pos.x, foxPos.z - f.pos.z);
          let diff = lookHeading - f.heading;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          f.heading += diff * Math.min(1, dt * 4.5);
        }
      }

      f.pos.y = sampleHeight(f.pos.x, f.pos.z);
      f.root.position.set(f.pos.x, f.pos.y + f.hopY, f.pos.z);
      f.root.rotation.y = f.heading;

      // Procedural trot, wobbly baby parade bounce, tail wag, and curled-up rest
      if (moving) {
        const gaitRate = f.isBaby ? clamp(moveSpeed * 2.6, 12, 22) : 9.5;
        f.gaitPhase += dt * gaitRate;
        const swing = Math.sin(f.gaitPhase) * 0.66;
        f.legs[0].rotation.x = swing;
        f.legs[3].rotation.x = swing;
        f.legs[1].rotation.x = -swing;
        f.legs[2].rotation.x = -swing;
        f.body.position.y = Math.abs(Math.sin(f.gaitPhase)) * (f.isBaby ? 0.11 : 0.08);
        f.body.rotation.z = f.isBaby ? Math.sin(f.gaitPhase) * 0.09 : 0;
      } else {
        const restLeg = f.curled * 1.1;
        f.legs[0].rotation.x = lerp(f.legs[0].rotation.x, -restLeg, dt * 8);
        f.legs[1].rotation.x = lerp(f.legs[1].rotation.x, -restLeg, dt * 8);
        f.legs[2].rotation.x = lerp(f.legs[2].rotation.x, restLeg, dt * 8);
        f.legs[3].rotation.x = lerp(f.legs[3].rotation.x, restLeg, dt * 8);
        f.body.position.y = -f.curled * 0.3;
        f.body.rotation.z = lerp(f.body.rotation.z, 0, dt * 8);
      }

      // Expressive tail wag (extra lively when parading or excited!)
      const wagSpeed = f.inParade || f.excitedTimer > 0 || distToPlayer < 8 ? 10.5 : 2.6;
      const wagAmp = f.inParade || f.excitedTimer > 0 || distToPlayer < 8 ? 0.48 : 0.14;
      f.tail.rotation.y = f.curled > 0.4 ? -0.95 * f.curled : Math.sin(time * wagSpeed + f.gaitPhase) * wagAmp;
      f.tail.rotation.x = f.inParade || f.excitedTimer > 0 ? 0.34 : 0.12;
      f.head.rotation.y = f.curled > 0.4 ? -0.75 * f.curled : Math.sin(time * 1.6 + f.home.x) * 0.14;
    }

    // 2. Update Squirrels
    for (const sq of this.squirrels) {
      const distPlayer = sq.pos.distanceTo(foxPos);
      if (distPlayer < 6.8 && sq.state !== 'flee') {
        const away = sq.pos.clone().sub(foxPos);
        away.y = 0;
        if (away.lengthSq() < 0.01) away.set(1, 0, 0);
        away.normalize();
        sq.target.copy(sq.pos).addScaledVector(away, 10 + Math.random() * 5);
        sq.state = 'flee';
        sq.timer = 2.0;
      }

      if (sq.state === 'sit') {
        sq.timer -= dt;
        // Sit upright on hind legs & twitch fluffy tail!
        sq.body.rotation.x = lerp(sq.body.rotation.x, -0.58, dt * 8);
        sq.body.position.y = lerp(sq.body.position.y, 0.08, dt * 8);
        sq.tail.rotation.x = Math.sin(time * 10 + sq.hopPhase) * 0.25;
        if (sq.timer <= 0) {
          const a = Math.random() * Math.PI * 2;
          const r = 3 + Math.random() * 8;
          const tx = sq.home.x + Math.cos(a) * r;
          const tz = sq.home.z + Math.sin(a) * r;
          if (sampleHeight(tx, tz) > 3.0) {
            sq.target.set(tx, sampleHeight(tx, tz), tz);
            sq.state = 'dart';
          }
          sq.timer = 1.8 + Math.random() * 2.5;
        }
      } else {
        const dx = sq.target.x - sq.pos.x;
        const dz = sq.target.z - sq.pos.z;
        const dist = Math.hypot(dx, dz);
        const speed = sq.state === 'flee' ? 8.2 : 4.8;
        sq.body.rotation.x = lerp(sq.body.rotation.x, 0.05, dt * 10);

        if (dist > 0.5 && (sq.state !== 'flee' || sq.timer > 0)) {
          sq.timer -= dt;
          sq.hopPhase += dt * (sq.state === 'flee' ? 20 : 14);
          const step = Math.min(dist, speed * dt);
          sq.pos.x += (dx / dist) * step;
          sq.pos.z += (dz / dist) * step;
          sq.heading = Math.atan2(dx, dz);
          sq.body.position.y = Math.abs(Math.sin(sq.hopPhase)) * 0.28;
          sq.tail.rotation.x = -0.35 + Math.sin(sq.hopPhase) * 0.2;
        } else {
          sq.state = 'sit';
          sq.timer = 1.8 + Math.random() * 3.0;
        }
      }

      sq.pos.y = sampleHeight(sq.pos.x, sq.pos.z);
      sq.root.position.copy(sq.pos);
      sq.root.rotation.y = sq.heading;
    }

    // 3. Update Gulls (smooth takeoff -> seamless tangent-matched coastal soaring, never teleports!)
    for (const g of this.gulls) {
      if (g.mode === 'soar') {
        g.angle += g.speed * dt;
        const nx = g.center.x + Math.cos(g.angle) * g.radius;
        const nz = g.center.z + Math.sin(g.angle) * g.radius;
        const ny = g.altitude + Math.sin(time * 0.75 + g.wingPhase) * 2.0;
        const prevX = g.group.position.x;
        const prevZ = g.group.position.z;
        g.group.position.set(nx, ny, nz);
        g.group.rotation.y = Math.atan2(nx - prevX, nz - prevZ);
        g.group.rotation.x = lerp(g.group.rotation.x, 0, dt * 4);
        const flap = Math.sin(time * 4.2 + g.wingPhase) * 0.34;
        g.leftWing.rotation.z = flap;
        g.rightWing.rotation.z = -flap;
      } else if (g.mode === 'perch') {
        g.leftWing.rotation.z = -0.35;
        g.rightWing.rotation.z = 0.35;
        g.group.rotation.x = 0;
        if (g.group.position.distanceTo(foxPos) < 6.8) {
          this.launchGull(g, foxPos);
        }
      } else {
        g.fleeTimer -= dt;
        g.group.position.addScaledVector(g.vel, dt);
        g.vel.y = Math.max(0.9, g.vel.y - dt * 0.85);
        g.group.rotation.y = Math.atan2(g.vel.x, g.vel.z);
        g.group.rotation.x = clamp(-g.vel.y * 0.06, -0.35, 0.15);
        const flap = Math.sin(time * 16 + g.wingPhase) * 0.78;
        g.leftWing.rotation.z = flap;
        g.rightWing.rotation.z = -flap;
        if (g.fleeTimer <= 0) {
          // Seamlessly enter soaring circle tangent to exact current flight direction & position
          const flightHeading = Math.atan2(g.vel.z, g.vel.x);
          g.angle = flightHeading - Math.PI / 2;
          g.center.set(
            g.group.position.x - Math.cos(g.angle) * g.radius,
            0,
            g.group.position.z - Math.sin(g.angle) * g.radius,
          );
          g.altitude = Math.max(18, g.group.position.y);
          g.mode = 'soar';
        }
      }
    }

    // 4. Update Puffins (waddle along cliffs, take off in whirring flight when approached!)
    for (const p of this.puffins) {
      p.flutterTimer = Math.max(0, p.flutterTimer - dt);

      if (p.flyTimer > 0) {
        p.flyTimer -= dt;
        p.pos.addScaledVector(p.vel, dt);
        p.vel.y -= 3.9 * dt;
        const floor = Math.max(sampleHeight(p.pos.x, p.pos.z), 2.2);
        if (p.vel.y < 0 && p.pos.y <= floor) {
          p.pos.y = floor;
          p.flyTimer = 0;
          p.wanderTarget.copy(p.pos);
          p.waitTimer = 1.5;
        }
        p.heading = Math.atan2(p.vel.x, p.vel.z);
        p.root.rotation.x = clamp(-p.vel.y * 0.08, -0.35, 0.25);
        p.root.rotation.z = 0;
        const flap = Math.sin(time * 28 + p.waddlePhase) * 0.88;
        p.leftWing.rotation.z = flap;
        p.rightWing.rotation.z = -flap;
        p.root.position.copy(p.pos);
        p.root.rotation.y = p.heading;
      } else {
        if (p.hopY > 0 || p.hopVel > 0) {
          p.hopY += p.hopVel * dt;
          p.hopVel -= 18 * dt;
          if (p.hopY <= 0) {
            p.hopY = 0;
            p.hopVel = 0;
          }
        }

        if (p.pos.distanceTo(foxPos) < 5.6) {
          this.launchPuffin(p, foxPos);
        }

        const dx = p.wanderTarget.x - p.pos.x;
        const dz = p.wanderTarget.z - p.pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.35) {
          p.waddlePhase += dt * 9.0;
          const step = Math.min(dist, 1.35 * dt);
          p.pos.x += (dx / dist) * step;
          p.pos.z += (dz / dist) * step;
          p.heading = Math.atan2(dx, dz);
          p.root.rotation.z = Math.sin(p.waddlePhase) * 0.16;
        } else {
          p.root.rotation.z = lerp(p.root.rotation.z, 0, dt * 6);
          p.waitTimer -= dt;
          if (p.waitTimer <= 0) {
            const a = Math.random() * Math.PI * 2;
            const r = 1.5 + Math.random() * 4.5;
            const tx = p.home.x + Math.cos(a) * r;
            const tz = p.home.z + Math.sin(a) * r;
            if (sampleHeight(tx, tz) > 2.4) {
              p.wanderTarget.set(tx, sampleHeight(tx, tz), tz);
            }
            p.waitTimer = 2.0 + Math.random() * 3.5;
          }
        }

        p.root.rotation.x = lerp(p.root.rotation.x, 0, dt * 8);
        const flap = p.flutterTimer > 0 ? Math.sin(time * 26) * 0.85 : -0.65;
        p.leftWing.rotation.z = flap;
        p.rightWing.rotation.z = -flap;

        p.pos.y = sampleHeight(p.pos.x, p.pos.z);
        p.root.position.set(p.pos.x, p.pos.y + p.hopY, p.pos.z);
        p.root.rotation.y = p.heading;
      }
    }

    // 5. Update Sandpipers (skitter above waterline & fly away cleanly when approached!)
    for (const sp of this.sandpipers) {
      if (sp.flyTimer > 0) {
        sp.flyTimer -= dt;
        sp.pos.addScaledVector(sp.vel, dt);
        sp.vel.y -= 3.5 * dt;
        const floor = Math.max(sampleHeight(sp.pos.x, sp.pos.z), 2.15);
        if (sp.vel.y < 0 && sp.pos.y <= floor) {
          sp.pos.y = floor;
          sp.flyTimer = 0;
          sp.target.copy(sp.home);
          sp.waitTimer = 0.8;
        }
        sp.heading = Math.atan2(sp.vel.x, sp.vel.z);
        sp.root.rotation.x = clamp(-sp.vel.y * 0.08, -0.35, 0.25);
        const flap = Math.sin(time * 24 + sp.stepPhase) * 0.85;
        sp.leftWing.rotation.z = flap;
        sp.rightWing.rotation.z = -flap;
        if (sp.flyTimer <= 0 && sp.pos.y <= floor + 0.1) {
          sp.target.copy(sp.home);
        }
      } else {
        // Fly away cleanly when the fox approaches on the beach!
        if (sp.pos.distanceTo(foxPos) < 6.2) {
          this.launchSandpiper(sp, foxPos);
        } else {
          sp.leftWing.rotation.z = -0.5;
          sp.rightWing.rotation.z = 0.5;
          const dx = sp.target.x - sp.pos.x;
          const dz = sp.target.z - sp.pos.z;
          const dist = Math.hypot(dx, dz);
          if (dist > 0.3) {
            sp.stepPhase += dt * 22;
            const step = Math.min(dist, 4.4 * dt);
            const candX = sp.pos.x + (dx / dist) * step;
            const candZ = sp.pos.z + (dz / dist) * step;
            if (sampleHeight(candX, candZ) >= 2.08) {
              sp.pos.x = candX;
              sp.pos.z = candZ;
            } else {
              sp.target.copy(sp.home);
            }
            sp.heading = Math.atan2(dx, dz);
          } else {
            sp.waitTimer -= dt;
            if (sp.waitTimer <= 0) {
              for (let tries = 0; tries < 6; tries++) {
                const a = Math.random() * Math.PI * 2;
                const r = 2 + Math.random() * 7;
                const tx = sp.home.x + Math.cos(a) * r;
                const tz = sp.home.z + Math.sin(a) * r;
                if (sampleHeight(tx, tz) >= 2.15) {
                  sp.target.set(tx, sampleHeight(tx, tz), tz);
                  break;
                }
              }
              sp.waitTimer = 0.5 + Math.random() * 1.4;
            }
          }
          sp.pos.y = sampleHeight(sp.pos.x, sp.pos.z);
          sp.root.rotation.x = dist <= 0.3 ? Math.max(0, Math.sin(time * 5 + sp.stepPhase)) * 0.45 : 0.08;
        }
      }
      sp.root.position.copy(sp.pos);
      sp.root.rotation.y = sp.heading;
    }

    // 6. Update Coastal Herons (smooth takeoff -> seamless sweeping glide -> gentle landing!)
    for (const h of this.herons) {
      if (h.mode === 'wade') {
        h.pos.y = sampleHeight(h.pos.x, h.pos.z);
        h.root.position.copy(h.pos);
        h.root.rotation.y = h.heading;
        h.root.rotation.x = lerp(h.root.rotation.x, 0, dt * 5);
        h.neck.rotation.x = Math.sin(time * 0.8 + h.phase) * 0.14;
        h.leftWing.rotation.z = -0.7;
        h.rightWing.rotation.z = 0.7;
        if (h.pos.distanceTo(foxPos) < 7.5) {
          this.launchHeron(h, foxPos);
        }
      } else if (h.mode === 'takeoff') {
        h.stateTimer -= dt;
        h.pos.addScaledVector(h.vel, dt);
        h.vel.y = Math.max(1.2, h.vel.y - dt * 0.75);
        h.heading = Math.atan2(h.vel.x, h.vel.z);
        h.root.position.copy(h.pos);
        h.root.rotation.y = h.heading;
        h.root.rotation.x = clamp(-h.vel.y * 0.06, -0.32, 0.15);
        h.neck.rotation.x = 0.45; // Extend graceful neck forward in flight
        const flap = Math.sin(time * 8.2 + h.phase) * 0.68;
        h.leftWing.rotation.z = flap;
        h.rightWing.rotation.z = -flap;
        if (h.stateTimer <= 0) {
          // Transition seamlessly into coastal glide circle tangent to current velocity
          const flightHeading = Math.atan2(h.vel.z, h.vel.x);
          h.angle = flightHeading - Math.PI / 2;
          h.center.set(
            h.pos.x - Math.cos(h.angle) * h.orbitRadius,
            0,
            h.pos.z - Math.sin(h.angle) * h.orbitRadius,
          );
          h.altitude = Math.max(13, h.pos.y);
          h.mode = 'glide';
          h.stateTimer = 7.5;
        }
      } else if (h.mode === 'glide') {
        h.stateTimer -= dt;
        h.angle += 0.3 * dt;
        const nx = h.center.x + Math.cos(h.angle) * h.orbitRadius;
        const nz = h.center.z + Math.sin(h.angle) * h.orbitRadius;
        const ny = h.altitude + Math.sin(time * 1.3 + h.phase) * 1.2;
        const prevX = h.pos.x;
        const prevZ = h.pos.z;
        h.pos.set(nx, lerp(h.pos.y, ny, dt * 2.0), nz);
        h.heading = Math.atan2(nx - prevX, nz - prevZ);
        h.root.position.copy(h.pos);
        h.root.rotation.y = h.heading;
        h.root.rotation.x = lerp(h.root.rotation.x, 0, dt * 4);
        h.neck.rotation.x = 0.35;
        const flap = Math.sin(time * 4.8 + h.phase) * 0.42;
        h.leftWing.rotation.z = flap;
        h.rightWing.rotation.z = -flap;
        if (h.stateTimer <= 0) {
          h.mode = 'land';
        }
      } else {
        // Gentle descending glide back to its wading home
        const toHome = h.home.clone().sub(h.pos);
        const dist = toHome.length();
        if (dist < 0.7) {
          h.pos.copy(h.home);
          h.mode = 'wade';
        } else {
          toHome.normalize();
          const step = Math.min(dist, 7.2 * dt);
          h.pos.addScaledVector(toHome, step);
          const minY = sampleHeight(h.pos.x, h.pos.z);
          if (h.pos.y < minY) h.pos.y = minY;
          h.heading = Math.atan2(toHome.x, toHome.z);
          h.root.position.copy(h.pos);
          h.root.rotation.y = h.heading;
          h.root.rotation.x = 0.14;
          const flap = Math.sin(time * 7.0 + h.phase) * 0.55;
          h.leftWing.rotation.z = flap;
          h.rightWing.rotation.z = -flap;
        }
      }
    }

    // 7. Update Tide-Pool Crabs
    for (const c of this.crabs) {
      if (c.pos.distanceTo(foxPos) < 3.4 && c.scaredTimer <= 0) {
        const away = c.pos.clone().sub(foxPos);
        away.y = 0;
        away.normalize();
        c.vel.set(away.x * 3.2, 0, away.z * 3.2);
        c.scaredTimer = 2.0;
      }
      if (c.scaredTimer > 0) {
        c.scaredTimer -= dt;
        c.pos.addScaledVector(c.vel, dt);
        c.vel.multiplyScalar(Math.max(0, 1 - dt * 1.6));
      } else {
        const toHome = c.home.clone().sub(c.pos);
        toHome.y = 0;
        if (toHome.length() > 1.4) {
          toHome.normalize();
          c.pos.addScaledVector(toHome, dt * 0.75);
        } else {
          c.pos.x += Math.sin(time * 0.9 + c.phase) * dt * 0.25;
        }
      }
      c.pos.y = sampleHeight(c.pos.x, c.pos.z) + 0.1;
      c.mesh.position.copy(c.pos);
      c.mesh.rotation.y = Math.sin(time * 6 + c.phase) * 0.18;
    }

    // 8. Animate miniature reply-yip soundwave rings
    for (let i = this.miniRings.length - 1; i >= 0; i--) {
      const r = this.miniRings[i];
      r.age += dt;
      const t = r.age / r.maxAge;
      if (t >= 1) {
        this.group.remove(r.mesh);
        r.mesh.geometry.dispose();
        r.mat.dispose();
        this.miniRings.splice(i, 1);
      } else {
        const sc = 1 + t * 11;
        r.mesh.scale.set(sc, 1, sc);
        r.mat.opacity = (1 - t) * (1 - t) * 0.85;
      }
    }
  }
}

// Keep TypeScript happy if getZone is used for future biome queries
void getZone;
void clamp;
