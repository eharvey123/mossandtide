import * as THREE from 'three';
import { clamp, lerp } from '../world/noise';
import { HALF_WORLD, sampleHeight, sampleNormal, sampleSurfaceType, SPAWN_XZ, SurfaceType, TerrainSystem } from '../world/terrain';

export interface FoxInputState {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  sprint: boolean;
  jumpHeld: boolean;
  scentHeld: boolean;
}

export interface FoxStepCallbacks {
  onFootstep: (surface: SurfaceType, sprinting: boolean) => void;
  onJump: (isPounce: boolean) => void;
  onYip: (origin: THREE.Vector3) => void;
}

interface TailBone {
  pivot: THREE.Group;
  yaw: number;
  yawVel: number;
  pitch: number;
  pitchVel: number;
}

interface SoundwaveRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  maxAge: number;
}

export class FoxController {
  public readonly root = new THREE.Group();
  public readonly position = new THREE.Vector3(SPAWN_XZ.x, 3.5, SPAWN_XZ.z);
  public readonly velocity = new THREE.Vector3();
  public heading = Math.PI * 0.78; // Facing inland toward Driftwood Cove logs, first shrine, and Fox Den woods
  public isGrounded = true;
  public isResting = false;
  public isSprinting = false;
  public isChargingPounce = false;

  private readonly bodyPivot = new THREE.Group();
  private readonly headPivot = new THREE.Group();
  private readonly earLeft = new THREE.Group();
  private readonly earRight = new THREE.Group();
  private readonly legs: { fl: THREE.Group; fr: THREE.Group; bl: THREE.Group; br: THREE.Group };
  private readonly tailBones: TailBone[] = [];

  private readonly rings: SoundwaveRing[] = [];
  private readonly ringGroup = new THREE.Group();

  private turnRate = 0;
  private gaitPhase = 0;
  private lastStepHalf = -1;
  private pounceCharge = 0;
  private wasJumpHeld = false;
  private yipAnimTimer = 0;
  private yipCooldown = 0;
  private restBlend = 0;
  private headLookYaw = 0;
  private headLookPitch = 0;
  private currentBank = 0;
  private currentPitch = 0;

  constructor(scene: THREE.Scene) {
    const startY = sampleHeight(this.position.x, this.position.z);
    this.position.y = startY;
    this.root.position.copy(this.position);
    this.root.rotation.y = this.heading;

    this.legs = this.buildFoxMesh();
    this.root.add(this.bodyPivot);

    scene.add(this.root);
    scene.add(this.ringGroup);
  }

