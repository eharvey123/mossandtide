import './style.css';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

import { SoundEngine } from './audio/sound';
import { FoxController, FoxInputState, FoxStepCallbacks } from './player/fox';
import { HudController } from './ui/hud';
import { TouchControls } from './ui/touchControls';
import { AtmosphereSystem } from './world/atmosphere';
import { CozyDetailsSystem } from './world/cozyDetails';
import { WorldEnvironment } from './world/foliage';
import { FoxDenLandmark } from './world/foxDen';
import { clamp, lerp } from './world/noise';
import { ShrineAndScentSystem } from './world/shrines';
import {
  getZone,
  isInsideFoxDen,
  sampleFoxDenRoofY,
  sampleHeight,
  SPAWN_XZ,
  TerrainSystem,
  TIDE_LEVELS,
  ZONES,
  ZoneId,
} from './world/terrain';
import { StylizedWater } from './world/water';
import { WildlifeSystem } from './world/wildlife';

// Detect mobile/touch form factor to tune GPU budget and controls
const isMobile =
  window.matchMedia('(pointer: coarse)').matches ||
  (navigator.maxTouchPoints > 0 && window.innerWidth <= 1024);

// 1. Renderer & Scene Setup
const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: !isMobile,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, isMobile ? 1.5 : 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(
  isMobile ? 62 : 56,
  window.innerWidth / window.innerHeight,
  0.2,
  920,
);

// Selective Bloom + ACES Output Pass
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.34, // strength
  0.55, // radius
  0.92, // high threshold so only fireflies, scent ribbons, lantern mushrooms, treasure sparkles & awakened shrines bloom
);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());

// 2. Build 500x500m World Systems
const terrain = new TerrainSystem(isMobile);
scene.add(terrain.mesh);

let currentTide = TIDE_LEVELS[0];
const water = new StylizedWater(terrain.heightTexture, currentTide);
scene.add(water.mesh);

const atmosphere = new AtmosphereSystem(scene, isMobile);

const shrines = new ShrineAndScentSystem(terrain);
scene.add(shrines.group);

const foxDen = new FoxDenLandmark(terrain);
scene.add(foxDen.group);

const worldEnv = new WorldEnvironment(terrain, shrines.getPositions(), isMobile);
scene.add(worldEnv.group);

const wildlife = new WildlifeSystem();
scene.add(wildlife.group);

const cozyDetails = new CozyDetailsSystem();
scene.add(cozyDetails.group);

const fox = new FoxController(scene);
fox.isResting = true; // Curled up peacefully on Driftwood Cove beach during title screen

const sound = new SoundEngine();

// 3. Game State & HUD
let started = false;
let currentZone: ZoneId | null = null;
const visitedZones = new Set<ZoneId>();
let scentCuePlayed = false;
let butterflyNoseToastShown = false;

const hud = new HudController(
  () => {
    started = true;
    fox.isResting = false;
    sound.init();
    sound.playDiscoveryCue();
    currentZone = getZone(fox.position.x, fox.position.z, fox.position.y);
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

// 4. Input Handling (Keyboard + Mouse + Mobile Multi-Touch)
const keyboardInput: FoxInputState = {
  forward: false,
  backward: false,
  left: false,
  right: false,
  sprint: false,
  jumpHeld: false,
  scentHeld: false,
};

let touchJumpHeld = false;

let cameraYaw = fox.heading + Math.PI;
let cameraPitch = 0.28;
let cameraDistance = isMobile ? 8.2 : 7.6;
let isMouseDragging = false;
let dragMoved = 0;
let lastPointerX = 0;
let lastPointerY = 0;
let userOrbitIdleTime = 0;

const foxCallbacks: FoxStepCallbacks = {
  onFootstep: (surface, sprinting) => {
    sound.playFootstep(surface, sprinting);
  },
  onJump: (isPounce) => {
    sound.playJump(isPounce);
    wildlife.notifyPlayerJump(isPounce);
  },
  onYip: () => {},
  onCoatShake: () => {
    sound.playCoatShake();
  },
  onDig: () => {
    sound.playDig();
  },
  onTailChase: () => {
    sound.playJump(false);
  },
};

const triggerYip = () => {
  if (!started) return;
  sound.init();
  const insideDen = isInsideFoxDen(fox.position.x, fox.position.z, fox.position.y);

  fox.triggerYip({
    ...foxCallbacks,
    onYip: (origin) => {
      sound.playYip();
      cozyDetails.scatterButterflies(origin);
      const yipResp = wildlife.handleFoxYip(origin, 19, insideDen);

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
          hud.showToast(
            'All spirits awakened! Golden hour fills the sky — follow Scent Vision home to the Fox Den.',
            7000,
          );
        }
      } else if (chimed) {
        sound.playChime();
      } else if (yipResp.kitsReleasedHome > 0) {
        hud.showToast('The baby fox kits scamper happily back to play in the Fox Den.');
      } else if (yipResp.kitsJoinedParade > 0) {
        if (yipResp.paradeCount >= 3) {
          hud.showToast('All 3 baby fox kits are bouncing in parade behind you!');
        } else {
          hud.showToast(
            `A baby fox kit joined your parade! (${yipResp.paradeCount}/3 — yip in the Fox Den to let them play home)`,
          );
        }
      }
    },
  });
};

