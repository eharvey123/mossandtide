import './style.css';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

import { SoundEngine } from './audio/sound';
import { FoxController, FoxInputState } from './player/fox';
import { HudController } from './ui/hud';
import { AtmosphereSystem } from './world/atmosphere';
import { WorldEnvironment } from './world/foliage';
import { FoxDenLandmark } from './world/foxDen';
import { clamp, lerp } from './world/noise';
import { ShrineAndScentSystem } from './world/shrines';
import {
  getZone,
  isInsideFoxDen,
  sampleHeight,
  SPAWN_XZ,
  TerrainSystem,
  TIDE_LEVELS,
  ZONES,
  ZoneId,
} from './world/terrain';
import { StylizedWater } from './world/water';
import { WildlifeSystem } from './world/wildlife';

// 1. Renderer & Scene Setup
const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(56, window.innerWidth / window.innerHeight, 0.2, 920);

// Selective Bloom + ACES Output Pass
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.34, // strength
  0.55, // radius
  0.92, // high threshold so only fireflies, scent ribbons, lantern mushrooms, soundwaves & awakened shrines bloom
);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());

// 2. Build 500x500m World Systems
const terrain = new TerrainSystem();
scene.add(terrain.mesh);

let currentTide = TIDE_LEVELS[0];
const water = new StylizedWater(terrain.heightTexture, currentTide);
scene.add(water.mesh);

const atmosphere = new AtmosphereSystem(scene);

const shrines = new ShrineAndScentSystem(terrain);
scene.add(shrines.group);

const foxDen = new FoxDenLandmark(terrain);
scene.add(foxDen.group);

const worldEnv = new WorldEnvironment(terrain, shrines.getPositions());
scene.add(worldEnv.group);

const wildlife = new WildlifeSystem();
scene.add(wildlife.group);

const fox = new FoxController(scene);
fox.isResting = true; // Curled up peacefully on Driftwood Cove beach during title screen

const sound = new SoundEngine();

// 3. Game State & HUD
let started = false;
let currentZone: ZoneId | null = null;
const visitedZones = new Set<ZoneId>();
let scentCuePlayed = false;

const hud = new HudController(
  () => {
    started = true;
    fox.isResting = false;
    sound.init();
    sound.playDiscoveryCue();
    currentZone = getZone(fox.position.x, fox.position.z);
    visitedZones.add(currentZone);
    hud.showZoneBanner(ZONES[currentZone]);
  },
  () => {
    sound.init();
    const nextMuted = !sound.isMuted();
    sound.setMuted(nextMuted);
    return nextMuted;
  },
);

// 4. Input Handling (Keyboard + Smooth Mouse Drag Orbit + Right-Click Scent + Left-Click Yip)
const input: FoxInputState = {
  forward: false,
  backward: false,
  left: false,
  right: false,
  sprint: false,
  jumpHeld: false,
  scentHeld: false,
};

let cameraYaw = fox.heading + Math.PI;
let cameraPitch = 0.28;
let cameraDistance = 7.6;
let isDragging = false;
let dragMoved = 0;
let lastPointerX = 0;
let lastPointerY = 0;
let userOrbitIdleTime = 0;

const triggerYip = () => {
  if (!started) return;
  sound.init();
  fox.triggerYip({
    onFootstep: () => {},
    onJump: () => {},
    onYip: (origin) => {
      sound.playYip();
      wildlife.handleFoxYip(origin, 19);

      const { awakened, chimed } = shrines.handleFoxYip(origin);
      if (awakened) {
        const count = shrines.getAwakenedCount();
        hud.updateShrines(count);
        sound.playShrineAwaken(count);

        if (count === 1) {
          hud.showToast(`${awakened.name} awakened — the morning mist begins to lift.`);
        } else if (count === 2) {
          hud.showToast(`${awakened.name} awakened — the tide recedes further along the cove.`);
        } else if (count === 3) {
          hud.showToast('The tide recedes! A dry sandbar emerges toward The Sunken Arch.');
        } else if (count === 4) {
          hud.showToast('All spirits awakened. Golden hour washes across Moss & Tide.', 6500);
        }
      } else if (chimed) {
        sound.playChime();
      }
    },
  });
};

window.addEventListener('keydown', (e) => {
  if (e.repeat && (e.code === 'KeyF' || e.code === 'KeyC' || e.code === 'KeyH' || e.code === 'KeyM')) {
    return;
  }
  switch (e.code) {
    case 'KeyW':
    case 'ArrowUp':
      input.forward = true;
      break;
    case 'KeyS':
    case 'ArrowDown':
      input.backward = true;
      break;
    case 'KeyA':
    case 'ArrowLeft':
      input.left = true;
      break;
    case 'KeyD':
    case 'ArrowRight':
      input.right = true;
      break;
    case 'ShiftLeft':
    case 'ShiftRight':
      input.sprint = true;
      break;
    case 'Space':
      if (started) e.preventDefault();
      input.jumpHeld = true;
      break;
    case 'KeyE':
      input.scentHeld = true;
      if (started && !scentCuePlayed) {
        scentCuePlayed = true;
        sound.playDiscoveryCue();
      }
      break;
    case 'KeyF':
      triggerYip();
      break;
    case 'KeyC':
      if (started) fox.toggleRest();
      break;
    case 'KeyH':
      if (started) hud.toggleControls();
      break;
    case 'KeyM': {
      sound.init();
      const m = !sound.isMuted();
      sound.setMuted(m);
      hud.setMuteVisual(m);
      break;
    }
  }
});

