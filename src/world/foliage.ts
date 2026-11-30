import * as THREE from 'three';
import { clamp, mulberry32 } from './noise';
import { FOX_DEN_ENTRANCE_XZ, FOX_DEN_XZ, getZone, sampleHeight, sampleNormal, SPAWN_XZ, TerrainSystem } from './terrain';

export class WorldEnvironment {
  public readonly group = new THREE.Group();
  public readonly grassUniforms: {
    uTime: { value: number };
    uFoxPos: { value: THREE.Vector3 };
    uSunDir: { value: THREE.Vector3 };
    uFogColor: { value: THREE.Color };
    uFogDensity: { value: number };
    uGoldTint: { value: number };
  };

  private readonly fireflies: THREE.Points;
  private readonly fireflyBasePos: Float32Array;

  constructor(terrain: TerrainSystem, shrinePositions: THREE.Vector3[], mobile = false) {
    const rand = mulberry32(42019);

    this.grassUniforms = {
      uTime: { value: 0 },
      uFoxPos: { value: new THREE.Vector3(0, 0, 0) },
      uSunDir: { value: new THREE.Vector3(0.4, 0.6, -0.5).normalize() },
      uFogColor: { value: new THREE.Color('#b6cbd6') },
      uFogDensity: { value: 0.0052 },
      uGoldTint: { value: 0 },
    };

    const isProtectedSpot = (x: number, z: number, shrineDist = 7.5, denDist = 13.5): boolean => {
      for (const s of shrinePositions) {
        if (Math.hypot(x - s.x, z - s.z) < shrineDist) return true;
      }
      // Keep the Fox Den dome, interior chamber, and south entryway open
      if (Math.hypot(x - FOX_DEN_XZ.x, z - FOX_DEN_XZ.z) < denDist) return true;
      if (Math.hypot(x - FOX_DEN_ENTRANCE_XZ.x, z - (FOX_DEN_ENTRANCE_XZ.z + 2)) < 9.5) return true;
      // Keep Driftwood Cove starting beach open
      if (Math.hypot(x - SPAWN_XZ.x, z - SPAWN_XZ.z) < 11) return true;
      return false;
    };

    this.buildSunkenArch(terrain);
    this.buildEvergreens(terrain, rand, isProtectedSpot);
    this.buildBoulders(terrain, rand, isProtectedSpot);
    this.buildDriftwoodAndLogs(terrain);
    this.buildFerns(rand, isProtectedSpot);
    this.buildInstancedWindGrass(rand, isProtectedSpot, mobile ? 12000 : 28000);

    const { points, basePos } = this.buildFireflies(rand, shrinePositions);
    this.fireflies = points;
    this.fireflyBasePos = basePos;
    this.group.add(this.fireflies);
  }