const triggerTreasureInteract = () => {
  if (!started) return;
  sound.init();
  const insideDen = isInsideFoxDen(fox.position.x, fox.position.z, fox.position.y);
  const res = cozyDetails.tryInteract(fox, insideDen, foxCallbacks, (dugName) => {
    sound.playTreasureSparkle(false);
    hud.updateTreasures(cozyDetails.getPlacedCount(), cozyDetails.treasures.length, dugName);
    hud.showToast(`Dug up ${dugName}! Bring it back to decorate the Fox Den.`);
  });

  if (res.action === 'pickup' && res.treasureName) {
    sound.playTreasureSparkle(false);
    hud.updateTreasures(cozyDetails.getPlacedCount(), cozyDetails.treasures.length, res.treasureName);
  } else if (res.action === 'drop' && res.treasureName) {
    hud.updateTreasures(cozyDetails.getPlacedCount(), cozyDetails.treasures.length, null);
    hud.showToast(`Set down ${res.treasureName}.`, 2600);
  } else if (res.action === 'placed' && res.treasureName) {
    const placed = res.placedCount ?? cozyDetails.getPlacedCount();
    const total = res.totalCount ?? cozyDetails.treasures.length;
    sound.playTreasureSparkle(true);
    wildlife.celebrateDenTreasure();
    hud.updateTreasures(placed, total, null);
    if (placed >= total) {
      sound.playDiscoveryCue();
      hud.showToast(`Every coastal treasure now gleams inside the Fox Den! (${placed}/${total})`, 6000);
    } else {
      hud.showToast(`Placed ${res.treasureName} in the Fox Den! (${placed}/${total})`);
    }
  }
};

// Mobile / Touch Controls (virtual analog joystick + action cluster + pinch zoom)
const touchControls = new TouchControls(canvas, {
  onFirstTouch: () => {
    sound.init();
  },
  onJumpChange: (held) => {
    touchJumpHeld = held;
  },
  onYip: () => {
    triggerYip();
  },
  onScentToggle: (active) => {
    if (started && active && !scentCuePlayed) {
      scentCuePlayed = true;
      sound.playDiscoveryCue();
    }
  },
  onDig: () => {
    triggerTreasureInteract();
  },
  onRest: () => {
    if (started) fox.toggleRest();
  },
  onSpin: () => {
    if (started) {
      sound.init();
      fox.triggerTailChase(foxCallbacks);
    }
  },
  onOrbit: (dx, dy) => {
    if (!started) return;
    cameraYaw -= dx * 0.0068;
    cameraPitch = clamp(cameraPitch + dy * 0.0052, 0.06, 1.12);
    userOrbitIdleTime = 0;
  },
  onPinchZoom: (deltaDist) => {
    if (!started) return;
    cameraDistance = clamp(cameraDistance + deltaDist * 0.028, 4.4, 14.5);
  },
});

