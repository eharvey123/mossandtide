import * as THREE from 'three';
import { clamp, lerp } from '../world/noise';
import {
  FOX_DEN_XZ,
  HALF_WORLD,
  sampleFoxDenRoofY,
  sampleHeight,
  sampleNormal,
  sampleSurfaceType,
  SPAWN_XZ,
  SurfaceType,
  TerrainSystem,
} from '../world/terrain';
import { ArticulatedLeg, buildOrganicFoxRig, OrganicFoxRig } from './foxMesh';

export interface FoxInputState {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  sprint: boolean;
  jumpHeld: boolean;
  scentHeld: boolean;
  analogX?: number;
  analogZ?: number;
}

export interface FoxStepCallbacks {
  onFootstep: (surface: SurfaceType, sprinting: boolean) => void;
  onJump: (isPounce: boolean) => void;
  onYip: (origin: THREE.Vector3) => void;
  onCoatShake?: () => void;
  onDig?: () => void;
  onTailChase?: () => void;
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

interface FoxParticle {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  gravity: number;
}

export class FoxController {
  public readonly root = new THREE.Group();
  public readonly position = new THREE.Vector3(SPAWN_XZ.x, 3.5, SPAWN_XZ.z);
  public readonly velocity = new THREE.Vector3();
  public readonly mouthSocket: THREE.Group;
  public heading = Math.PI * 0.78;
  public isGrounded = true;
  public isResting = false;
  public isSprinting = false;
  public isChargingPounce = false;
  public isPouncingAirborne = false;
  public idleStillTime = 0;

  private readonly rig: OrganicFoxRig;
  private readonly tailBones: TailBone[] = [];

  private readonly rings: SoundwaveRing[] = [];
  private readonly ringGroup = new THREE.Group();
  private readonly fxParticles: FoxParticle[] = [];
  private readonly fxGroup = new THREE.Group();
  private readonly dropletGeo = new THREE.OctahedronGeometry(0.045, 0);

  private turnRate = 0;
  private gaitPhase = 0;
  private gaitBlend = 0; // smooth 0..1 locomotion blend so start/stop feels silky
  private sprintBlend = 0;
  private lastStepHalf = -1;
  private pounceCharge = 0;
  private wasJumpHeld = false;
  private wasGrounded = true;
  private yipAnimTimer = 0;
  private yipCooldown = 0;
  private restBlend = 0;
  private restedDuration = 0;
  private headLookYaw = 0;
  private headLookPitch = 0;
  private currentBank = 0;
  private currentPitch = 0;

  // Cushioned landing squash spring
  private landingSquash = 0;
  private landingSquashVel = 0;

  // Living micro-animations: blinking + independent curious ear twitches
  private blinkCooldown = 3.2;
  private blinkProgress = 0;
  private earTwitchCooldown = 2.6;
  private earTwitchTimer = 0;
  private earTwitchSide = 1;

  // Expressive mini-animation timers & states
  private stretchTimer = 0;
  private readonly stretchDuration = 0.95;
  private wetness = 0;
  private dryWaitTimer = 0;
  private shakeTimer = 0;
  private readonly shakeDuration = 0.75;
  private shakeDropAccumulator = 0;
  private tailChaseTimer = 0;
  private readonly tailChaseDuration = 1.25;
  private digTimer = 0;
  private readonly digDuration = 0.56;
  private digPuffAccumulator = 0;
  private digCompleteCallback: (() => void) | null = null;

  constructor(scene: THREE.Scene) {
    const startY = sampleHeight(this.position.x, this.position.z);
    this.position.y = startY;
    this.root.position.copy(this.position);
    this.root.rotation.y = this.heading;

    this.rig = buildOrganicFoxRig(
      {
        coat: '#da5826',
        coatDark: '#bf451b',
        belly: '#f8f4ec',
        paws: '#2c2320',
      },
      { isBaby: false, tailSegments: 5 },
    );

    this.mouthSocket = this.rig.mouthSocket;
    this.root.add(this.rig.bodyPivot);

    for (const pivot of this.rig.tailPivots) {
      this.tailBones.push({
        pivot,
        yaw: 0,
        yawVel: 0,
        pitch: 0.14,
        pitchVel: 0,
      });
    }

    scene.add(this.root);
    scene.add(this.ringGroup);
    scene.add(this.fxGroup);
  }

  public getNoseWorldPosition(out = new THREE.Vector3()): THREE.Vector3 {
    this.root.updateMatrixWorld(true);
    return this.rig.noseMarker.getWorldPosition(out);
  }

  public isDigging(): boolean {
    return this.digTimer > 0;
  }

  public triggerYip(callbacks: FoxStepCallbacks): void {
    if (this.yipCooldown > 0) return;
    this.yipCooldown = 0.45;
    this.yipAnimTimer = 0.34;
    this.isResting = false;
    this.idleStillTime = 0;

    const snoutWorld = this.getNoseWorldPosition(new THREE.Vector3());
    snoutWorld.y += 0.04;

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
    if (!this.isGrounded || this.digTimer > 0) return;
    if (this.isResting) {
      this.wakeFromRest();
    } else {
      this.isResting = true;
      this.tailChaseTimer = 0;
      this.shakeTimer = 0;
      this.stretchTimer = 0;
    }
  }