window.addEventListener('keyup', (e) => {
  switch (e.code) {
    case 'KeyW':
    case 'ArrowUp':
      input.forward = false;
      break;
    case 'KeyS':
    case 'ArrowDown':
      input.backward = false;
      break;
    case 'KeyA':
    case 'ArrowLeft':
      input.left = false;
      break;
    case 'KeyD':
    case 'ArrowRight':
      input.right = false;
      break;
    case 'ShiftLeft':
    case 'ShiftRight':
      input.sprint = false;
      break;
    case 'Space':
      input.jumpHeld = false;
      break;
    case 'KeyE':
      input.scentHeld = false;
      break;
  }
});

canvas.addEventListener('contextmenu', (e) => e.preventDefault());

canvas.addEventListener('pointerdown', (e) => {
  if (!started) return;
  sound.init();
  if (e.button === 2) {
    input.scentHeld = true;
    return;
  }
  if (e.button === 0) {
    isDragging = true;
    dragMoved = 0;
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;
  }
});

window.addEventListener('pointermove', (e) => {
  if (!started) return;
  if (document.pointerLockElement === canvas) {
    cameraYaw -= e.movementX * 0.0038;
    cameraPitch = clamp(cameraPitch + e.movementY * 0.0032, 0.05, 1.12);
    userOrbitIdleTime = 0;
    return;
  }
  if (!isDragging) return;
  const dx = e.clientX - lastPointerX;
  const dy = e.clientY - lastPointerY;
  lastPointerX = e.clientX;
  lastPointerY = e.clientY;
  dragMoved += Math.hypot(dx, dy);

  cameraYaw -= dx * 0.0055;
  cameraPitch = clamp(cameraPitch + dy * 0.0042, 0.06, 1.12);
  userOrbitIdleTime = 0;
});

window.addEventListener('pointerup', (e) => {
  if (e.button === 2) {
    input.scentHeld = false;
    return;
  }
  if (e.button === 0 && isDragging) {
    isDragging = false;
    if (started && dragMoved < 7) {
      triggerYip();
    }
  }
});

canvas.addEventListener(
  'wheel',
  (e) => {
    if (!started) return;
    cameraDistance = clamp(cameraDistance + e.deltaY * 0.004, 4.2, 14.5);
  },
  { passive: true },
);

window.addEventListener('resize', () => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  composer.setSize(w, h);
});

// 5. Main Game Loop (60 FPS target)
const clock = new THREE.Clock();
let elapsed = 0;
const smoothCamPos = new THREE.Vector3(SPAWN_XZ.x - 18, 16, SPAWN_XZ.z + 24);
const smoothCamTarget = new THREE.Vector3(SPAWN_XZ.x + 12, 5, SPAWN_XZ.z - 16);

const foxCallbacks = {
  onFootstep: (surface: Parameters<SoundEngine['playFootstep']>[0], sprinting: boolean) => {
    sound.playFootstep(surface, sprinting);
  },
  onJump: (isPounce: boolean) => {
    sound.playJump(isPounce);
  },
  onYip: () => {},
};