  private buildSunkenArch(terrain: TerrainSystem): void {
    const archGroup = new THREE.Group();
    const rockMat = new THREE.MeshStandardMaterial({
      color: '#525f68',
      roughness: 0.92,
      flatShading: true,
    });
    const mossCapMat = new THREE.MeshStandardMaterial({
      color: '#3f6e42',
      roughness: 0.9,
      flatShading: true,
    });

    // Dramatic stone sea arch spanning over The Sunken Arch at (24, -155)
    const archCenterX = 24;
    const archCenterZ = -154;
    const segments = 13;
    const span = 16.5;
    const height = 15.2;

    for (let i = 0; i < segments; i++) {
      const t = i / (segments - 1);
      const angle = t * Math.PI;
      const x = archCenterX + Math.cos(angle) * span;
      const y = 1.8 + Math.sin(angle) * height;
      const z = archCenterZ + Math.sin(angle * 2) * 1.4;

      const block = new THREE.Mesh(new THREE.DodecahedronGeometry(4.2, 0), rockMat);
      block.position.set(x, y, z);
      block.scale.set(1.2, 1.08 + (1 - Math.sin(angle)) * 0.48, 1.4);
      block.rotation.set(t * 1.4, i * 0.6, angle - Math.PI / 2);
      block.castShadow = true;
      block.receiveShadow = true;
      archGroup.add(block);

      if (Math.sin(angle) > 0.7) {
        const cap = new THREE.Mesh(new THREE.DodecahedronGeometry(3.0, 0), mossCapMat);
        cap.position.set(x, y + 2.6, z);
        cap.scale.set(1.35, 0.45, 1.25);
        archGroup.add(cap);
      }

      if (i === 0 || i === segments - 1) {
        terrain.addCollider({
          x,
          z,
          radius: 4.9,
          baseY: -2,
          topY: 12,
          walkableTop: false,
        });
      }
    }

    // Cavern back-wall rocks framing Shrine #4 behind the arch
    const backRocks = [
      { x: 12, z: -168, r: 6.2, sy: 1.85 },
      { x: 24, z: -171, r: 7.0, sy: 1.95 },
      { x: 36, z: -168, r: 6.0, sy: 1.8 },
    ];
    for (const br of backRocks) {
      const m = new THREE.Mesh(new THREE.DodecahedronGeometry(br.r, 0), rockMat);
      const y = sampleHeight(br.x, br.z);
      m.position.set(br.x, y + br.r * 0.48, br.z);
      m.scale.set(1.2, br.sy, 1.1);
      m.castShadow = true;
      m.receiveShadow = true;
      archGroup.add(m);
      terrain.addCollider({
        x: br.x,
        z: br.z,
        radius: br.r * 1.05,
        baseY: y - 2,
        topY: y + br.r * 1.8,
        walkableTop: false,
      });
    }

    this.group.add(archGroup);
  }

  private buildEvergreens(
    terrain: TerrainSystem,
    rand: () => number,
    isProtectedSpot: (x: number, z: number, shrineDist?: number, denDist?: number) => boolean,
  ): void {
    const placements: { x: number; y: number; z: number; scale: number; rot: number }[] = [];
    const norm = new THREE.Vector3();

    for (let attempt = 0; attempt < 3600 && placements.length < 340; attempt++) {
      const x = (rand() - 0.5) * 380;
      const z = (rand() - 0.5) * 380;
      const y = sampleHeight(x, z);
      if (y < 3.6) continue;
      const zone = getZone(x, z);
      if (zone === 'arch' || zone === 'den') continue;
      if (zone === 'overlook' && y > 15.5) continue; // Keep overlook summit open for vistas
      if (zone === 'cove' && rand() < 0.72) continue;
      if (isProtectedSpot(x, z, 9.5, 14.5)) continue;

      sampleNormal(x, z, norm);
      if (norm.y < 0.78) continue;

      let tooClose = false;
      for (const p of placements) {
        if (Math.hypot(p.x - x, p.z - z) < 5.6) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      const scale = zone === 'canopy' ? 1.15 + rand() * 1.1 : 0.82 + rand() * 0.75;
      placements.push({ x, y, z, scale, rot: rand() * Math.PI * 2 });
    }

    const trunkGeo = new THREE.CylinderGeometry(0.18, 0.38, 3.6, 6);
    trunkGeo.translate(0, 1.8, 0);
    const trunkMat = new THREE.MeshStandardMaterial({
      color: '#4e3b2e',
      roughness: 0.95,
      flatShading: true,
    });
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, placements.length);
    trunks.castShadow = true;
    trunks.receiveShadow = true;

    const canopyGeo = this.createPineCanopyGeometry();
    const canopyMat = new THREE.MeshStandardMaterial({
      color: '#254a36',
      roughness: 0.88,
      flatShading: true,
    });
    const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, placements.length);
    canopies.castShadow = true;
    canopies.receiveShadow = true;

    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    placements.forEach((p, i) => {
      dummy.position.set(p.x, p.y - 0.25, p.z);
      dummy.rotation.set((rand() - 0.5) * 0.08, p.rot, (rand() - 0.5) * 0.08);
      dummy.scale.set(p.scale, p.scale * (0.92 + rand() * 0.25), p.scale);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
      canopies.setMatrixAt(i, dummy.matrix);

      color.setHSL(0.39 + (rand() - 0.5) * 0.04, 0.36 + rand() * 0.1, 0.2 + rand() * 0.08);
      canopies.setColorAt(i, color);

      terrain.addCollider({
        x: p.x,
        z: p.z,
        radius: 0.48 * p.scale,
        baseY: p.y - 1,
        topY: p.y + 4 * p.scale,
        walkableTop: false,
      });
    });