window.addEventListener('keydown', (e) => {
  if (
    e.repeat &&
    (e.code === 'KeyF' ||
      e.code === 'KeyC' ||
      e.code === 'KeyG' ||
      e.code === 'KeyQ' ||
      e.code === 'KeyH' ||
      e.code === 'KeyM')
  ) {
    return;
  }
  switch (e.code) {
    case 'KeyW':
    case 'ArrowUp':
      keyboardInput.forward = true;
      break;
    case 'KeyS':
    case 'ArrowDown':
      keyboardInput.backward = true;
      break;
    case 'KeyA':
    case 'ArrowLeft':
      keyboardInput.left = true;
      break;
    case 'KeyD':
    case 'ArrowRight':
      keyboardInput.right = true;
      break;
    case 'ShiftLeft':
    case 'ShiftRight':
      keyboardInput.sprint = true;
      break;
    case 'Space':
      if (started) e.preventDefault();
      keyboardInput.jumpHeld = true;
      break;
    case 'KeyE':
      keyboardInput.scentHeld = true;
      if (started && !scentCuePlayed) {
        scentCuePlayed = true;
        sound.playDiscoveryCue();
      }
      break;
    case 'KeyF':
      triggerYip();
      break;
    case 'KeyG':
      triggerTreasureInteract();
      break;
    case 'KeyQ':
      if (started) {
        sound.init();
        fox.triggerTailChase(foxCallbacks);
      }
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
      keyboardInput.forward = false;
      break;
    case 'KeyS':
    case 'ArrowDown':
      keyboardInput.backward = false;
      break;
    case 'KeyA':
    case 'ArrowLeft':
      keyboardInput.left = false;
      break;
    case 'KeyD':
    case 'ArrowRight':
      keyboardInput.right = false;
      break;
    case 'ShiftLeft':
    case 'ShiftRight':
      keyboardInput.sprint = false;
      break;
    case 'Space':
      keyboardInput.jumpHeld = false;
      break;
    case 'KeyE':
      keyboardInput.scentHeld = false;
      break;
  }
});

canvas.addEventListener('contextmenu', (e) => e.preventDefault());

// Desktop Mouse Orbit / Right-Click Scent / Quick-Click Yip (touch handled cleanly by TouchControls)
canvas.addEventListener('pointerdown', (e) => {
  if (!started || e.pointerType === 'touch') return;
  sound.init();
  if (e.button === 2) {
    keyboardInput.scentHeld = true;
    return;
  }
  if (e.button === 0) {
    isMouseDragging = true;
    dragMoved = 0;
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;
  }
});