function animate(): void {
  requestAnimationFrame(animate);

  const dt = Math.min(clock.getDelta(), 0.05);
  elapsed += dt;

  const awakenedCount = shrines.getAwakenedCount();
  const targetTide = TIDE_LEVELS[awakenedCount];
  currentTide = lerp(currentTide, targetTide, Math.min(1, dt * 0.45));

  // Update Shrines & Scent Vision
  const scentLeadPoint = shrines.update(dt, elapsed, fox.position, started && input.scentHeld);

  // Update Fox Den glow & Wildlife (foxes, kits, squirrels, gulls, puffins, sandpipers, herons, crabs)
  foxDen.update(elapsed);
  wildlife.update(dt, elapsed, fox.position, started && fox.isResting, (isBaby) => {
    sound.playNpcFoxYip(isBaby);
  });

  // Choose Fox Head Look-At target: active scent trail > nearby shrine > nearby wildlife (kits/foxes/squirrels/birds)
  let lookTarget: THREE.Vector3 | null = scentLeadPoint;
  if (!lookTarget) {
    const nearShrine = shrines.getNearestShrine(fox.position, 15);
    if (nearShrine) {
      lookTarget = nearShrine.position.clone().add(new THREE.Vector3(0, 1.8, 0));
    } else {
      lookTarget = wildlife.getNearestInterestPoint(fox.position, 15);
    }
  }

  // Update Fox Physics & Procedural Animation
  if (started) {
    fox.update(dt, elapsed, input, cameraYaw, terrain, currentTide, lookTarget, foxCallbacks);
  } else {
    fox.update(
      dt,
      elapsed,
      { forward: false, backward: false, left: false, right: false, sprint: false, jumpHeld: false, scentHeld: false },
      cameraYaw,
      terrain,
      currentTide,
      null,
      foxCallbacks,
    );
  }

  // Zone Detection & Reactive Ambient Audio / Piano Cues
  const insideDen = isInsideFoxDen(fox.position.x, fox.position.z);
  if (started) {
    const zone = getZone(fox.position.x, fox.position.z);
    if (zone !== currentZone) {
      currentZone = zone;
      hud.showZoneBanner(ZONES[zone]);
      if (!visitedZones.has(zone)) {
        visitedZones.add(zone);
        sound.playDiscoveryCue();
        if (zone === 'den') {
          hud.showToast('You found the Fox Den — press C to curl up by the leafy nest.');
        }
      }
    }
    sound.updateAmbient(zone, fox.position.y - currentTide);

    // Contextual interaction prompt
    const nearDormant = shrines.getNearestShrine(fox.position, 9.5);
    if (nearDormant && !nearDormant.awakened) {
      hud.setPrompt('Press F or Click to Yip and awaken the spirit');
    } else if (insideDen && !fox.isResting) {
      hud.setPrompt('Press C to curl up in the Fox Den — or F to yip with the kits');
    } else if (awakenedCount === 0 && elapsed < 14 && !input.scentHeld) {
      hud.setPrompt('Hold E or Right-Click for Scent Vision');
    } else {
      hud.setPrompt(null);
    }
  }

  // Camera Update
  if (!started) {
    // Frameless Title Screen: sweeping coastal orbit above Driftwood Cove & the 500m headland
    const titleAngle = elapsed * 0.08;
    const desiredPos = new THREE.Vector3(
      SPAWN_XZ.x + 14 + Math.cos(titleAngle) * 46,
      19.5 + Math.sin(elapsed * 0.25) * 1.8,
      SPAWN_XZ.z - 8 + Math.sin(titleAngle) * 38,
    );
    const desiredTarget = new THREE.Vector3(SPAWN_XZ.x + 28, 6.5, SPAWN_XZ.z - 34);
    smoothCamPos.lerp(desiredPos, Math.min(1, dt * 1.5));
    smoothCamTarget.lerp(desiredTarget, Math.min(1, dt * 1.5));
    camera.position.copy(smoothCamPos);
    camera.lookAt(smoothCamTarget);
  } else {
    userOrbitIdleTime += dt;

    if (fox.isResting) {
      cameraYaw += dt * 0.22;
      cameraPitch = lerp(cameraPitch, insideDen ? 0.18 : 0.24, Math.min(1, dt * 2.5));
    } else if (!isDragging && userOrbitIdleTime > 1.8) {
      const speed = Math.hypot(fox.velocity.x, fox.velocity.z);
      if (speed > 1.5) {
        const behindYaw = fox.heading + Math.PI;
        let diff = behindYaw - cameraYaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        cameraYaw += diff * Math.min(1, dt * 1.15);
      }
    }

    // Gently draw camera closer & lower inside the cozy Fox Den so it glides cleanly under the mossy roof
    const maxDist = insideDen ? 4.3 : cameraDistance;
    const dist = fox.isResting ? (insideDen ? 3.8 : 5.2) : Math.min(cameraDistance, maxDist);
    const effectivePitch = insideDen ? clamp(cameraPitch, 0.06, 0.34) : cameraPitch;

    const horiz = Math.cos(effectivePitch) * dist;
    const vert = Math.sin(effectivePitch) * dist;

    const desiredPos = new THREE.Vector3(
      fox.position.x + Math.sin(cameraYaw) * horiz,
      fox.position.y + (insideDen ? 0.95 : 1.15) + vert,
      fox.position.z + Math.cos(cameraYaw) * horiz,
    );

    // Keep camera above terrain & water surface, and below the Fox Den ceiling when inside
    const camGround = Math.max(sampleHeight(desiredPos.x, desiredPos.z), currentTide) + 0.85;
    if (desiredPos.y < camGround) desiredPos.y = camGround;
    if (insideDen) {
      const ceilingCap = foxDen.center.y + 3.25;
      if (desiredPos.y > ceilingCap) desiredPos.y = ceilingCap;
    }

    const desiredTarget = new THREE.Vector3(
      fox.position.x,
      fox.position.y + (fox.isResting ? 0.45 : 1.0),
      fox.position.z,
    );

    smoothCamPos.lerp(desiredPos, Math.min(1, dt * 7.5));
    smoothCamTarget.lerp(desiredTarget, Math.min(1, dt * 9.5));
    camera.position.copy(smoothCamPos);
    camera.lookAt(smoothCamTarget);
  }

  // Update Atmosphere, Water & Foliage Shaders
  const dayProgress = awakenedCount / 4;
  atmosphere.update(dt, elapsed, dayProgress, started && input.scentHeld, water, camera.position, fox.position);
  water.update(dt, currentTide);
  worldEnv.update(dt, elapsed, fox.position, atmosphere.fog.color, atmosphere.fog.density, dayProgress);

  composer.render();
}

animate();