  private buildFoxMesh(): { fl: THREE.Group; fr: THREE.Group; bl: THREE.Group; br: THREE.Group } {
    const orangeMat = new THREE.MeshStandardMaterial({
      color: '#d95424',
      roughness: 0.72,
      flatShading: true,
    });
    const whiteMat = new THREE.MeshStandardMaterial({
      color: '#f8f4ec',
      roughness: 0.76,
      flatShading: true,
    });
    const darkMat = new THREE.MeshStandardMaterial({
      color: '#2b2320',
      roughness: 0.8,
      flatShading: true,
    });

    // Torso (sleek low-poly stylized fox body)
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.38, 1.02), orangeMat);
    torso.position.set(0, 0.56, 0);
    torso.castShadow = true;
    torso.receiveShadow = true;
    this.bodyPivot.add(torso);

    // Bright white fluffy chest ruff
    const chest = new THREE.Mesh(new THREE.DodecahedronGeometry(0.27, 0), whiteMat);
    chest.position.set(0, 0.52, 0.44);
    chest.scale.set(0.92, 0.92, 0.95);
    chest.castShadow = true;
    this.bodyPivot.add(chest);

    // White underbelly
    const belly = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.84), whiteMat);
    belly.position.set(0, 0.38, -0.02);
    this.bodyPivot.add(belly);

    // Head Pivot
    this.headPivot.position.set(0, 0.76, 0.54);
    this.bodyPivot.add(this.headPivot);

    // Cranium
    const skull = new THREE.Mesh(new THREE.DodecahedronGeometry(0.25, 0), orangeMat);
    skull.scale.set(1.05, 0.9, 1.12);
    skull.position.set(0, 0.06, 0.08);
    skull.castShadow = true;
    this.headPivot.add(skull);

    // White cheek tufts
    const cheekL = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.24, 5), whiteMat);
    cheekL.rotation.z = -Math.PI * 0.45;
    cheekL.position.set(0.19, -0.01, 0.08);
    const cheekR = cheekL.clone();
    cheekR.rotation.z = Math.PI * 0.45;
    cheekR.position.x = -0.19;
    this.headPivot.add(cheekL, cheekR);

    // Pointed fox snout
    const snout = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.38, 6), orangeMat);
    snout.rotation.x = Math.PI / 2;
    snout.position.set(0, 0.0, 0.34);
    snout.castShadow = true;
    this.headPivot.add(snout);

    const chin = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.28, 5), whiteMat);
    chin.rotation.x = Math.PI / 2;
    chin.position.set(0, -0.05, 0.31);
    this.headPivot.add(chin);

    // Nose tip
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.045, 6, 6), darkMat);
    nose.position.set(0, 0.01, 0.52);
    this.headPivot.add(nose);

    // Expressive dark eyes
    const eyeGeo = new THREE.SphereGeometry(0.036, 6, 6);
    const eyeL = new THREE.Mesh(eyeGeo, darkMat);
    eyeL.position.set(0.13, 0.1, 0.22);
    const eyeR = eyeL.clone();
    eyeR.position.x = -0.13;
    this.headPivot.add(eyeL, eyeR);

    // Articulated Ears (orange base + dark tip + pale inner)
    const buildEar = (side: number, target: THREE.Group) => {
      target.position.set(side * 0.14, 0.22, 0.04);
      const earOuter = new THREE.Mesh(new THREE.ConeGeometry(0.095, 0.28, 4), orangeMat);
      earOuter.position.y = 0.12;
      earOuter.castShadow = true;
      const earTip = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.11, 4), darkMat);
      earTip.position.y = 0.24;
      const earInner = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.16, 4), whiteMat);
      earInner.position.set(0, 0.1, 0.03);
      target.add(earOuter, earTip, earInner);
      target.rotation.z = -side * 0.18;
      this.headPivot.add(target);
    };
    buildEar(1, this.earLeft);
    buildEar(-1, this.earRight);

    // 4 Articulated Legs with dark charcoal-brown paws
    const makeLeg = (x: number, z: number): THREE.Group => {
      const hip = new THREE.Group();
      hip.position.set(x, 0.42, z);
      const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.055, 0.26, 6), orangeMat);
      upper.position.y = -0.13;
      upper.castShadow = true;
      const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.042, 0.2, 6), darkMat);
      sock.position.y = -0.32;
      sock.castShadow = true;
      hip.add(upper, sock);
      this.bodyPivot.add(hip);
      return hip;
    };

    const fl = makeLeg(0.16, 0.34);
    const fr = makeLeg(-0.16, 0.34);
    const bl = makeLeg(0.16, -0.34);
    const br = makeLeg(-0.16, -0.34);

    // Multi-Segment Spring-Damper Tail (5 bones, lush white tip)
    const segSpecs = [
      { r1: 0.11, r2: 0.16, len: 0.24, mat: orangeMat },
      { r1: 0.16, r2: 0.18, len: 0.25, mat: orangeMat },
      { r1: 0.18, r2: 0.15, len: 0.24, mat: orangeMat },
      { r1: 0.15, r2: 0.1, len: 0.22, mat: whiteMat },
      { r1: 0.1, r2: 0.02, len: 0.2, mat: whiteMat },
    ];

    let parent: THREE.Object3D = this.bodyPivot;
    for (let i = 0; i < segSpecs.length; i++) {
      const spec = segSpecs[i];
      const pivot = new THREE.Group();
      if (i === 0) {
        pivot.position.set(0, 0.56, -0.5);
      } else {
        pivot.position.set(0, 0, -segSpecs[i - 1].len * 0.92);
      }
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(spec.r2, spec.r1, spec.len, 6), spec.mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.z = -spec.len * 0.5;
      mesh.castShadow = true;
      pivot.add(mesh);
      parent.add(pivot);
      parent = pivot;

      this.tailBones.push({
        pivot,
        yaw: 0,
        yawVel: 0,
        pitch: 0.15,
        pitchVel: 0,
      });
    }

    return { fl, fr, bl, br };
  }

  public triggerYip(callbacks: FoxStepCallbacks): void {
    if (this.yipCooldown > 0) return;
    this.yipCooldown = 0.45;
    this.yipAnimTimer = 0.32;
    this.isResting = false;

    // Emit glowing visual soundwave ring from snout
    const snoutWorld = new THREE.Vector3(0, 0.86, 0.92);
    this.root.localToWorld(snoutWorld);

    const ringGeo = new THREE.RingGeometry(0.28, 0.38, 32);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#a9ffea',
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.position.copy(snoutWorld);
    this.ringGroup.add(ringMesh);
    this.rings.push({ mesh: ringMesh, mat: ringMat, age: 0, maxAge: 0.95 });

    callbacks.onYip(snoutWorld);
  }

  public toggleRest(): void {
    if (!this.isGrounded) return;
    this.isResting = !this.isResting;
  }

  public update(
    dt: number,
    time: number,
    input: FoxInputState,
    cameraYaw: number,
    terrain: TerrainSystem,
    tideLevel: number,
    lookTarget: THREE.Vector3 | null,
    callbacks: FoxStepCallbacks,
  ): void {
    this.yipCooldown = Math.max(0, this.yipCooldown - dt);
    this.yipAnimTimer = Math.max(0, this.yipAnimTimer - dt);

    // 1. Movement input relative to camera yaw
    let moveX = 0;
    let moveZ = 0;
    if (input.forward) moveZ -= 1;
    if (input.backward) moveZ += 1;
    if (input.left) moveX -= 1;
    if (input.right) moveX += 1;

    const hasMove = moveX !== 0 || moveZ !== 0;
    if (hasMove && this.isResting) {
      this.isResting = false;
    }

    // Rotate input by camera yaw
    const sinY = Math.sin(cameraYaw);
    const cosY = Math.cos(cameraYaw);
    let wishX = moveX * cosY + moveZ * sinY;
    let wishZ = -moveX * sinY + moveZ * cosY;
    const wishLen = Math.hypot(wishX, wishZ);
    if (wishLen > 0.001) {
      wishX /= wishLen;
      wishZ /= wishLen;
    }

    // Check shallow water wading
    const groundHere = sampleHeight(this.position.x, this.position.z);
    const waterDepth = Math.max(0, tideLevel - groundHere);
    const wadeFactor = waterDepth > 0.12 ? clamp(1 - waterDepth * 0.45, 0.55, 1) : 1;

    this.isSprinting = hasMove && input.sprint && !this.isResting;
    const targetSpeed = hasMove ? (this.isSprinting ? 14.0 : 7.4) * wadeFactor : 0;

    // Pounce charge: hold Space briefly before release
    if (this.isGrounded && !this.isResting) {
      if (input.jumpHeld) {
        this.pounceCharge = Math.min(0.38, this.pounceCharge + dt);
        this.isChargingPounce = this.pounceCharge > 0.09;
      } else if (this.wasJumpHeld) {
        const isPounce = this.pounceCharge > 0.14;
        const jumpVel = isPounce ? 11.6 : 8.4;
        this.velocity.y = jumpVel;
        if (isPounce) {
          // Playful forward lunge on pounce
          const fx = Math.sin(this.heading);
          const fz = Math.cos(this.heading);
          this.velocity.x += fx * 4.4;
          this.velocity.z += fz * 4.4;
        }
        this.isGrounded = false;
        this.pounceCharge = 0;
        this.isChargingPounce = false;
        callbacks.onJump(isPounce);
      }
    } else if (!input.jumpHeld) {
      this.pounceCharge = 0;
      this.isChargingPounce = false;
    }
    this.wasJumpHeld = input.jumpHeld;

    // Smooth acceleration & friction
    const accel = this.isGrounded ? (hasMove ? 11.5 : 10.0) : 4.2;
    const chargeSlow = this.isChargingPounce ? 0.45 : 1.0;
    const targetVx = wishX * targetSpeed * chargeSlow;
    const targetVz = wishZ * targetSpeed * chargeSlow;

    this.velocity.x = lerp(this.velocity.x, targetVx, Math.min(1, dt * accel));
    this.velocity.z = lerp(this.velocity.z, targetVz, Math.min(1, dt * accel));

    // Gravity
    this.velocity.y -= 24.5 * dt;

    // Integrate candidate position
    const nextX = clamp(this.position.x + this.velocity.x * dt, -HALF_WORLD + 8, HALF_WORLD - 8);
    const nextZ = clamp(this.position.z + this.velocity.z * dt, -HALF_WORLD + 8, HALF_WORLD - 8);

    // Prevent walking deeper into deep ocean (> 0.68m deep) — keeps Sunken Arch gated until tide recedes,
    // while always allowing the fox to walk smoothly back up toward shallower water / dry shore.
    const nextGround = sampleHeight(nextX, nextZ);
    const goingTooDeep = tideLevel - nextGround > 0.68 && nextGround < groundHere && this.position.y <= tideLevel + 0.25;
    if (goingTooDeep) {
      // Try sliding along X or Z independently toward shallower ground
      const altXGround = sampleHeight(nextX, this.position.z);
      const altZGround = sampleHeight(this.position.x, nextZ);
      if (tideLevel - altXGround <= 0.68 || altXGround >= groundHere) {
        this.position.x = nextX;
        this.velocity.z = 0;
      } else if (tideLevel - altZGround <= 0.68 || altZGround >= groundHere) {
        this.position.z = nextZ;
        this.velocity.x = 0;
      } else {
        this.velocity.x *= 0.2;
        this.velocity.z *= 0.2;
      }
    } else {
      this.position.x = nextX;
      this.position.z = nextZ;
    }

    // Resolve lightweight circle colliders (boulders, tree trunks, driftwood logs, sea arch)
    let supportY = sampleHeight(this.position.x, this.position.z);
    const foxRadius = 0.42;

    for (const c of terrain.colliders) {
      const dx = this.position.x - c.x;
      const dz = this.position.z - c.z;
      const distSq = dx * dx + dz * dz;
      const minDist = c.radius + foxRadius;
      if (distSq < minDist * minDist) {
        if (c.walkableTop && this.position.y >= c.topY - 0.58) {
          supportY = Math.max(supportY, c.topY);
        } else if (this.position.y < c.topY - 0.15) {
          const dist = Math.sqrt(distSq) || 0.001;
          const push = minDist - dist;
          this.position.x += (dx / dist) * push;
          this.position.z += (dz / dist) * push;
        }
      }
    }

    // Vertical ground clamping
    this.position.y += this.velocity.y * dt;
    if (this.position.y <= supportY) {
      this.position.y = supportY;
      this.velocity.y = 0;
      this.isGrounded = true;
    } else if (this.position.y - supportY < 0.18 && this.velocity.y <= 0) {
      this.position.y = supportY;
      this.velocity.y = 0;
      this.isGrounded = true;
    } else {
      this.isGrounded = false;
    }

    // Heading & turn rate (for banking + spring tail lag)
    const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    let rawTurn = 0;
    if (horizSpeed > 0.35 && hasMove) {
      const targetHeading = Math.atan2(this.velocity.x, this.velocity.z);
      let diff = targetHeading - this.heading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const turnStep = diff * Math.min(1, dt * 10.5);
      this.heading += turnStep;
      rawTurn = diff;
    }
    this.turnRate = lerp(this.turnRate, clamp(rawTurn, -1.6, 1.6), Math.min(1, dt * 10));

    this.root.position.copy(this.position);
    this.root.rotation.y = this.heading;

    // 2. Procedural Body, Gait, Rest, Head Look-At & Spring-Tail Animation
    this.restBlend = lerp(this.restBlend, this.isResting ? 1 : 0, Math.min(1, dt * 5.0));

    // Terrain slope pitch alignment
    const norm = sampleNormal(this.position.x, this.position.z);
    const fwdX = Math.sin(this.heading);
    const fwdZ = Math.cos(this.heading);
    const slopePitch = this.isGrounded
      ? Math.asin(clamp(-(norm.x * fwdX + norm.z * fwdZ), -0.5, 0.5))
      : clamp(-this.velocity.y * 0.055, -0.45, 0.45);

    this.currentPitch = lerp(this.currentPitch, slopePitch, Math.min(1, dt * 9));
    this.currentBank = lerp(this.currentBank, -this.turnRate * (horizSpeed / 10) * 0.35, Math.min(1, dt * 10));

    // Crouch on pounce charge or rest curl-up
    const crouchDrop = this.isChargingPounce ? this.pounceCharge * 0.42 : 0;
    const restDrop = this.restBlend * 0.34;
    const bounce = this.isGrounded && horizSpeed > 0.5 ? Math.abs(Math.sin(this.gaitPhase)) * (this.isSprinting ? 0.14 : 0.07) : 0;

    this.bodyPivot.position.y = bounce - crouchDrop - restDrop;
    this.bodyPivot.rotation.x = this.currentPitch * (1 - this.restBlend) + (this.isChargingPounce ? 0.18 : 0);
    this.bodyPivot.rotation.z = this.currentBank * (1 - this.restBlend);
    this.bodyPivot.rotation.y = this.restBlend * 0.32;

    // Legs & footsteps
    if (this.isGrounded && horizSpeed > 0.35 && this.restBlend < 0.2) {
      const freq = this.isSprinting ? 13.5 : 9.2;
      this.gaitPhase += dt * freq * clamp(horizSpeed / 5.5, 0.6, 1.5);

      // Footstep trigger twice per gait cycle
      const stepHalf = Math.floor(this.gaitPhase / Math.PI);
      if (stepHalf !== this.lastStepHalf) {
        this.lastStepHalf = stepHalf;
        const surface = sampleSurfaceType(this.position.x, this.position.z, tideLevel);
        callbacks.onFootstep(surface, this.isSprinting);
      }

      if (this.isSprinting) {
        // Bounding gallop: front pair & back pair move together in phase
        const fSwing = Math.sin(this.gaitPhase) * 0.78;
        const bSwing = Math.sin(this.gaitPhase + Math.PI * 0.85) * 0.82;
        this.legs.fl.rotation.x = fSwing;
        this.legs.fr.rotation.x = fSwing * 0.92;
        this.legs.bl.rotation.x = bSwing;
        this.legs.br.rotation.x = bSwing * 0.92;
      } else {
        // Light diagonal trot
        const s = Math.sin(this.gaitPhase) * 0.62;
        this.legs.fl.rotation.x = s;
        this.legs.br.rotation.x = s;
        this.legs.fr.rotation.x = -s;
        this.legs.bl.rotation.x = -s;
      }
    } else if (!this.isGrounded) {
      // Nimble mid-air leg tuck / stretch
      const airPose = clamp(this.velocity.y * 0.08, -0.5, 0.5);
      this.legs.fl.rotation.x = lerp(this.legs.fl.rotation.x, -0.55 - airPose * 0.4, dt * 10);
      this.legs.fr.rotation.x = lerp(this.legs.fr.rotation.x, -0.55 - airPose * 0.4, dt * 10);
      this.legs.bl.rotation.x = lerp(this.legs.bl.rotation.x, 0.55 + airPose * 0.4, dt * 10);
      this.legs.br.rotation.x = lerp(this.legs.br.rotation.x, 0.55 + airPose * 0.4, dt * 10);
    } else {
      // Idle or curled rest
      const restLeg = this.restBlend * 1.15;
      this.legs.fl.rotation.x = lerp(this.legs.fl.rotation.x, -restLeg, dt * 8);
      this.legs.fr.rotation.x = lerp(this.legs.fr.rotation.x, -restLeg, dt * 8);
      this.legs.bl.rotation.x = lerp(this.legs.bl.rotation.x, restLeg, dt * 8);
      this.legs.br.rotation.x = lerp(this.legs.br.rotation.x, restLeg, dt * 8);
    }

    // Head Look-At (toward nearby shrines, birds, or active scent trail)
    let targetHeadYaw = 0;
    let targetHeadPitch = Math.sin(time * 1.8) * 0.03;
    if (this.restBlend > 0.5) {
      targetHeadYaw = -0.85;
      targetHeadPitch = 0.28;
    } else if (lookTarget) {
      const toTarget = lookTarget.clone().sub(this.position);
      const worldAngle = Math.atan2(toTarget.x, toTarget.z);
      let relYaw = worldAngle - this.heading;
      while (relYaw > Math.PI) relYaw -= Math.PI * 2;
      while (relYaw < -Math.PI) relYaw += Math.PI * 2;
      if (Math.abs(relYaw) < 1.35) {
        targetHeadYaw = clamp(relYaw * 0.72, -0.78, 0.78);
        const flatDist = Math.hypot(toTarget.x, toTarget.z) || 1;
        targetHeadPitch = clamp(-Math.atan2(toTarget.y - 0.6, flatDist) * 0.55, -0.35, 0.35);
      }
    }

    // Quick expressive upward head lift during Yip
    if (this.yipAnimTimer > 0) {
      targetHeadPitch -= Math.sin((this.yipAnimTimer / 0.32) * Math.PI) * 0.42;
    }

    this.headLookYaw = lerp(this.headLookYaw, targetHeadYaw, Math.min(1, dt * 7));
    this.headLookPitch = lerp(this.headLookPitch, targetHeadPitch, Math.min(1, dt * 7));
    this.headPivot.rotation.y = this.headLookYaw;
    this.headPivot.rotation.x = this.headLookPitch;

    // Ears flatten slightly when sprinting, perk up when yipping or using Scent Vision
    const earBack = this.isSprinting ? -0.52 : input.scentHeld || this.yipAnimTimer > 0 ? 0.14 : -0.05;
    this.earLeft.rotation.x = lerp(this.earLeft.rotation.x, earBack, Math.min(1, dt * 10));
    this.earRight.rotation.x = lerp(this.earRight.rotation.x, earBack, Math.min(1, dt * 10));

    // Multi-segment spring-damper tail physics
    const stiffness = 62;
    const damping = 10.5;
    for (let i = 0; i < this.tailBones.length; i++) {
      const bone = this.tailBones[i];
      let targetYaw = 0;
      let targetPitch = 0.08;

      if (this.restBlend > 0.35) {
        // Curl tail warmly around body
        targetYaw = -0.54 * this.restBlend;
        targetPitch = -0.04;
      } else {
        // Lag behind turns + gentle idle sway
        const idleSway = Math.sin(time * 2.4 - i * 0.55) * (0.09 + i * 0.025) * (1 - clamp(horizSpeed / 8, 0, 0.75));
        targetYaw = -this.turnRate * (0.22 + i * 0.11) + idleSway;

        if (!this.isGrounded) {
          // Lift tail gracefully during jump/pounce
          targetPitch = clamp(0.24 - this.velocity.y * 0.025, -0.2, 0.42);
        } else if (this.isSprinting) {
          // Stream straight back when sprinting
          targetPitch = -0.03 + Math.sin(this.gaitPhase - i * 0.4) * 0.04;
        } else {
          targetPitch = 0.12 - i * 0.03 + Math.sin(this.gaitPhase - i * 0.45) * 0.035 * clamp(horizSpeed / 5, 0, 1);
        }
      }

      const yawForce = (targetYaw - bone.yaw) * stiffness - bone.yawVel * damping;
      bone.yawVel += yawForce * dt;
      bone.yaw += bone.yawVel * dt;

      const pitchForce = (targetPitch - bone.pitch) * stiffness - bone.pitchVel * damping;
      bone.pitchVel += pitchForce * dt;
      bone.pitch += bone.pitchVel * dt;

      bone.pivot.rotation.y = bone.yaw;
      bone.pivot.rotation.x = bone.pitch;
    }

    // 3. Animate Yip soundwave rings
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.age += dt;
      const t = r.age / r.maxAge;
      if (t >= 1) {
        this.ringGroup.remove(r.mesh);
        r.mesh.geometry.dispose();
        r.mat.dispose();
        this.rings.splice(i, 1);
      } else {
        const scale = 1 + t * 24;
        r.mesh.scale.set(scale, 1, scale);
        r.mat.opacity = (1 - t) * (1 - t) * 0.85;
      }
    }
  }
}
