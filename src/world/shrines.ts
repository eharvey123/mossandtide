import * as THREE from 'three';
import { clamp, lerp } from './noise';
import { FOX_DEN_ENTRANCE_XZ, FOX_DEN_XZ, isInsideFoxDen, sampleHeight, TerrainSystem, ZoneId } from './terrain';

export interface ShrineData {
  id: number;
  name: string;
  zone: ZoneId;
  position: THREE.Vector3;
  awakened: boolean;
  awakenAnim: number; // 0..1
  crystal: THREE.Mesh;
  crystalMat: THREE.MeshStandardMaterial;
  halo: THREE.Mesh;
  haloMat: THREE.MeshBasicMaterial;
  light: THREE.PointLight;
  wisps: THREE.Group;
  chimeTimer: number;
}

export class ShrineAndScentSystem {
  public readonly group = new THREE.Group();
  public readonly shrines: ShrineData[] = [];

  // Scent Vision windborne ribbon particles
  private readonly scentParticles: THREE.Points;
  private readonly scentMat: THREE.PointsMaterial;
  private readonly scentCount = 320;
  private readonly scentProgress: Float32Array;
  private readonly scentLane: Float32Array;
  private scentAlpha = 0;
  private readonly denEntrancePos = new THREE.Vector3(
    FOX_DEN_ENTRANCE_XZ.x,
    sampleHeight(FOX_DEN_ENTRANCE_XZ.x, FOX_DEN_ENTRANCE_XZ.z),
    FOX_DEN_ENTRANCE_XZ.z,
  );
  private readonly denCenterPos = new THREE.Vector3(
    FOX_DEN_XZ.x,
    sampleHeight(FOX_DEN_XZ.x, FOX_DEN_XZ.z),
    FOX_DEN_XZ.z,
  );
  private readonly shrineTint = new THREE.Color('#ffffff');
  private readonly denWarmTint = new THREE.Color('#ffd38a');

  // Awakening burst particles
  private readonly burstParticles: {
    points: THREE.Points;
    velocities: Float32Array;
    age: number;
    mat: THREE.PointsMaterial;
  }[] = [];

  constructor(terrain: TerrainSystem) {
    const specs: { name: string; zone: ZoneId; x: number; z: number }[] = [
      { name: 'Driftwood Tide Shrine', zone: 'cove', x: -52, z: 62 },
      { name: 'Mossy Canopy Spirit', zone: 'canopy', x: -54, z: -52 },
      { name: 'Overlook Wind Monolith', zone: 'overlook', x: 94, z: -22 },
      { name: 'Sunken Arch Tide Altar', zone: 'arch', x: 24, z: -158 },
    ];

    specs.forEach((spec, idx) => {
      const y = sampleHeight(spec.x, spec.z);
      const pos = new THREE.Vector3(spec.x, y, spec.z);
      const shrine = this.createShrineMesh(idx, spec.name, spec.zone, pos);
      this.shrines.push(shrine);

      terrain.addCollider({
        x: spec.x,
        z: spec.z,
        radius: 1.55,
        baseY: y - 0.5,
        topY: y + 3.2,
        walkableTop: false,
      });
    });

    // Scent Vision ribbon particle system
    this.scentProgress = new Float32Array(this.scentCount);
    this.scentLane = new Float32Array(this.scentCount);
    const positions = new Float32Array(this.scentCount * 3);
    const colors = new Float32Array(this.scentCount * 3);
    const cCyan = new THREE.Color('#7fffe0');
    const cGold = new THREE.Color('#ffe09e');
    const tmp = new THREE.Color();

    for (let i = 0; i < this.scentCount; i++) {
      this.scentProgress[i] = i / this.scentCount;
      this.scentLane[i] = (i % 3) - 1; // -1, 0, +1 ribbon strands
      tmp.copy(cCyan).lerp(cGold, (i % 7) / 6);
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    this.scentMat = new THREE.PointsMaterial({
      size: 0.62,
      vertexColors: true,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    this.scentParticles = new THREE.Points(geo, this.scentMat);
    this.scentParticles.frustumCulled = false;
    this.group.add(this.scentParticles);
  }

  private createShrineMesh(id: number, name: string, zone: ZoneId, pos: THREE.Vector3): ShrineData {
    const root = new THREE.Group();
    root.position.copy(pos);

    const stoneMat = new THREE.MeshStandardMaterial({
      color: '#5a666c',
      roughness: 0.9,
      flatShading: true,
    });
    const mossMat = new THREE.MeshStandardMaterial({
      color: '#3f7349',
      roughness: 0.92,
      flatShading: true,
    });

    // Stepped mossy cairn base
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.85, 0.7, 7), stoneMat);
    base.position.y = 0.25;
    base.castShadow = true;
    base.receiveShadow = true;
    root.add(base);

    const mossRing = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.58, 0.22, 7), mossMat);
    mossRing.position.y = 0.56;
    root.add(mossRing);