window.addEventListener('pointermove', (e) => {
  if (!started || e.pointerType === 'touch') return;
  if (document.pointerLockElement === canvas) {
    cameraYaw -= e.movementX * 0.0038;
    cameraPitch = clamp(cameraPitch + e.movementY * 0.0032, 0.05, 1.12);
    userOrbitIdleTime = 0;
    return;
  }
  if (!isMouseDragging) return;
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
  if (e.pointerType === 'touch') return;
  if (e.button === 2) {
    keyboardInput.scentHeld = false;
    return;
  }
  if (e.button === 0 && isMouseDragging) {
    isMouseDragging = false;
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

const handleResize = () => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.fov = w < h ? 65 : isMobile ? 60 : 56;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  composer.setSize(w, h);
};

window.addEventListener('resize', handleResize);
window.addEventListener('orientationchange', () => window.setTimeout(handleResize, 120));
handleResize();

// 5. Main Game Loop (60 FPS target)
const clock = new THREE.Clock();
let elapsed = 0;
const smoothCamPos = new THREE.Vector3(SPAWN_XZ.x - 18, 16, SPAWN_XZ.z + 24);
const smoothCamTarget = new THREE.Vector3(SPAWN_XZ.x + 12, 5, SPAWN_XZ.z - 16);

const combinedInput: FoxInputState = {
  forward: false,
  backward: false,
  left: false,
  right: false,
  sprint: false,
  jumpHeld: false,
  scentHeld: false,
  analogX: 0,
  analogZ: 0,
};

function animate(): void {
  requestAnimationFrame(animate);

  const dt = Math.min(clock.getDelta(), 0.05);
  elapsed += dt;

  // Merge keyboard + mobile touch inputs
  combinedInput.forward = keyboardInput.forward;
  combinedInput.backward = keyboardInput.backward;
  combinedInput.left = keyboardInput.left;
  combinedInput.right = keyboardInput.right;
  combinedInput.sprint = keyboardInput.sprint || touchControls.sprint;
  combinedInput.jumpHeld = keyboardInput.jumpHeld || touchJumpHeld;
  combinedInput.scentHeld = keyboardInput.scentHeld || touchControls.scentToggled;
  combinedInput.analogX = touchControls.analogX;
  combinedInput.analogZ = touchControls.analogZ;

  const awakenedCount = shrines.getAwakenedCount();
  const targetTide = TIDE_LEVELS[awakenedCount];
  currentTide = lerp(currentTide, targetTide, Math.min(1, dt * 0.45));

  // Update Shrines & Scent Vision
  const scentLeadPoint = shrines.update(dt, elapsed, fox.position, started && combinedInput.scentHeld);

  // Update Fox Den glow, Wildlife (with Baby Fox Parade!), Butterflies, Leaf Piles & Treasures
  foxDen.update(elapsed);
  wildlife.update(dt, elapsed, fox.position, fox.heading, started && fox.isResting, (isBaby) => {
    sound.playNpcFoxYip(isBaby);
  });
  cozyDetails.update(
    dt,
    elapsed,
    fox,
    (bigPounce) => sound.playLeafRustle(bigPounce),
    () => {
      if (started && !butterflyNoseToastShown) {
        butterflyNoseToastShown = true;
        hud.showToast('A butterfly gently perched on your nose.');
      }
    },
  );

  // Choose Fox Head Look-At target: active scent trail > nearby shrine > nearby wildlife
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
    fox.update(dt, elapsed, combinedInput, cameraYaw, terrain, currentTide, lookTarget, foxCallbacks);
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

  // Zone Detection & Contextual Interaction Prompts
  const insideDen = isInsideFoxDen(fox.position.x, fox.position.z, fox.position.y);
  const isTouch = touchControls.isTouchDevice;

  if (started) {
    const zone = getZone(fox.position.x, fox.position.z, fox.position.y);
    if (zone !== currentZone) {
      currentZone = zone;
      hud.showZoneBanner(ZONES[zone]);
      if (!visitedZones.has(zone)) {
        visitedZones.add(zone);
        sound.playDiscoveryCue();
        if (zone === 'den') {
          hud.showToast(
            isTouch
              ? 'You found the Fox Den — bring treasures here or tap Rest to curl up.'
              : 'You found the Fox Den — bring treasures here or press C to rest.',
          );
        }
      }
    }
    sound.updateAmbient(zone, fox.position.y - currentTide);

    // Update mobile contextual button states (Dig/Take/Place highlight + Rest active glow)
    touchControls.updateContextualButtons(fox.isResting, cozyDetails.getInteractionContext(fox.position, insideDen));

    const treasurePrompt = cozyDetails.getPrompt(fox.position, insideDen, isTouch);
    const nearDormant = shrines.getNearestShrine(fox.position, 9.5);
    if (treasurePrompt) {
      hud.setPrompt(treasurePrompt);
    } else if (nearDormant && !nearDormant.awakened) {
      hud.setPrompt(isTouch ? 'Tap Yip to awaken the spirit' : 'Press F or Click to Yip and awaken the spirit');
    } else if (insideDen && !fox.isResting) {
      hud.setPrompt(
        isTouch
          ? wildlife.getParadeCount() > 0
            ? 'Tap Rest to nap with the kits — or Yip to let them play home'
            : 'Tap Rest to curl up in the Fox Den — or Yip with the kits'
          : wildlife.getParadeCount() > 0
            ? 'Press C to nap with the kits — or F to let them play home'
            : 'Press C to curl up in the Fox Den — or F to yip with the kits',
      );
    } else if (awakenedCount === 0 && elapsed < 14 && !combinedInput.scentHeld) {
      hud.setPrompt(isTouch ? 'Tap Scent to follow the windborne trail' : 'Hold E or Right-Click for Scent Vision');
    } else {
      hud.setPrompt(null);
    }
  }

  // Camera Update
  if (!started) {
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
    } else if (!isMouseDragging && userOrbitIdleTime > 1.8) {
      const speed = Math.hypot(fox.velocity.x, fox.velocity.z);
      if (speed > 1.5) {
        const behindYaw = fox.heading + Math.PI;
        let diff = behindYaw - cameraYaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        cameraYaw += diff * Math.min(1, dt * 1.15);
      }
    }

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

    const camGround = Math.max(sampleHeight(desiredPos.x, desiredPos.z), currentTide) + 0.85;
    if (desiredPos.y < camGround) desiredPos.y = camGround;
    if (insideDen) {
      const ceilingCap = foxDen.center.y + 3.25;
      if (desiredPos.y > ceilingCap) desiredPos.y = ceilingCap;
    } else {
      const camRoof = sampleFoxDenRoofY(desiredPos.x, desiredPos.z);
      if (camRoof !== null && desiredPos.y < camRoof + 0.9) {
        desiredPos.y = camRoof + 0.9;
      }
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
  atmosphere.update(
    dt,
    elapsed,
    dayProgress,
    started && combinedInput.scentHeld,
    water,
    camera.position,
    fox.position,
  );
  water.update(dt, currentTide);
  worldEnv.update(dt, elapsed, fox.position, atmosphere.fog.color, atmosphere.fog.density, dayProgress);

  composer.render();
}

animate();
