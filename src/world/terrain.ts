import * as THREE from 'three';
import { clamp, fbm2D, lerp, smoothstep } from './noise';

export const WORLD_SIZE = 500;
export const HALF_WORLD = WORLD_SIZE / 2;

export type ZoneId = 'cove' | 'canopy' | 'overlook' | 'arch' | 'den';

export interface ZoneInfo {
  id: ZoneId;
  name: string;
  subtitle: string;
}

export const ZONES: Record<ZoneId, ZoneInfo> = {
  cove: {
    id: 'cove',
    name: 'Driftwood Cove',
    subtitle: 'Pebble shores and quiet tide pools',
  },
  den: {
    id: 'den',
    name: 'The Fox Den',
    subtitle: 'A warm mossy burrow beneath tangled roots',
  },
  canopy: {
    id: 'canopy',
    name: 'The Mossy Canopy',
    subtitle: 'Towering evergreens and fern-draped mist',
  },
  overlook: {
    id: 'overlook',
    name: 'Sea Stack Overlook',
    subtitle: 'Windswept bluffs above the coastal stacks',
  },
  arch: {
    id: 'arch',
    name: 'The Sunken Arch',
    subtitle: 'An ancient sea cavern unveiled by low tide',
  },
};

export type SurfaceType = 'water' | 'sand' | 'gravel' | 'moss' | 'grass' | 'rock';

export interface CircleCollider {
  x: number;
  z: number;
  radius: number;
  topY: number; // Fox can stand on top if above topY - stepHeight
  baseY: number;
  walkableTop?: boolean;
}

// Key world landmarks on the 500m x 500m coastal headland
export const SPAWN_XZ = { x: -70, z: 84 };
export const FOX_DEN_XZ = { x: -32, z: 18 };
export const FOX_DEN_ENTRANCE_XZ = { x: -32, z: 27.5 };
export const FOX_DEN_RADIUS = 7.6;

// Tide level per awakened shrine count (0..4)
export const TIDE_LEVELS = [2.05, 1.55, 1.15, 0.25, -0.15];

function gauss(x: number, z: number, cx: number, cz: number, rx: number, rz: number): number {
  const dx = (x - cx) / rx;
  const dz = (z - cz) / rz;
  return Math.exp(-(dx * dx + dz * dz));
}

// Distance from point (px, pz) to line segment (ax, az)-(bx, bz)
function distToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const abx = bx - ax;
  const abz = bz - az;
  const apx = px - ax;
  const apz = pz - az;
  const abLenSq = abx * abx + abz * abz;
  const t = abLenSq > 0 ? clamp((apx * abx + apz * abz) / abLenSq, 0, 1) : 0;
  const cx = ax + abx * t;
  const cz = az + abz * t;
  return Math.hypot(px - cx, pz - cz);
}

/**
 * Deterministic handcrafted + procedural 500m x 500m coastal headland heightmap.
 */