  private wakeFromRest(): void {
    this.isResting = false;
    if (this.restedDuration > 1.2) {
      this.stretchTimer = this.stretchDuration;
    }
    this.restedDuration = 0;
  }

  public triggerTailChase(callbacks: FoxStepCallbacks): void {
    if (!this.isGrounded || this.digTimer > 0) return;
    this.isResting = false;
    this.stretchTimer = 0;
    this.shakeTimer = 0;
    this.tailChaseTimer = this.tailChaseDuration;
    this.idleStillTime = 0;
    callbacks.onTailChase?.();
  }

  public triggerDig(onComplete: () => void, callbacks: FoxStepCallbacks): void {
    if (!this.isGrounded || this.digTimer > 0) return;
    this.isResting = false;
    this.stretchTimer = 0;
    this.shakeTimer = 0;
    this.tailChaseTimer = 0;
    this.digTimer = this.digDuration;
    this.digPuffAccumulator = 0;
    this.digCompleteCallback = onComplete;
    this.idleStillTime = 0;
    callbacks.onDig?.();
  }

  private spawnFxParticle(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    colorHex: string,
    scale: number,
    maxAge: number,
    gravity: number,
  ): void {
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.92,
    });
    const mesh = new THREE.Mesh(this.dropletGeo, mat);
    mesh.position.copy(pos);
    mesh.scale.setScalar(scale);
    this.fxGroup.add(mesh);
    this.fxParticles.push({ mesh, mat, vel, age: 0, maxAge, gravity });
  }

  private poseLeg(leg: ArticulatedLeg, hipRot: number, kneeRot: number, pawRot: number, dt: number, rate = 15): void {
    const k = Math.min(1, dt * rate);
    leg.hip.rotation.x = lerp(leg.hip.rotation.x, hipRot, k);
    leg.knee.rotation.x = lerp(leg.knee.rotation.x, kneeRot, k);
    leg.paw.rotation.x = lerp(leg.paw.rotation.x, pawRot, k);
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

    // 1. Movement input relative to camera yaw (keyboard WASD + analog touch joystick)
    let moveX = input.analogX ?? 0;
    let moveZ = input.analogZ ?? 0;
    if (input.forward) moveZ -= 1;
    if (input.backward) moveZ += 1;
    if (input.left) moveX -= 1;
    if (input.right) moveX += 1;

    const rawMag = Math.hypot(moveX, moveZ);
    const hasMove = rawMag > 0.08;
    const analogThrottle = clamp(rawMag, 0, 1);

    if (this.isResting) {
      this.restedDuration += dt;
      if (hasMove) {
        this.wakeFromRest();
      }
    }

    if (hasMove || input.jumpHeld) {
      if (this.tailChaseTimer > 0) this.tailChaseTimer = 0;
      if (this.shakeTimer > 0) this.shakeTimer = 0;
      if (input.sprint || input.jumpHeld) this.stretchTimer = 0;
    }

    if (this.stretchTimer > 0) this.stretchTimer = Math.max(0, this.stretchTimer - dt);
    if (this.shakeTimer > 0) this.shakeTimer = Math.max(0, this.shakeTimer - dt);
    if (this.tailChaseTimer > 0) this.tailChaseTimer = Math.max(0, this.tailChaseTimer - dt);

    if (this.digTimer > 0) {
      this.digTimer = Math.max(0, this.digTimer - dt);
      this.digPuffAccumulator += dt;
      if (this.digPuffAccumulator >= 0.065) {
        this.digPuffAccumulator = 0;
        const backX = -Math.sin(this.heading);
        const backZ = -Math.cos(this.heading);
        const sideX = Math.cos(this.heading);
        const sideZ = -Math.sin(this.heading);
        const surface = sampleSurfaceType(this.position.x, this.position.z, tideLevel);
        const puffColor = surface === 'sand' || surface === 'gravel' ? '#d4c39c' : '#5e4c3a';
        for (let k = 0; k < 2; k++) {
          const side = (Math.random() - 0.5) * 0.45;
          const p = new THREE.Vector3(
            this.position.x + Math.sin(this.heading) * 0.42 + sideX * side,
            this.position.y + 0.12,
            this.position.z + Math.cos(this.heading) * 0.42 + sideZ * side,
          );
          const v = new THREE.Vector3(
            backX * (1.8 + Math.random() * 1.4) + sideX * (Math.random() - 0.5) * 1.2,
            2.1 + Math.random() * 1.3,
            backZ * (1.8 + Math.random() * 1.4) + sideZ * (Math.random() - 0.5) * 1.2,
          );
          this.spawnFxParticle(p, v, puffColor, 1.35 + Math.random() * 0.6, 0.48, 9.5);
        }
      }
      if (this.digTimer <= 0 && this.digCompleteCallback) {
        const cb = this.digCompleteCallback;
        this.digCompleteCallback = null;
        cb();
      }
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

    // Shallow water wading & automatic water-shake dry
    const groundHere = sampleHeight(this.position.x, this.position.z);
    const waterDepth = Math.max(0, tideLevel - groundHere);
    const wadeFactor = waterDepth > 0.12 ? clamp(1 - waterDepth * 0.45, 0.55, 1) : 1;

    if (waterDepth > 0.14 && this.isGrounded) {
      this.wetness = Math.min(1, this.wetness + dt * 0.9);
      this.dryWaitTimer = 0;
    } else if (
      this.wetness > 0.35 &&
      this.isGrounded &&
      !this.isResting &&
      this.digTimer <= 0 &&
      this.tailChaseTimer <= 0
    ) {
      this.dryWaitTimer += dt;
      const slowEnough = Math.hypot(this.velocity.x, this.velocity.z) < 1.8 && !hasMove;
      if (slowEnough && this.dryWaitTimer > 0.65 && this.shakeTimer <= 0) {
        this.shakeTimer = this.shakeDuration;
        this.shakeDropAccumulator = 0;
        this.wetness = 0;
        this.dryWaitTimer = 0;
        callbacks.onCoatShake?.();
      }
    }

    if (this.shakeTimer > 0) {
      this.shakeDropAccumulator += dt;
      if (this.shakeDropAccumulator >= 0.045) {
        this.shakeDropAccumulator = 0;
        for (let k = 0; k < 3; k++) {
          const a = Math.random() * Math.PI * 2;
          const p = new THREE.Vector3(
            this.position.x + Math.cos(a) * 0.28,
            this.position.y + 0.45 + Math.random() * 0.3,
            this.position.z + Math.sin(a) * 0.28,
          );
          const v = new THREE.Vector3(
            Math.cos(a) * (2.2 + Math.random() * 1.8),
            1.6 + Math.random() * 1.6,
            Math.sin(a) * (2.2 + Math.random() * 1.8),
          );
          this.spawnFxParticle(p, v, '#c4f5ff', 0.9 + Math.random() * 0.5, 0.45, 8.8);
        }
      }
    }

    const movementLocked = this.digTimer > 0;
    this.isSprinting = hasMove && input.sprint && !this.isResting && !movementLocked;
    const baseSpeed = this.isSprinting ? 14.0 : 7.4 * Math.max(0.45, analogThrottle);
    const targetSpeed = hasMove && !movementLocked ? baseSpeed * wadeFactor : 0;

    // Pounce charge: hold Space briefly before release
    if (this.isGrounded && !this.isResting && !movementLocked) {
      if (input.jumpHeld) {
        this.pounceCharge = Math.min(0.38, this.pounceCharge + dt);
        this.isChargingPounce = this.pounceCharge > 0.09;
      } else if (this.wasJumpHeld) {
        const isPounce = this.pounceCharge > 0.14;
        const jumpVel = isPounce ? 11.6 : 8.4;
        this.velocity.y = jumpVel;
        if (isPounce) {
          const fx = Math.sin(this.heading);
          const fz = Math.cos(this.heading);
          this.velocity.x += fx * 4.4;
          this.velocity.z += fz * 4.4;
          this.isPouncingAirborne = true;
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
    const prevVelY = this.velocity.y;
    this.velocity.y -= 24.5 * dt;

    // Integrate candidate position
    const nextX = clamp(this.position.x + this.velocity.x * dt, -HALF_WORLD + 8, HALF_WORLD - 8);
    const nextZ = clamp(this.position.z + this.velocity.z * dt, -HALF_WORLD + 8, HALF_WORLD - 8);

    // Deep ocean shoreline slide boundary
    const nextGround = sampleHeight(nextX, nextZ);
    const goingTooDeep = tideLevel - nextGround > 0.68 && nextGround < groundHere && this.position.y <= tideLevel + 0.25;
    if (goingTooDeep) {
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

    // Multi-sphere fox hitbox (torso + forward head/snout sphere)
    let supportY = sampleHeight(this.position.x, this.position.z);
    const bodyRadius = 0.54;
    const headOffset = 0.62;
    const headRadius = 0.48;
    const fwdSin = Math.sin(this.heading);
    const fwdCos = Math.cos(this.heading);

    for (let iter = 0; iter < 2; iter++) {
      for (const c of terrain.colliders) {
        if (this.position.y + 0.95 < c.baseY) continue;

        const bdx = this.position.x - c.x;
        const bdz = this.position.z - c.z;
        const bDistSq = bdx * bdx + bdz * bdz;
        const bMinDist = c.radius + bodyRadius;

        let standingOnThis = false;
        if (bDistSq < bMinDist * bMinDist) {
          if (c.walkableTop && this.position.y >= c.topY - 0.68) {
            supportY = Math.max(supportY, c.topY);
            standingOnThis = true;
          } else if (this.position.y < c.topY - 0.12) {
            const dist = Math.sqrt(bDistSq) || 0.001;
            const nx = bdx / dist;
            const nz = bdz / dist;
            const push = bMinDist - dist;
            this.position.x += nx * push;
            this.position.z += nz * push;
            const intoVel = this.velocity.x * nx + this.velocity.z * nz;
            if (intoVel < 0) {
              this.velocity.x -= nx * intoVel;
              this.velocity.z -= nz * intoVel;
            }
          }
        }

        if (!standingOnThis && this.position.y < c.topY - 0.12) {
          if (c.topY > this.position.y + 0.35 && this.position.y + 1.05 > c.baseY) {
            const hx = this.position.x + fwdSin * headOffset;
            const hz = this.position.z + fwdCos * headOffset;
            const hdx = hx - c.x;
            const hdz = hz - c.z;
            const hDistSq = hdx * hdx + hdz * hdz;
            const hMinDist = c.radius + headRadius;
            if (hDistSq < hMinDist * hMinDist) {
              const dist = Math.sqrt(hDistSq) || 0.001;
              const nx = hdx / dist;
              const nz = hdz / dist;
              const push = hMinDist - dist;
              this.position.x += nx * push;
              this.position.z += nz * push;
              const intoVel = this.velocity.x * nx + this.velocity.z * nz;
              if (intoVel < 0) {
                this.velocity.x -= nx * intoVel;
                this.velocity.z -= nz * intoVel;
              }
            }
          }
        }
      }
    }

    const resolvedGround = sampleHeight(this.position.x, this.position.z);
    supportY = Math.max(supportY, resolvedGround);

    // Solid walkable Fox Den roof dome & interior ceiling clamp
    const denRoofY = sampleFoxDenRoofY(this.position.x, this.position.z);
    let denCeilingY: number | null = null;
    if (denRoofY !== null) {
      const denFloorY = sampleHeight(FOX_DEN_XZ.x, FOX_DEN_XZ.z);
      const interiorCeiling = denFloorY + 3.65;
      if (this.position.y >= interiorCeiling - 0.2) {
        supportY = Math.max(supportY, denRoofY);
      } else {
        denCeilingY = interiorCeiling - 0.85;
      }
    }

    // Vertical ground & ceiling clamping + cushioned landing impact detection
    this.position.y += this.velocity.y * dt;
    if (denCeilingY !== null && this.position.y > denCeilingY) {
      this.position.y = denCeilingY;
      if (this.velocity.y > 0) this.velocity.y = 0;
    }

    this.wasGrounded = this.isGrounded;
    if (this.position.y <= supportY) {
      this.position.y = supportY;
      this.velocity.y = 0;
      this.isGrounded = true;
      this.isPouncingAirborne = false;
    } else if (this.position.y - supportY < 0.18 && this.velocity.y <= 0) {
      this.position.y = supportY;
      this.velocity.y = 0;
      this.isGrounded = true;
      this.isPouncingAirborne = false;
    } else {
      this.isGrounded = false;
    }

    // Trigger soft cushioned landing squash spring when touching down!
    if (!this.wasGrounded && this.isGrounded && prevVelY < -3.0) {
      const impact = clamp((-prevVelY - 3.0) / 14.0, 0.15, 1.0);
      this.landingSquashVel -= impact * 2.6;
    }
    const squashForce = -this.landingSquash * 135 - this.landingSquashVel * 14.5;
    this.landingSquashVel += squashForce * dt;
    this.landingSquash = clamp(this.landingSquash + this.landingSquashVel * dt, -0.22, 0.12);

    // Stillness tracking for butterfly nose-landing
    const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    if (
      this.isGrounded &&
      horizSpeed < 0.25 &&
      !hasMove &&
      this.digTimer <= 0 &&
      this.tailChaseTimer <= 0 &&
      this.shakeTimer <= 0 &&
      this.yipAnimTimer <= 0
    ) {
      this.idleStillTime += dt;
    } else {
      this.idleStillTime = 0;
    }

    // Heading & smooth turn rate
    let rawTurn = 0;
    if (this.tailChaseTimer > 0) {
      this.heading += 9.8 * dt;
      rawTurn = 1.5;
    } else if (horizSpeed > 0.35 && hasMove && !movementLocked) {
      const targetHeading = Math.atan2(this.velocity.x, this.velocity.z);
      let diff = targetHeading - this.heading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.heading += diff * Math.min(1, dt * 10.5);
      rawTurn = diff;
    }
    this.turnRate = lerp(this.turnRate, clamp(rawTurn, -1.6, 1.6), Math.min(1, dt * 9.5));

    this.root.position.copy(this.position);
    this.root.rotation.y = this.heading;

    // =========================================================================
    // 2. ORGANIC PROCEDURAL ANIMATION: SPINE FLEX, KNEES, BREATHING & MICRO-LIFE
    // =========================================================================
    this.restBlend = lerp(this.restBlend, this.isResting ? 1 : 0, Math.min(1, dt * 4.5));
    const movingNow = this.isGrounded && horizSpeed > 0.32 && this.restBlend < 0.25;
    this.gaitBlend = lerp(this.gaitBlend, movingNow ? clamp(horizSpeed / 4.2, 0.25, 1) : 0, Math.min(1, dt * 9));
    this.sprintBlend = lerp(this.sprintBlend, this.isSprinting ? 1 : 0, Math.min(1, dt * 7));

    const stretchEnv = this.stretchTimer > 0 ? Math.sin((this.stretchTimer / this.stretchDuration) * Math.PI) : 0;
    const shakeEnv = this.shakeTimer > 0 ? Math.sin((this.shakeTimer / this.shakeDuration) * Math.PI) : 0;
    const shakeOsc = shakeEnv * Math.sin(time * 42);
    const chaseEnv = this.tailChaseTimer > 0 ? Math.sin((this.tailChaseTimer / this.tailChaseDuration) * Math.PI) : 0;
    const digEnv = this.digTimer > 0 ? Math.sin((this.digTimer / this.digDuration) * Math.PI) : 0;

    // Subtle organic breathing cycle (slower & deeper when curled up asleep!)
    const breathSpeed = this.restBlend > 0.5 ? 1.55 : 2.35;
    const breathWave = Math.sin(time * breathSpeed);
    const breathLift = breathWave * (this.restBlend > 0.5 ? 0.014 : 0.01);

    // Terrain slope pitch alignment
    const norm = sampleNormal(this.position.x, this.position.z);
    const fwdX = Math.sin(this.heading);
    const fwdZ = Math.cos(this.heading);
    const noseGroundH = sampleHeight(this.position.x + fwdX * 0.92, this.position.z + fwdZ * 0.92);
    const noseSlope = Math.atan2(-(noseGroundH - this.position.y), 0.92);
    const normalSlope = Math.asin(clamp(-(norm.x * fwdX + norm.z * fwdZ), -0.5, 0.5));
    const slopePitch = this.isGrounded
      ? clamp(Math.min(normalSlope, noseSlope * 0.85), -0.62, 0.45)
      : clamp(-this.velocity.y * 0.052, -0.46, 0.44);

    this.currentPitch = lerp(this.currentPitch, slopePitch, Math.min(1, dt * 9));
    this.currentBank = lerp(this.currentBank, -this.turnRate * (horizSpeed / 10) * 0.32, Math.min(1, dt * 9));

    // Advance gait phase & trigger surface-aware footsteps
    if (movingNow) {
      const freq = lerp(8.8, 13.8, this.sprintBlend);
      this.gaitPhase += dt * freq * clamp(horizSpeed / 5.5, 0.55, 1.48);

      const stepHalf = Math.floor(this.gaitPhase / Math.PI);
      if (stepHalf !== this.lastStepHalf) {
        this.lastStepHalf = stepHalf;
        const surface = sampleSurfaceType(this.position.x, this.position.z, tideLevel);
        callbacks.onFootstep(surface, this.isSprinting);
      }
    }

    // Root body height, pitch, banking & landing cushion
    const crouchDrop = this.isChargingPounce ? this.pounceCharge * 0.42 : 0;
    const restDrop = this.restBlend * 0.34;
    const digDrop = digEnv * 0.12;
    const chaseHop = chaseEnv * Math.abs(Math.sin(time * 16)) * 0.14;
    const trotBounce = Math.abs(Math.sin(this.gaitPhase)) * lerp(0.055, 0.145, this.sprintBlend) * this.gaitBlend;

    this.rig.bodyPivot.position.y =
      trotBounce + chaseHop + breathLift + this.landingSquash - crouchDrop - restDrop - digDrop;
    this.rig.bodyPivot.rotation.x =
      this.currentPitch * (1 - this.restBlend) +
      (this.isChargingPounce ? 0.16 : 0) +
      digEnv * 0.28;
    this.rig.bodyPivot.rotation.z =
      this.currentBank * (1 - this.restBlend) + shakeOsc * 0.36 + chaseEnv * 0.2;
    this.rig.bodyPivot.rotation.y = this.restBlend * 0.22 + chaseEnv * 0.24;

    // -------------------------------------------------------------------------
    // FLEXIBLE 2-PART SPINE (Chest + Pelvis undulate, curve on turns, curl in sleep!)
    // -------------------------------------------------------------------------
    const gallopFlex = Math.sin(this.gaitPhase) * (0.045 + this.sprintBlend * 0.14) * this.gaitBlend;
    const spineTurnCurve = clamp(this.turnRate * 0.26, -0.34, 0.34) * (1 - this.restBlend);
    const curlCurve = this.restBlend * 0.48 + chaseEnv * 0.35;

    // Breathing ribcage expansion
    const breathScale = 1 + breathWave * 0.025 * (1 - this.gaitBlend * 0.6);
    this.rig.chestGroup.scale.set(breathScale, 1 + breathWave * 0.018, 1);

    // Front chest pitches down during stretch/pounce, arches up & forward during gallop reach
    this.rig.chestGroup.position.y = 0.56 - stretchEnv * 0.2 + this.landingSquash * 0.35;
    this.rig.chestGroup.position.z = 0.06 + Math.cos(this.gaitPhase) * this.sprintBlend * 0.055 * this.gaitBlend;
    this.rig.chestGroup.rotation.x =
      -gallopFlex +
      stretchEnv * 0.38 +
      (this.isChargingPounce ? 0.12 : 0) +
      (!this.isGrounded ? clamp(-this.velocity.y * 0.025, -0.22, 0.22) : 0);
    this.rig.chestGroup.rotation.y = spineTurnCurve * 0.55 + curlCurve * 0.52;
    this.rig.chestGroup.rotation.z = Math.sin(this.gaitPhase) * 0.045 * (1 - this.sprintBlend) * this.gaitBlend;

    // Rear pelvis counters chest pitch during gallop (elastic feline/vulpine arch!) & stays high on stretch!
    this.rig.pelvisGroup.position.y = 0.55 + stretchEnv * 0.05 + this.landingSquash * 0.25;
    this.rig.pelvisGroup.position.z = -0.06 - Math.cos(this.gaitPhase) * this.sprintBlend * 0.055 * this.gaitBlend;
    this.rig.pelvisGroup.rotation.x =
      gallopFlex * 1.15 -
      stretchEnv * 0.22 +
      (!this.isGrounded ? clamp(this.velocity.y * 0.022, -0.2, 0.24) : 0);
    this.rig.pelvisGroup.rotation.y = -spineTurnCurve * 0.72 - curlCurve * 0.55;
    this.rig.pelvisGroup.rotation.z = -Math.sin(this.gaitPhase) * 0.05 * (1 - this.sprintBlend) * this.gaitBlend;

    // -------------------------------------------------------------------------
    // TWO-SEGMENT ARTICULATED LEGS (Natural knee/elbow bend & paw placement)
    // -------------------------------------------------------------------------
    const { fl, fr, bl, br } = this.rig.legs;

    if (this.digTimer > 0) {
      const w = Math.sin(time * 28);
      this.poseLeg(fl, -0.45 + w * 0.65, 0.35 + Math.max(0, -w) * 0.6, -0.2, dt, 24);
      this.poseLeg(fr, -0.45 - w * 0.65, 0.35 + Math.max(0, w) * 0.6, -0.2, dt, 24);
      this.poseLeg(bl, 0.22, -0.32, 0.1, dt, 16);
      this.poseLeg(br, 0.22, -0.32, 0.1, dt, 16);
    } else if (this.tailChaseTimer > 0) {
      const s = Math.sin(time * 20);
      this.poseLeg(fl, s * 0.65, Math.max(0, Math.cos(time * 20)) * 0.65, 0, dt, 20);
      this.poseLeg(br, s * 0.65, -0.25 - Math.max(0, Math.cos(time * 20)) * 0.55, 0, dt, 20);
      this.poseLeg(fr, -s * 0.65, Math.max(0, -Math.cos(time * 20)) * 0.65, 0, dt, 20);
      this.poseLeg(bl, -s * 0.65, -0.25 - Math.max(0, -Math.cos(time * 20)) * 0.55, 0, dt, 20);
    } else if (stretchEnv > 0.05) {
      // Cozy morning play-bow stretch: front legs stretched straight forward, hind legs tall!
      this.poseLeg(fl, -1.05 * stretchEnv, 0.12 * stretchEnv, 0.45 * stretchEnv, dt, 14);
      this.poseLeg(fr, -1.05 * stretchEnv, 0.12 * stretchEnv, 0.45 * stretchEnv, dt, 14);
      this.poseLeg(bl, 0.18 * stretchEnv, -0.18 * stretchEnv, 0.05, dt, 14);
      this.poseLeg(br, 0.18 * stretchEnv, -0.18 * stretchEnv, 0.05, dt, 14);
    } else if (!this.isGrounded) {
      // Nimble expressive mid-air jump/pounce pose
      const rising = clamp(this.velocity.y / 10, -1, 1);
      const frontHip = lerp(-0.35, -0.78, (rising + 1) * 0.5);
      const frontKnee = lerp(0.18, 0.85, (rising + 1) * 0.5);
      const backHip = lerp(0.32, 0.82, (rising + 1) * 0.5);
      const backKnee = lerp(-0.38, -0.68, (rising + 1) * 0.5);
      this.poseLeg(fl, frontHip, frontKnee, 0.25, dt, 12);
      this.poseLeg(fr, frontHip * 0.94, frontKnee * 0.94, 0.25, dt, 12);
      this.poseLeg(bl, backHip, backKnee, -0.2, dt, 12);
      this.poseLeg(br, backHip * 0.94, backKnee * 0.94, -0.2, dt, 12);
    } else if (this.gaitBlend > 0.05) {
      // Smoothly blend between diagonal trot & bounding gallop with organic knee bend!
      const pFL = this.gaitPhase;
      const pFR = lerp(this.gaitPhase + Math.PI, this.gaitPhase + 0.35, this.sprintBlend);
      const pBL = lerp(this.gaitPhase + Math.PI, this.gaitPhase + Math.PI * 0.92, this.sprintBlend);
      const pBR = lerp(this.gaitPhase, this.gaitPhase + Math.PI * 0.92 + 0.35, this.sprintBlend);

      const ampF = lerp(0.58, 0.86, this.sprintBlend) * this.gaitBlend;
      const ampB = lerp(0.6, 0.92, this.sprintBlend) * this.gaitBlend;
      const kneeAmpF = lerp(0.62, 0.96, this.sprintBlend) * this.gaitBlend;
      const kneeAmpB = lerp(0.48, 0.78, this.sprintBlend) * this.gaitBlend;

      // Front legs bend backward at the wrist/elbow while swinging forward
      const flKnee = Math.max(0, Math.cos(pFL)) * kneeAmpF + 0.06;
      const frKnee = Math.max(0, Math.cos(pFR)) * kneeAmpF + 0.06;
      this.poseLeg(fl, Math.sin(pFL) * ampF, flKnee, -flKnee * 0.35, dt, 22);
      this.poseLeg(fr, Math.sin(pFR) * ampF, frKnee, -frKnee * 0.35, dt, 22);

      // Hind legs maintain natural slight hock bend & snap back on push-off
      const blKnee = -0.18 - Math.max(0, -Math.cos(pBL)) * kneeAmpB;
      const brKnee = -0.18 - Math.max(0, -Math.cos(pBR)) * kneeAmpB;
      this.poseLeg(bl, Math.sin(pBL) * ampB + 0.08, blKnee, -blKnee * 0.4, dt, 22);
      this.poseLeg(br, Math.sin(pBR) * ampB + 0.08, brKnee, -brKnee * 0.4, dt, 22);
    } else {
      // Relaxed agile idle stance (or neatly tucked paws during curled-up rest & landing squash!)
      const sqKnee = -this.landingSquash * 2.2 + (this.isChargingPounce ? this.pounceCharge * 1.6 : 0);
      const restF = this.restBlend;
      this.poseLeg(
        fl,
        lerp(-0.04 - sqKnee * 0.4, -1.18, restF),
        lerp(0.08 + sqKnee * 0.9, 1.42, restF),
        lerp(0, -0.35, restF),
        dt,
        10,
      );
      this.poseLeg(
        fr,
        lerp(-0.04 - sqKnee * 0.4, -1.12, restF),
        lerp(0.08 + sqKnee * 0.9, 1.38, restF),
        lerp(0, -0.35, restF),
        dt,
        10,
      );
      this.poseLeg(
        bl,
        lerp(0.14 + sqKnee * 0.4, 1.05, restF),
        lerp(-0.26 - sqKnee * 0.8, -1.35, restF),
        lerp(0.1, 0.3, restF),
        dt,
        10,
      );
      this.poseLeg(
        br,
        lerp(0.14 + sqKnee * 0.4, 1.0, restF),
        lerp(-0.26 - sqKnee * 0.8, -1.3, restF),
        lerp(0.1, 0.3, restF),
        dt,
        10,
      );
    }

    // -------------------------------------------------------------------------
    // NECK, HEAD LOOK-AT, EYE BLINKS & INDEPENDENT CURIOUS EAR TWITCHES
    // -------------------------------------------------------------------------
    let targetHeadYaw = spineTurnCurve * 0.7;
    let targetHeadPitch = Math.sin(time * 1.7) * 0.035 - gallopFlex * 0.55;

    if (this.restBlend > 0.5) {
      targetHeadYaw = -0.82;
      targetHeadPitch = 0.24;
    } else if (this.tailChaseTimer > 0) {
      targetHeadYaw = 0.92 * chaseEnv;
      targetHeadPitch = 0.14;
    } else if (this.digTimer > 0) {
      targetHeadYaw = Math.sin(time * 18) * 0.16;
      targetHeadPitch = 0.48;
    } else if (stretchEnv > 0.05) {
      targetHeadYaw = 0;
      targetHeadPitch = -0.44 * stretchEnv;
    } else if (lookTarget) {
      const toTarget = lookTarget.clone().sub(this.position);
      const worldAngle = Math.atan2(toTarget.x, toTarget.z);
      let relYaw = worldAngle - this.heading;
      while (relYaw > Math.PI) relYaw -= Math.PI * 2;
      while (relYaw < -Math.PI) relYaw += Math.PI * 2;
      if (Math.abs(relYaw) < 1.35) {
        targetHeadYaw = clamp(relYaw * 0.74, -0.78, 0.78);
        const flatDist = Math.hypot(toTarget.x, toTarget.z) || 1;
        targetHeadPitch = clamp(-Math.atan2(toTarget.y - 0.65, flatDist) * 0.55, -0.35, 0.35);
      }
    }

    if (this.yipAnimTimer > 0) {
      targetHeadPitch -= Math.sin((this.yipAnimTimer / 0.34) * Math.PI) * 0.44;
    }

    this.headLookYaw = lerp(this.headLookYaw, targetHeadYaw, Math.min(1, dt * 8));
    this.headLookPitch = lerp(this.headLookPitch, targetHeadPitch, Math.min(1, dt * 8));

    // Split head rotation gracefully across neckPivot (40%) and headPivot (60%) for supple organic motion!
    this.rig.neckPivot.rotation.y = this.headLookYaw * 0.4;
    this.rig.neckPivot.rotation.x = this.headLookPitch * 0.38 + (this.isSprinting ? 0.12 : 0);
    this.rig.headPivot.rotation.y = this.headLookYaw * 0.6;
    this.rig.headPivot.rotation.x = this.headLookPitch * 0.62;
    this.rig.headPivot.rotation.z = shakeOsc * 0.55 + clamp(-this.headLookYaw * 0.14, -0.14, 0.14);

    // Natural eye blinking (and peaceful closed eyes while curled up resting!)
    this.blinkCooldown -= dt;
    if (this.blinkCooldown <= 0 && this.blinkProgress <= 0) {
      this.blinkProgress = 1;
      this.blinkCooldown = 2.8 + Math.random() * 3.4;
    }
    if (this.blinkProgress > 0) {
      this.blinkProgress = Math.max(0, this.blinkProgress - dt * 6.8);
    }
    const blinkAmt = Math.sin(this.blinkProgress * Math.PI);
    const closedAmt = Math.max(blinkAmt, this.restBlend * 0.92);
    const lidRot = lerp(-0.98, 0.22, closedAmt);
    this.rig.eyelidLeft.rotation.x = lidRot;
    this.rig.eyelidRight.rotation.x = lidRot;

    // Independent curious ear flicks + reactive sprint/yip ear posture
    this.earTwitchCooldown -= dt;
    if (this.earTwitchCooldown <= 0 && !this.isSprinting && this.restBlend < 0.3) {
      this.earTwitchTimer = 0.28;
      this.earTwitchSide = Math.random() < 0.5 ? 1 : -1;
      this.earTwitchCooldown = 2.4 + Math.random() * 3.2;
    }
    if (this.earTwitchTimer > 0) this.earTwitchTimer = Math.max(0, this.earTwitchTimer - dt);
    const twitchAmt = Math.sin((this.earTwitchTimer / 0.28) * Math.PI);

    const earBack =
      this.shakeTimer > 0
        ? -0.25 + shakeOsc * 0.35
        : this.isSprinting
          ? -0.48
          : input.scentHeld || this.yipAnimTimer > 0 || stretchEnv > 0.1
            ? 0.15
            : -0.04;

    this.rig.earLeft.rotation.x = lerp(
      this.rig.earLeft.rotation.x,
      earBack + (this.earTwitchSide > 0 ? -twitchAmt * 0.26 : 0),
      Math.min(1, dt * 11),
    );
    this.rig.earRight.rotation.x = lerp(
      this.rig.earRight.rotation.x,
      earBack + (this.earTwitchSide < 0 ? -twitchAmt * 0.26 : 0),
      Math.min(1, dt * 11),
    );
    this.rig.earLeft.rotation.y = 0.18 + (this.earTwitchSide > 0 ? twitchAmt * 0.38 : 0);
    this.rig.earRight.rotation.y = -0.18 - (this.earTwitchSide < 0 ? twitchAmt * 0.38 : 0);

    // -------------------------------------------------------------------------
    // SEAMLESS 5-SEGMENT SPRING-DAMPER PLUMED TAIL
    // -------------------------------------------------------------------------
    const stiffness = 56;
    const damping = 9.5;
    for (let i = 0; i < this.tailBones.length; i++) {
      const bone = this.tailBones[i];
      let targetYaw = 0;
      let targetPitch = 0.08;

      if (this.restBlend > 0.35) {
        // Wrap plush tail smoothly around front paws & snout
        targetYaw = -0.48 * this.restBlend;
        targetPitch = i === 0 ? -0.12 : 0.02;
      } else if (this.tailChaseTimer > 0) {
        targetYaw = 0.56 * chaseEnv;
        targetPitch = 0.1;
      } else if (this.shakeTimer > 0) {
        targetYaw = Math.sin(time * 42 - i * 0.7) * (0.42 * shakeEnv);
        targetPitch = 0.12;
      } else if (stretchEnv > 0.1) {
        targetYaw = Math.sin(time * 12 - i * 0.5) * 0.24 * stretchEnv;
        targetPitch = (i === 0 ? 0.34 : 0.14) * stretchEnv;
      } else {
        const idleSway =
          Math.sin(time * 2.1 - i * 0.6) * (0.08 + i * 0.025) * (1 - clamp(horizSpeed / 8, 0, 0.72));
        targetYaw = -this.turnRate * (0.2 + i * 0.1) + idleSway;

        if (!this.isGrounded) {
          targetPitch = clamp(0.2 - this.velocity.y * 0.022, -0.22, 0.38);
        } else if (this.isSprinting) {
          // Graceful flowing horizontal stream with subtle rhythmic wave
          targetPitch = (i === 0 ? -0.02 : 0.01) + Math.sin(this.gaitPhase - i * 0.55) * 0.055;
        } else {
          // Flowing S-curve plume at trot & idle
          const baseCurve = i === 0 ? -0.08 : i === 1 ? 0.12 : i === 2 ? 0.09 : -0.03;
          targetPitch = baseCurve + Math.sin(this.gaitPhase - i * 0.55) * 0.045 * this.gaitBlend;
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

    // 4. Animate water droplets & dig dirt puffs
    for (let i = this.fxParticles.length - 1; i >= 0; i--) {
      const p = this.fxParticles[i];
      p.age += dt;
      if (p.age >= p.maxAge) {
        this.fxGroup.remove(p.mesh);
        p.mat.dispose();
        this.fxParticles.splice(i, 1);
      } else {
        p.vel.y -= p.gravity * dt;
        p.mesh.position.addScaledVector(p.vel, dt);
        p.mesh.rotation.x += dt * 7;
        p.mesh.rotation.y += dt * 6;
        p.mat.opacity = (1 - p.age / p.maxAge) * 0.9;
      }
    }
  }
}