    // Carved standing shrine arch / pillars
    const pillarGeo = new THREE.BoxGeometry(0.42, 2.8, 0.48);
    const pL = new THREE.Mesh(pillarGeo, stoneMat);
    pL.position.set(-0.88, 1.85, 0);
    pL.rotation.z = -0.08;
    pL.castShadow = true;
    const pR = new THREE.Mesh(pillarGeo, stoneMat);
    pR.position.set(0.88, 1.85, 0);
    pR.rotation.z = 0.08;
    pR.castShadow = true;

    const lintel = new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.42, 0.62), stoneMat);
    lintel.position.set(0, 3.25, 0);
    lintel.castShadow = true;
    root.add(pL, pR, lintel);

    // Floating spirit crystal
    const crystalMat = new THREE.MeshStandardMaterial({
      color: '#569c99',
      emissive: '#38b5a6',
      emissiveIntensity: 0.45,
      roughness: 0.25,
      metalness: 0.15,
      flatShading: true,
    });
    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.46, 0), crystalMat);
    crystal.position.set(0, 1.95, 0);
    crystal.scale.set(0.85, 1.45, 0.85);
    root.add(crystal);

    // Subtle ground rune halo
    const haloGeo = new THREE.RingGeometry(1.9, 2.25, 28);
    haloGeo.rotateX(-Math.PI / 2);
    const haloMat = new THREE.MeshBasicMaterial({
      color: '#6bf2d6',
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const halo = new THREE.Mesh(haloGeo, haloMat);
    halo.position.y = 0.14;
    root.add(halo);

    // Orbiting spirit wisps (visible when awakened)
    const wisps = new THREE.Group();
    const wispGeo = new THREE.OctahedronGeometry(0.14, 0);
    const wispMat = new THREE.MeshBasicMaterial({ color: '#ffefc2' });
    for (let i = 0; i < 4; i++) {
      const w = new THREE.Mesh(wispGeo, wispMat);
      const a = (i / 4) * Math.PI * 2;
      w.position.set(Math.cos(a) * 1.4, 2.0 + (i % 2) * 0.6, Math.sin(a) * 1.4);
      wisps.add(w);
    }
    wisps.visible = false;
    root.add(wisps);

    // Warm spirit point light
    const light = new THREE.PointLight('#7fffe0', 0.8, 16, 1.6);
    light.position.set(0, 2.2, 0);
    root.add(light);

    this.group.add(root);

    return {
      id,
      name,
      zone,
      position: pos,
      awakened: false,
      awakenAnim: 0,
      crystal,
      crystalMat,
      halo,
      haloMat,
      light,
      wisps,
      chimeTimer: 0,
    };
  }

  public getPositions(): THREE.Vector3[] {
    return this.shrines.map((s) => s.position);
  }

  public getAwakenedCount(): number {
    let count = 0;
    for (const s of this.shrines) {
      if (s.awakened) count++;
    }
    return count;
  }

  public getNearestUnawakenedShrine(foxPos: THREE.Vector3): ShrineData | null {
    const awakenedCount = this.getAwakenedCount();
    let best: ShrineData | null = null;
    let bestDist = Infinity;

    for (const s of this.shrines) {
      if (s.awakened) continue;
      // Don't guide to Sunken Arch until the first 3 shrines lower the tide
      if (s.zone === 'arch' && awakenedCount < 3) continue;
      const d = s.position.distanceTo(foxPos);
      if (d < bestDist) {
        bestDist = d;
        best = s;
      }
    }
    return best;
  }

  public getNearestShrine(foxPos: THREE.Vector3, maxDist: number): ShrineData | null {
    let best: ShrineData | null = null;
    let bestDist = maxDist;
    for (const s of this.shrines) {
      const d = s.position.distanceTo(foxPos);
      if (d < bestDist) {
        bestDist = d;
        best = s;
      }
    }
    return best;
  }

  /**
   * Called when the fox Yips/Barks. Returns the newly awakened shrine if one was within range,
   * or chimes an already-awakened shrine.
   */
  public handleFoxYip(origin: THREE.Vector3): { awakened: ShrineData | null; chimed: ShrineData | null } {
    for (const s of this.shrines) {
      const dist = s.position.distanceTo(origin);
      if (dist < 9.5) {
        if (!s.awakened) {
          s.awakened = true;
          s.wisps.visible = true;
          s.chimeTimer = 1.2;
          this.spawnAwakeningBurst(s.position);
          return { awakened: s, chimed: null };
        } else {
          s.chimeTimer = 1.0;
          return { awakened: null, chimed: s };
        }
      }
    }
    return { awakened: null, chimed: null };
  }

  private spawnAwakeningBurst(center: THREE.Vector3): void {
    const count = 65;
    const positions = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * 1.6;
      positions[i * 3] = center.x + Math.cos(a) * r;
      positions[i * 3 + 1] = center.y + 1.2 + Math.random() * 1.4;
      positions[i * 3 + 2] = center.z + Math.sin(a) * r;

      velocities[i * 3] = Math.cos(a) * (1.5 + Math.random() * 2.5);
      velocities[i * 3 + 1] = 3.5 + Math.random() * 5.0;
      velocities[i * 3 + 2] = Math.sin(a) * (1.5 + Math.random() * 2.5);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: '#fff1b8',
      size: 0.45,
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const points = new THREE.Points(geo, mat);
    this.group.add(points);
    this.burstParticles.push({ points, velocities, age: 0, mat });
  }

  public update(dt: number, time: number, foxPos: THREE.Vector3, scentHeld: boolean): THREE.Vector3 | null {
    // 1. Animate each shrine
    for (const s of this.shrines) {
      s.chimeTimer = Math.max(0, s.chimeTimer - dt);
      if (s.awakened) {
        s.awakenAnim = Math.min(1, s.awakenAnim + dt * 0.9);
      }

      const bob = Math.sin(time * (s.awakened ? 2.4 : 1.3) + s.id * 1.5) * 0.18;
      const chimeBoost = s.chimeTimer * 0.25;
      s.crystal.position.y = 1.95 + s.awakenAnim * 0.55 + bob + chimeBoost;
      s.crystal.rotation.y += dt * (s.awakened ? 1.5 : 0.45);

      // Glow intensifies on awakening (selective bloom picks this up)
      const targetEmissive = s.awakened ? 2.6 + Math.sin(time * 3) * 0.35 : 0.45 + Math.sin(time * 2 + s.id) * 0.15;
      s.crystalMat.emissiveIntensity = lerp(s.crystalMat.emissiveIntensity, targetEmissive + chimeBoost * 2.0, dt * 4);
      if (s.awakened) {
        s.crystalMat.color.lerp(new THREE.Color('#ffe9a8'), dt * 2.5);
        s.crystalMat.emissive.lerp(new THREE.Color('#7fffe0'), dt * 2.5);
      }

      s.light.intensity = lerp(s.light.intensity, s.awakened ? 4.2 : 0.75, dt * 3);
      s.haloMat.opacity = s.awakened ? 0.58 + Math.sin(time * 2.5) * 0.12 : 0.22 + Math.sin(time * 1.8) * 0.08;
      s.halo.rotation.z = time * (s.awakened ? 0.4 : 0.12);

      if (s.wisps.visible) {
        s.wisps.rotation.y = time * 1.15;
        s.wisps.position.y = Math.sin(time * 1.7) * 0.22;
      }
    }

    // 2. Update Scent Vision windborne ribbons:
    // Guide toward the nearest undiscovered shrine, and once all shrines are awakened,
    // carry a warm hearth-scent trail leading home to The Fox Den!
    const targetShrine = this.getNearestUnawakenedShrine(foxPos);
    const guidingToDen =
      !targetShrine && this.getAwakenedCount() >= this.shrines.length && !isInsideFoxDen(foxPos.x, foxPos.z, foxPos.y);

    let scentTargetPos: THREE.Vector3 | null = null;
    if (targetShrine) {
      scentTargetPos = targetShrine.position;
    } else if (guidingToDen) {
      // Guide into the south root archway first, then right to the warm leafy nest once near the entrance
      const distToEntrance = Math.hypot(foxPos.x - this.denEntrancePos.x, foxPos.z - this.denEntrancePos.z);
      scentTargetPos = distToEntrance > 10 ? this.denEntrancePos : this.denCenterPos;
    }

    const targetAlpha = scentTargetPos ? (scentHeld ? 0.92 : 0.0) : 0.0;
    this.scentAlpha = lerp(this.scentAlpha, targetAlpha, Math.min(1, dt * 4.5));
    this.scentMat.opacity = this.scentAlpha;
    this.scentMat.color.lerp(guidingToDen ? this.denWarmTint : this.shrineTint, Math.min(1, dt * 3.5));

    let scentLeadPoint: THREE.Vector3 | null = null;

    if (scentTargetPos && this.scentAlpha > 0.01) {
      const posAttr = this.scentParticles.geometry.attributes.position as THREE.BufferAttribute;
      const start = scentTargetPos;
      const end = foxPos;
      const totalDist = start.distanceTo(end);
      const dirX = (end.x - start.x) / (totalDist || 1);
      const dirZ = (end.z - start.z) / (totalDist || 1);
      const perpX = -dirZ;
      const perpZ = dirX;

      // Return a point ~8m ahead along the scent trail for the fox's Head Look-At
      const leadT = clamp(1 - 8 / Math.max(8, totalDist), 0, 1);
      const leadX = lerp(start.x, end.x, leadT);
      const leadZ = lerp(start.z, end.z, leadT);
      scentLeadPoint = new THREE.Vector3(leadX, sampleHeight(leadX, leadZ) + 1.6, leadZ);

      for (let i = 0; i < this.scentCount; i++) {
        // Particles drift on the wind FROM the shrine TOWARD the fox
        this.scentProgress[i] += dt * (0.18 + (i % 5) * 0.015);
        if (this.scentProgress[i] > 1) this.scentProgress[i] -= 1;

        const t = this.scentProgress[i];
        const lane = this.scentLane[i];

        // Taper ribbon gently at endpoints and sway sinuously in the breeze
        const env = Math.sin(t * Math.PI);
        const sway = Math.sin(t * 10.0 - time * 2.6 + lane * 1.4) * (1.6 + env * 2.2) + lane * 0.9 * env;

        const px = lerp(start.x, end.x, t) + perpX * sway;
        const pz = lerp(start.z, end.z, t) + perpZ * sway;
        const groundY = Math.max(sampleHeight(px, pz), 1.0);
        const py = groundY + 1.35 + env * 1.45 + Math.cos(t * 8.0 - time * 2.2 + lane) * 0.45;

        posAttr.setXYZ(i, px, py, pz);
      }
      posAttr.needsUpdate = true;
    }

    // 3. Update awakening burst particles
    for (let i = this.burstParticles.length - 1; i >= 0; i--) {
      const b = this.burstParticles[i];
      b.age += dt;
      if (b.age > 2.6) {
        this.group.remove(b.points);
        b.points.geometry.dispose();
        b.mat.dispose();
        this.burstParticles.splice(i, 1);
      } else {
        const attr = b.points.geometry.attributes.position as THREE.BufferAttribute;
        for (let k = 0; k < attr.count; k++) {
          attr.setXYZ(
            k,
            attr.getX(k) + b.velocities[k * 3] * dt,
            attr.getY(k) + b.velocities[k * 3 + 1] * dt,
            attr.getZ(k) + b.velocities[k * 3 + 2] * dt,
          );
          b.velocities[k * 3 + 1] -= 1.8 * dt;
        }
        attr.needsUpdate = true;
        b.mat.opacity = 1 - b.age / 2.6;
      }
    }

    return scentHeld ? scentLeadPoint : null;
  }
}