export function sampleHeight(x: number, z: number): number {
  // Base seabed depth
  let h = -4.6;

  // 1. Main Headland mass (broad coastal peninsula)
  h += 8.6 * gauss(x, z, -8, 6, 118, 106);

  // 2. Driftwood Cove (South-West gentle sloping beach & shallow shelf)
  h += 4.8 * gauss(x, z, -68, 76, 54, 42);
  // Carve gentle sandy cove bay inward on the south-west edge
  h -= 2.9 * gauss(x, z, -104, 114, 34, 30);
  // Shallow tide pools in Driftwood Cove (home to crabs, sandpipers, heron)
  h -= 1.25 * gauss(x, z, -86, 86, 10.5, 8.8);
  h -= 1.05 * gauss(x, z, -52, 95, 9.2, 7.6);
  // Broad sheltered meadow terrace near the southern coast
  h += 3.8 * gauss(x, z, 18, 64, 44, 32);

  // 3. The Mossy Canopy (North-West rolling forested hills)
  h += 9.4 * gauss(x, z, -52, -38, 62, 54);
  // Cozy sunken glade for Shrine #2
  h -= 2.2 * gauss(x, z, -54, -52, 16, 16);
  // Central forest ridge connecting cove, fox den, canopy, and overlook
  h += 5.4 * gauss(x, z, 4, -10, 52, 46);

  // 4. Sea Stack Overlook (East dramatic coastal bluff with climbable western slope)
  h += 18.2 * gauss(x, z, 90, -20, 46, 46);
  // Smooth ramp up from center-south toward overlook
  h += 7.8 * gauss(x, z, 44, 10, 36, 32);
  // Flatten the overlook summit slightly for a scenic plateau
  const overlookPlateau = gauss(x, z, 94, -22, 16, 16);
  if (overlookPlateau > 0.25) {
    h = lerp(h, 21.8, smoothstep(0.25, 0.85, overlookPlateau) * 0.65);
  }

  // 5. The Sunken Arch Islet (Far North)
  h += 9.8 * gauss(x, z, 24, -156, 32, 28);
  // Carve a flat floor inside the arch cavern around (24, -156)
  const archFloor = gauss(x, z, 24, -156, 14, 14);
  if (archFloor > 0.2) {
    h = lerp(h, 2.45, smoothstep(0.2, 0.8, archFloor) * 0.78);
  }

  // 6. The Submerged Sandbar connecting main headland (10, -76) to Sunken Arch (24, -132)
  const sandbarDist = distToSegment(x, z, 10, -74, 24, -132);
  const sandbarProfile = Math.exp(-Math.pow(sandbarDist / 10.5, 2));
  if (sandbarProfile > 0.02) {
    // Target sandbar height around 0.88m (flooded at tide >= 1.15, dry at tide 0.25)
    const sandbarTarget = 0.88 + 0.14 * Math.sin(z * 0.14);
    h = Math.max(h, lerp(h, sandbarTarget, smoothstep(0.05, 0.7, sandbarProfile)));
  }

  // 7. Dramatic Offshore Sea Stacks encircling the 500m headland
  h += 21.0 * gauss(x, z, 164, -44, 13.0, 12.0);
  h += 15.5 * gauss(x, z, 182, 20, 11.5, 10.5);
  h += 18.0 * gauss(x, z, 144, -110, 12.5, 11.5);
  h += 14.5 * gauss(x, z, -152, -84, 13.5, 11.5);
  h += 11.2 * gauss(x, z, -136, 36, 10.0, 9.5);
  h += 12.5 * gauss(x, z, 116, 76, 10.5, 9.5);
  h += 13.0 * gauss(x, z, -76, -150, 11.0, 10.0);

  // 8. Multi-octave organic terrain detail
  const n1 = fbm2D((x + 280) * 0.013, (z + 280) * 0.013, 4) - 0.5;
  const n2 = fbm2D((x + 620) * 0.042, (z + 620) * 0.042, 3) - 0.5;

  // Attenuate roughness on sandbar, Driftwood Cove beach, and Fox Den clearing
  const coveSmooth = gauss(x, z, -68, 80, 28, 24);
  const denSmooth = gauss(x, z, FOX_DEN_XZ.x, FOX_DEN_XZ.z + 3, 14, 15);
  const smoothMask = 1 - 0.78 * Math.max(sandbarProfile, coveSmooth, denSmooth);
  h += (n1 * 4.4 + n2 * 1.15) * smoothMask;

  // 9. Handcrafted Fox Den flat chamber & welcoming entrance apron
  const denFloorMask = gauss(x, z, FOX_DEN_XZ.x, FOX_DEN_XZ.z, 7.2, 7.2);
  if (denFloorMask > 0.15) {
    h = lerp(h, 6.2, smoothstep(0.15, 0.72, denFloorMask));
  }
  const denApronMask = gauss(x, z, FOX_DEN_ENTRANCE_XZ.x, FOX_DEN_ENTRANCE_XZ.z + 1.5, 6.5, 7.0);
  if (denApronMask > 0.15) {
    h = lerp(h, 6.1, smoothstep(0.15, 0.7, denApronMask) * 0.72);
  }

  // 10. Taper gently to deep ocean near 500m world boundaries
  const edgeDist = Math.max(Math.abs(x), Math.abs(z));
  const edgeFalloff = smoothstep(HALF_WORLD - 42, HALF_WORLD - 4, edgeDist);
  h = lerp(h, -5.6, edgeFalloff);

  return h;
}

export function sampleNormal(x: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
  const e = 0.55;
  const hL = sampleHeight(x - e, z);
  const hR = sampleHeight(x + e, z);
  const hD = sampleHeight(x, z - e);
  const hU = sampleHeight(x, z + e);
  return out.set(hL - hR, 2 * e, hD - hU).normalize();
}

export const FOX_DEN_ROOF_RADIUS = 8.8;

/**
 * Returns the walkable outer mossy roof height of the Fox Den dome if (x, z) is over the roof,
 * or null outside the den footprint.
 */
export function sampleFoxDenRoofY(x: number, z: number): number | null {
  const dx = x - FOX_DEN_XZ.x;
  const dz = z - FOX_DEN_XZ.z;
  const rSq = dx * dx + dz * dz;
  if (rSq > FOX_DEN_ROOF_RADIUS * FOX_DEN_ROOF_RADIUS) return null;
  const floorY = sampleHeight(FOX_DEN_XZ.x, FOX_DEN_XZ.z);
  return floorY + 5.65 - 0.024 * rSq;
}

export function isInsideFoxDen(x: number, z: number, y?: number): boolean {
  if (Math.hypot(x - FOX_DEN_XZ.x, z - FOX_DEN_XZ.z) >= FOX_DEN_RADIUS) return false;
  if (y !== undefined) {
    const floorY = sampleHeight(FOX_DEN_XZ.x, FOX_DEN_XZ.z);
    if (y > floorY + 3.5) return false; // Standing on top of the mossy den roof!
  }
  return true;
}