    trunks.instanceMatrix.needsUpdate = true;
    canopies.instanceMatrix.needsUpdate = true;
    if (canopies.instanceColor) canopies.instanceColor.needsUpdate = true;

    this.group.add(trunks, canopies);
  }

  private createPineCanopyGeometry(): THREE.BufferGeometry {
    const tiers = [
      { r: 2.35, h: 3.3, y: 3.4 },
      { r: 1.85, h: 3.0, y: 5.2 },
      { r: 1.25, h: 2.6, y: 6.9 },
    ];
    const positions: number[] = [];
    for (const tier of tiers) {
      const cone = new THREE.ConeGeometry(tier.r, tier.h, 7, 1);
      cone.translate(0, tier.y, 0);
      const nonIndexed = cone.toNonIndexed();
      const attr = nonIndexed.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < attr.count; i++) {
        positions.push(attr.getX(i), attr.getY(i), attr.getZ(i));
      }
      cone.dispose();
      nonIndexed.dispose();
    }
    const merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    merged.computeVertexNormals();
    return merged;
  }

  private buildBoulders(
    terrain: TerrainSystem,
    rand: () => number,
    isProtectedSpot: (x: number, z: number, shrineDist?: number, denDist?: number) => boolean,
  ): void {
    const rocks: { x: number; y: number; z: number; sx: number; sy: number; sz: number; rotY: number }[] = [];

    for (let attempt = 0; attempt < 1500 && rocks.length < 190; attempt++) {
      const x = (rand() - 0.5) * 380;
      const z = (rand() - 0.5) * 380;
      const y = sampleHeight(x, z);
      if (y < 0.2 || y > 22.5) continue;
      if (isProtectedSpot(x, z, 7.2, 13.0)) continue;
      // Keep the sandbar path clear
      if (z < -68 && z > -136 && Math.abs(x - 17) < 16) continue;

      const s = 0.8 + rand() * 2.2;
      rocks.push({
        x,
        y,
        z,
        sx: s * (0.85 + rand() * 0.5),
        sy: s * (0.55 + rand() * 0.45),
        sz: s * (0.85 + rand() * 0.5),
        rotY: rand() * Math.PI * 2,
      });
    }

    const rockGeo = new THREE.DodecahedronGeometry(1, 0);
    const rockMat = new THREE.MeshStandardMaterial({
      color: '#636f75',
      roughness: 0.92,
      flatShading: true,
    });
    const inst = new THREE.InstancedMesh(rockGeo, rockMat, rocks.length);
    inst.castShadow = true;
    inst.receiveShadow = true;

    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    rocks.forEach((r, i) => {
      dummy.position.set(r.x, r.y + r.sy * 0.28, r.z);
      dummy.rotation.set((rand() - 0.5) * 0.35, r.rotY, (rand() - 0.5) * 0.35);
      dummy.scale.set(r.sx, r.sy, r.sz);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);

      const zone = getZone(r.x, r.z);
      col.set(zone === 'canopy' ? '#4f6458' : '#657178');
      col.offsetHSL(0, 0, (rand() - 0.5) * 0.08);
      inst.setColorAt(i, col);

      const radius = Math.max(r.sx, r.sz) * 0.96;
      terrain.addCollider({
        x: r.x,
        z: r.z,
        radius,
        baseY: r.y - 0.5,
        topY: r.y + r.sy * 1.18,
        walkableTop: true,
      });
    });

    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    this.group.add(inst);
  }

  private buildDriftwoodAndLogs(terrain: TerrainSystem): void {
    const logs = [
      // Driftwood Cove jumpable bleached logs near spawn (-70, 84) -> Shrine #1 (-52, 62)
      { x: -62, z: 75, len: 5.8, r: 0.44, rotY: 0.65, color: '#b8aa96' },
      { x: -78, z: 72, len: 5.0, r: 0.38, rotY: -0.42, color: '#bfb29f' },
      { x: -50, z: 78, len: 6.2, r: 0.42, rotY: 1.15, color: '#b4a590' },
      { x: -66, z: 62, len: 5.4, r: 0.4, rotY: 0.2, color: '#bab09e' },
      // Fallen nurse logs in The Mossy Canopy & near the Fox Den trails
      { x: -34, z: -22, len: 7.4, r: 0.56, rotY: 0.35, color: '#4d573e' },
      { x: -62, z: -36, len: 6.8, r: 0.52, rotY: -0.9, color: '#48523a' },
      { x: -24, z: -52, len: 7.2, r: 0.54, rotY: 1.4, color: '#4b563c' },
      { x: -16, z: 36, len: 6.2, r: 0.48, rotY: 0.85, color: '#555d42' },
      { x: 14, z: -18, len: 6.8, r: 0.52, rotY: -0.5, color: '#4d583e' },
    ];

    const logGeo = new THREE.CylinderGeometry(0.82, 1.0, 1, 7);
    logGeo.rotateZ(Math.PI / 2);
    const logMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.94,
      flatShading: true,
    });
    const inst = new THREE.InstancedMesh(logGeo, logMat, logs.length);
    inst.castShadow = true;
    inst.receiveShadow = true;

    const dummy = new THREE.Object3D();
    const col = new THREE.Color();

    logs.forEach((l, i) => {
      const y = sampleHeight(l.x, l.z);
      dummy.position.set(l.x, y + l.r * 0.62, l.z);
      dummy.rotation.set(0, l.rotY, 0);
      dummy.scale.set(l.len, l.r, l.r);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      col.set(l.color);
      inst.setColorAt(i, col);

      const dx = Math.cos(l.rotY);
      const dz = -Math.sin(l.rotY);
      for (const offset of [-l.len * 0.4, -l.len * 0.2, 0, l.len * 0.2, l.len * 0.4]) {
        const cx = l.x + dx * offset;
        const cz = l.z + dz * offset;
        const cy = sampleHeight(cx, cz);
        terrain.addCollider({
          x: cx,
          z: cz,
          radius: l.r * 1.18,
          baseY: cy - 0.3,
          topY: cy + l.r * 1.45,
          walkableTop: true,
        });
      }
    });

    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    this.group.add(inst);
  }

  private buildFerns(
    rand: () => number,
    isProtectedSpot: (x: number, z: number, shrineDist?: number, denDist?: number) => boolean,
  ): void {
    const positions: number[] = [];
    const fronds = 5;
    for (let f = 0; f < fronds; f++) {
      const a = (f / fronds) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const perpX = -sa * 0.24;
      const perpZ = ca * 0.24;
      positions.push(
        0, 0.05, 0,
        ca * 0.55 + perpX, 0.42, sa * 0.55 + perpZ,
        ca * 0.55 - perpX, 0.42, sa * 0.55 - perpZ,

        ca * 0.55 + perpX, 0.42, sa * 0.55 + perpZ,
        ca * 1.1, 0.16, sa * 1.1,
        ca * 0.55 - perpX, 0.42, sa * 0.55 - perpZ,
      );
    }
    const fernGeo = new THREE.BufferGeometry();
    fernGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    fernGeo.computeVertexNormals();

    const fernMat = new THREE.MeshStandardMaterial({
      color: '#467d47',
      roughness: 0.85,
      side: THREE.DoubleSide,
      flatShading: true,
    });

    const placements: { x: number; y: number; z: number; s: number; rot: number }[] = [];
    const norm = new THREE.Vector3();
    for (let i = 0; i < 3200 && placements.length < 720; i++) {
      const x = (rand() - 0.5) * 340;
      const z = (rand() - 0.5) * 340;
      const y = sampleHeight(x, z);
      if (y < 3.2) continue;
      const zone = getZone(x, z);
      if (zone === 'arch' || zone === 'den') continue;
      if (zone !== 'canopy' && rand() < 0.72) continue;
      if (isProtectedSpot(x, z, 5.0, 9.2)) continue;
      sampleNormal(x, z, norm);
      if (norm.y < 0.8) continue;

      placements.push({ x, y, z, s: 0.75 + rand() * 0.95, rot: rand() * Math.PI * 2 });
    }

    const inst = new THREE.InstancedMesh(fernGeo, fernMat, placements.length);
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    placements.forEach((p, i) => {
      dummy.position.set(p.x, p.y - 0.05, p.z);
      dummy.rotation.set(0, p.rot, 0);
      dummy.scale.setScalar(p.s);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      col.setHSL(0.32 + (rand() - 0.5) * 0.04, 0.38, 0.28 + rand() * 0.12);
      inst.setColorAt(i, col);
    });
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    this.group.add(inst);
  }

  private buildInstancedWindGrass(
    rand: () => number,
    isProtectedSpot: (x: number, z: number, shrineDist?: number, denDist?: number) => boolean,
    maxBlades: number,
  ): void {
    const bladeGeo = new THREE.PlaneGeometry(0.16, 0.9, 1, 3);
    bladeGeo.translate(0, 0.45, 0);
    const posAttr = bladeGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < posAttr.count; i++) {
      const y = posAttr.getY(i);
      const t = y / 0.9;
      posAttr.setX(i, posAttr.getX(i) * (1.0 - t * 0.88));
      posAttr.setZ(i, t * t * 0.12);
    }
    bladeGeo.computeVertexNormals();

    const offsets: { x: number; y: number; z: number; scale: number; rot: number; tint: number }[] = [];
    const norm = new THREE.Vector3();

    for (let attempt = 0; attempt < 80000 && offsets.length < maxBlades; attempt++) {
      const x = (rand() - 0.5) * 370;
      const z = (rand() - 0.5) * 370;
      const y = sampleHeight(x, z);
      if (y < 2.8) continue;
      if (isProtectedSpot(x, z, 3.8, 8.8)) continue;
      const zone = getZone(x, z);
      if (zone === 'den') continue;
      if (zone === 'arch' && y < 4.5) continue;

      sampleNormal(x, z, norm);
      if (norm.y < 0.78) continue;

      const scale = zone === 'overlook' ? 0.9 + rand() * 0.9 : 0.65 + rand() * 0.7;
      offsets.push({
        x,
        y: y - 0.04,
        z,
        scale,
        rot: rand() * Math.PI * 2,
        tint: zone === 'overlook' ? 1.0 : 0.0,
      });
    }

    const grassMat = new THREE.ShaderMaterial({
      uniforms: this.grassUniforms,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uFoxPos;
        varying float vHeight;
        varying float vShade;
        varying vec3 vWorldPos;
        varying vec3 vInstanceColor;

        void main() {
          vHeight = clamp(position.y / 0.9, 0.0, 1.0);
          #ifdef USE_INSTANCING_COLOR
            vInstanceColor = instanceColor;
          #else
            vInstanceColor = vec3(0.32, 0.56, 0.30);
          #endif

          vec4 worldBase = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          vec3 localPos = position;

          float windPhase = worldBase.x * 0.14 + worldBase.z * 0.11 + uTime * 2.1;
          float gust = sin(windPhase) * 0.28 + sin(windPhase * 2.3 + 1.1) * 0.1;

          vec4 wp = modelMatrix * instanceMatrix * vec4(localPos, 1.0);
          float bendAmt = vHeight * vHeight;
          wp.x += gust * bendAmt;
          wp.z += gust * 0.55 * bendAmt;

          // Radial displacement away from the fox's world position
          vec2 toGrass = wp.xz - uFoxPos.xz;
          float dist = length(toGrass);
          float foxPush = smoothstep(2.2, 0.15, dist) * smoothstep(2.0, 0.2, abs(wp.y - uFoxPos.y));
          if (foxPush > 0.001 && dist > 0.001) {
            vec2 pushDir = toGrass / dist;
            wp.xz += pushDir * foxPush * 0.74 * bendAmt;
            wp.y -= foxPush * 0.34 * bendAmt;
          }

          vWorldPos = wp.xyz;
          vShade = 0.55 + 0.45 * vHeight;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        uniform float uGoldTint;
        varying float vHeight;
        varying float vShade;
        varying vec3 vWorldPos;
        varying vec3 vInstanceColor;

        void main() {
          vec3 rootCol = vInstanceColor * 0.52;
          vec3 tipCol = mix(vInstanceColor * 1.25, vec3(0.86, 0.72, 0.42), uGoldTint * 0.45);
          vec3 col = mix(rootCol, tipCol, vHeight) * vShade;

          float dist = length(cameraPosition - vWorldPos);
          float fogFactor = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
          col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    const inst = new THREE.InstancedMesh(bladeGeo, grassMat, offsets.length);
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();

    offsets.forEach((o, i) => {
      dummy.position.set(o.x, o.y, o.z);
      dummy.rotation.set(0, o.rot, 0);
      dummy.scale.set(1, o.scale, 1);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);

      if (o.tint > 0.5) {
        col.setHSL(0.24 + (rand() - 0.5) * 0.04, 0.38, 0.4 + rand() * 0.1);
      } else {
        col.setHSL(0.34 + (rand() - 0.5) * 0.04, 0.42, 0.29 + rand() * 0.1);
      }
      inst.setColorAt(i, col);
    });

    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    this.group.add(inst);
  }

  private buildFireflies(
    rand: () => number,
    shrinePositions: THREE.Vector3[],
  ): { points: THREE.Points; basePos: Float32Array } {
    const count = 165;
    const basePos = new Float32Array(count * 3);
    const positions = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
      let x: number;
      let z: number;
      if (i < 60) {
        // Around the 4 shrines
        const s = shrinePositions[i % shrinePositions.length];
        const a = rand() * Math.PI * 2;
        const r = 1.8 + rand() * 9.5;
        x = s.x + Math.cos(a) * r;
        z = s.z + Math.sin(a) * r;
      } else if (i < 85) {
        // Warm fireflies drifting around The Fox Den entrance & chamber
        const a = rand() * Math.PI * 2;
        const r = 1.5 + rand() * 11;
        x = FOX_DEN_XZ.x + Math.cos(a) * r;
        z = FOX_DEN_XZ.z + 3 + Math.sin(a) * r;
      } else {
        // Floating across The Mossy Canopy
        x = -48 + (rand() - 0.5) * 95;
        z = -34 + (rand() - 0.5) * 90;
      }
      const y = sampleHeight(x, z) + 0.8 + rand() * 3.4;
      basePos[i * 3] = x;
      basePos[i * 3 + 1] = y;
      basePos[i * 3 + 2] = z;
      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    const mat = new THREE.PointsMaterial({
      color: '#b8ffdf',
      size: 0.36,
      transparent: true,
      opacity: 0.86,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const points = new THREE.Points(geo, mat);
    return { points, basePos };
  }

  public update(
    _dt: number,
    time: number,
    foxPos: THREE.Vector3,
    fogColor: THREE.Color,
    fogDensity: number,
    dayProgress: number,
  ): void {
    this.grassUniforms.uTime.value = time;
    this.grassUniforms.uFoxPos.value.copy(foxPos);
    this.grassUniforms.uFogColor.value.copy(fogColor);
    this.grassUniforms.uFogDensity.value = fogDensity;
    this.grassUniforms.uGoldTint.value = clamp((dayProgress - 0.45) * 1.8, 0, 1);

    const posAttr = this.fireflies.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < posAttr.count; i++) {
      const bx = this.fireflyBasePos[i * 3];
      const by = this.fireflyBasePos[i * 3 + 1];
      const bz = this.fireflyBasePos[i * 3 + 2];
      posAttr.setXYZ(
        i,
        bx + Math.sin(time * 0.75 + i * 1.3) * 1.0,
        by + Math.sin(time * 1.15 + i * 0.7) * 0.48,
        bz + Math.cos(time * 0.68 + i * 1.7) * 1.0,
      );
    }
    posAttr.needsUpdate = true;
  }
}