export function getZone(x: number, z: number, y?: number): ZoneId {
  if (isInsideFoxDen(x, z, y)) {
    return 'den';
  }
  if (z < -104 && Math.abs(x - 24) < 68) {
    return 'arch';
  }
  if (x > 46 && z > -92 && z < 56) {
    return 'overlook';
  }
  if (z > 30 && x < 34) {
    return 'cove';
  }
  return 'canopy';
}

export function sampleSurfaceType(x: number, z: number, tideLevel: number): SurfaceType {
  if (isInsideFoxDen(x, z)) return 'moss';
  const h = sampleHeight(x, z);
  if (h < tideLevel + 0.14) return 'water';
  const normal = sampleNormal(x, z);
  if (normal.y < 0.74) return 'rock';
  if (h < tideLevel + 1.2) return 'sand';
  const zone = getZone(x, z);
  if (zone === 'cove' && h < 3.8) return 'gravel';
  if (zone === 'overlook' && h > 11.0) return 'grass';
  if (zone === 'arch') return 'rock';
  return 'moss';
}

export class TerrainSystem {
  public readonly mesh: THREE.Mesh;
  public readonly heightTexture: THREE.DataTexture;
  public readonly colliders: CircleCollider[] = [];
  private readonly geometry: THREE.PlaneGeometry;

  constructor(mobile = false) {
    const segments = mobile ? 160 : 220;
    this.geometry = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, segments, segments);
    this.geometry.rotateX(-Math.PI / 2);

    const pos = this.geometry.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);

    const cDeepSand = new THREE.Color('#8e8470');
    const cDrySand = new THREE.Color('#cfc2a5');
    const cPebble = new THREE.Color('#9ea099');
    const cMoss = new THREE.Color('#355e3b');
    const cLushMoss = new THREE.Color('#477847');
    const cDenEarth = new THREE.Color('#5a4838');
    const cBluffGrass = new THREE.Color('#6b8c4e');
    const cSlateRock = new THREE.Color('#5a656d');
    const cDarkCliff = new THREE.Color('#414b53');
    const tmp = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = sampleHeight(x, z);
      pos.setY(i, y);
    }

    this.geometry.computeVertexNormals();
    const norm = this.geometry.attributes.normal as THREE.BufferAttribute;

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const ny = norm.getY(i);
      const nVar = fbm2D(x * 0.05 + 50, z * 0.05 + 50, 2);

      // Height-based palette
      if (y < 1.2) {
        tmp.copy(cDeepSand).lerp(cDrySand, smoothstep(-1.8, 1.2, y));
      } else if (y < 2.95) {
        const coveMix = smoothstep(1.2, 2.95, y);
        tmp.copy(cDrySand).lerp(getZone(x, z) === 'cove' ? cPebble : cMoss, coveMix);
      } else {
        const zone = getZone(x, z);
        if (zone === 'den') {
          tmp.copy(cDenEarth).lerp(cMoss, 0.35 + nVar * 0.25);
        } else if (zone === 'overlook') {
          tmp.copy(cLushMoss).lerp(cBluffGrass, smoothstep(8.0, 17.5, y));
        } else if (zone === 'arch') {
          tmp.copy(cSlateRock).lerp(cMoss, smoothstep(2.0, 6.5, y) * 0.45);
        } else {
          tmp.copy(cMoss).lerp(cLushMoss, nVar);
        }
      }

      // Steep cliff slate rock blending
      const rockMix = smoothstep(0.84, 0.58, ny);
      if (rockMix > 0.01) {
        tmp.lerp(y > 7 ? cSlateRock : cDarkCliff, rockMix);
      }

      // Subtle organic color micro-variation
      const tint = 0.92 + nVar * 0.16;
      colors[i * 3] = clamp(tmp.r * tint, 0, 1);
      colors[i * 3 + 1] = clamp(tmp.g * tint, 0, 1);
      colors[i * 3 + 2] = clamp(tmp.b * tint, 0, 1);
    }

    this.geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.02,
      flatShading: true,
    });

    this.mesh = new THREE.Mesh(this.geometry, material);
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = true;

    // Bake heightmap texture for crisp real-time shoreline foam across 500x500m
    this.heightTexture = this.bakeHeightTexture(mobile ? 256 : 512);
  }

  private bakeHeightTexture(size: number): THREE.DataTexture {
    // Encode height range [-6, 30] into 0..255 R channel (matches water shader)
    const data = new Uint8Array(size * size * 4);
    for (let iz = 0; iz < size; iz++) {
      const vz = (iz / (size - 1)) * WORLD_SIZE - HALF_WORLD;
      for (let ix = 0; ix < size; ix++) {
        const vx = (ix / (size - 1)) * WORLD_SIZE - HALF_WORLD;
        const h = sampleHeight(vx, vz);
        const normH = clamp((h + 6.0) / 36.0, 0, 1);
        const byte = Math.round(normH * 255);
        const idx = (iz * size + ix) * 4;
        data[idx] = byte;
        data[idx + 1] = byte;
        data[idx + 2] = byte;
        data[idx + 3] = 255;
      }
    }
    const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    return tex;
  }

  public addCollider(collider: CircleCollider): void {
    this.colliders.push(collider);
  }
}
