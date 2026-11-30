import * as THREE from 'three';
import { clamp, lerp } from './noise';
import { StylizedWater } from './water';

interface AtmospherePreset {
  sunElevation: number;
  sunAzimuth: number;
  sunColor: THREE.Color;
  sunIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  skyTop: THREE.Color;
  skyHorizon: THREE.Color;
  fogColor: THREE.Color;
  fogDensity: number;
  waterDeep: THREE.Color;
  waterShallow: THREE.Color;
  mistOpacity: number;
}

const PRESETS: AtmospherePreset[] = [
  // 0 shrines: misty blue morning
  {
    sunElevation: 0.34,
    sunAzimuth: -0.95,
    sunColor: new THREE.Color('#dcecf7'),
    sunIntensity: 1.55,
    hemiSky: new THREE.Color('#a4c4d9'),
    hemiGround: new THREE.Color('#2f443d'),
    hemiIntensity: 0.95,
    skyTop: new THREE.Color('#6b95b5'),
    skyHorizon: new THREE.Color('#bdd2dd'),
    fogColor: new THREE.Color('#b6cbd6'),
    fogDensity: 0.0052,
    waterDeep: new THREE.Color('#23465a'),
    waterShallow: new THREE.Color('#4c8890'),
    mistOpacity: 0.32,
  },
  // 2 shrines: crisp bright afternoon
  {
    sunElevation: 0.62,
    sunAzimuth: -0.35,
    sunColor: new THREE.Color('#fff5e0'),
    sunIntensity: 2.15,
    hemiSky: new THREE.Color('#9ad0f2'),
    hemiGround: new THREE.Color('#3b553f'),
    hemiIntensity: 1.05,
    skyTop: new THREE.Color('#4a89be'),
    skyHorizon: new THREE.Color('#cbe2ec'),
    fogColor: new THREE.Color('#c2dbe6'),
    fogDensity: 0.0033,
    waterDeep: new THREE.Color('#1d4d6b'),
    waterShallow: new THREE.Color('#45a1a6'),
    mistOpacity: 0.14,
  },
  // 4 shrines: warm golden-hour sunset
  {
    sunElevation: 0.2,
    sunAzimuth: 0.55,
    sunColor: new THREE.Color('#ffb66e'),
    sunIntensity: 2.45,
    hemiSky: new THREE.Color('#f2a97e'),
    hemiGround: new THREE.Color('#3d3832'),
    hemiIntensity: 0.95,
    skyTop: new THREE.Color('#4c5c8a'),
    skyHorizon: new THREE.Color('#f4b17b'),
    fogColor: new THREE.Color('#e3b18a'),
    fogDensity: 0.0028,
    waterDeep: new THREE.Color('#28415c'),
    waterShallow: new THREE.Color('#6e8f8c'),
    mistOpacity: 0.08,
  },
];

export class AtmosphereSystem {
  public readonly sunLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly skyMesh: THREE.Mesh;
  public readonly fog: THREE.FogExp2;
  public readonly mistGroup: THREE.Group;

  private readonly skyUniforms: {
    uTopColor: { value: THREE.Color };
    uHorizonColor: { value: THREE.Color };
    uSunColor: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uScentFactor: { value: number };
  };

  private readonly mistMaterials: THREE.MeshBasicMaterial[] = [];
  private progress = 0;
  private scentBlend = 0;

  constructor(scene: THREE.Scene, mobile = false) {
    this.fog = new THREE.FogExp2(PRESETS[0].fogColor.getHex(), PRESETS[0].fogDensity);
    scene.fog = this.fog;

    this.hemiLight = new THREE.HemisphereLight(
      PRESETS[0].hemiSky,
      PRESETS[0].hemiGround,
      PRESETS[0].hemiIntensity,
    );
    scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(PRESETS[0].sunColor, PRESETS[0].sunIntensity);
    this.sunLight.castShadow = true;
    const shadowSize = mobile ? 1024 : 2048;
    this.sunLight.shadow.mapSize.set(shadowSize, shadowSize);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 360;
    const d = 110;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    // Procedural Sky Dome sized for the 500x500m world
    this.skyUniforms = {
      uTopColor: { value: PRESETS[0].skyTop.clone() },
      uHorizonColor: { value: PRESETS[0].skyHorizon.clone() },
      uSunColor: { value: PRESETS[0].sunColor.clone() },
      uSunDir: { value: new THREE.Vector3(0.4, 0.35, -0.8).normalize() },
      uScentFactor: { value: 0 },
    };

    const skyGeo = new THREE.SphereGeometry(760, 32, 20);
    const skyMat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uTopColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunColor;
        uniform vec3 uSunDir;
        uniform float uScentFactor;
        varying vec3 vDir;

        void main() {
          float h = clamp(vDir.y, 0.0, 1.0);
          vec3 col = mix(uHorizonColor, uTopColor, pow(h, 0.55));
          float sunAmt = max(dot(normalize(vDir), normalize(uSunDir)), 0.0);
          col += uSunColor * pow(sunAmt, 14.0) * 0.42;
          col += uSunColor * pow(sunAmt, 180.0) * 0.9;
          vec3 scentTint = mix(col, vec3(0.28, 0.42, 0.48), 0.35);
          col = mix(col, scentTint, uScentFactor);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    this.skyMesh = new THREE.Mesh(skyGeo, skyMat);
    scene.add(this.skyMesh);

    // Low-lying forest floor mist layers across the 500m Mossy Canopy
    this.mistGroup = new THREE.Group();
    const mistTex = this.createMistTexture();
    const mistCoords = [
      { x: -52, y: 9.2, z: -42, s: 68 },
      { x: -24, y: 9.8, z: -24, s: 62 },
      { x: -70, y: 8.4, z: -56, s: 66 },
      { x: -16, y: 7.5, z: 10, s: 52 },
      { x: 16, y: 8.6, z: -34, s: 58 },
    ];
    const mistGeo = new THREE.PlaneGeometry(1, 1);
    mistGeo.rotateX(-Math.PI / 2);
    for (const m of mistCoords) {
      const mat = new THREE.MeshBasicMaterial({
        map: mistTex,
        color: '#d8e9f0',
        transparent: true,
        opacity: PRESETS[0].mistOpacity,
        depthWrite: false,
      });
      this.mistMaterials.push(mat);
      const plane = new THREE.Mesh(mistGeo, mat);
      plane.position.set(m.x, m.y, m.z);
      plane.scale.set(m.s, 1, m.s);
      this.mistGroup.add(plane);
    }
    scene.add(this.mistGroup);
  }

  private createMistTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    grad.addColorStop(0, 'rgba(255,255,255,0.65)');
    grad.addColorStop(0.55, 'rgba(255,255,255,0.22)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  public update(
    dt: number,
    time: number,
    targetProgress: number,
    scentActive: boolean,
    water: StylizedWater,
    cameraPos: THREE.Vector3,
    shadowFocusPos: THREE.Vector3,
  ): void {
    this.progress = lerp(this.progress, clamp(targetProgress, 0, 1), Math.min(1, dt * 0.65));
    this.scentBlend = lerp(this.scentBlend, scentActive ? 1 : 0, Math.min(1, dt * 4.5));

    const pA = this.progress < 0.5 ? PRESETS[0] : PRESETS[1];
    const pB = this.progress < 0.5 ? PRESETS[1] : PRESETS[2];
    const t = this.progress < 0.5 ? this.progress * 2 : (this.progress - 0.5) * 2;

    const elev = lerp(pA.sunElevation, pB.sunElevation, t);
    const azim = lerp(pA.sunAzimuth, pB.sunAzimuth, t);

    const sunDir = new THREE.Vector3(
      Math.cos(elev) * Math.sin(azim),
      Math.sin(elev),
      Math.cos(elev) * Math.cos(azim),
    ).normalize();

    // Keep crisp shadow frustum centered around the fox anywhere on the 500x500m headland
    this.sunLight.target.position.copy(shadowFocusPos);
    this.sunLight.position.copy(shadowFocusPos).addScaledVector(sunDir, 150);

    this.sunLight.color.copy(pA.sunColor).lerp(pB.sunColor, t);
    this.sunLight.intensity = lerp(pA.sunIntensity, pB.sunIntensity, t) * (1 - this.scentBlend * 0.25);

    this.hemiLight.color.copy(pA.hemiSky).lerp(pB.hemiSky, t);
    this.hemiLight.groundColor.copy(pA.hemiGround).lerp(pB.hemiGround, t);
    this.hemiLight.intensity = lerp(pA.hemiIntensity, pB.hemiIntensity, t) * (1 - this.scentBlend * 0.15);

    this.skyUniforms.uTopColor.value.copy(pA.skyTop).lerp(pB.skyTop, t);
    this.skyUniforms.uHorizonColor.value.copy(pA.skyHorizon).lerp(pB.skyHorizon, t);
    this.skyUniforms.uSunColor.value.copy(this.sunLight.color);
    this.skyUniforms.uSunDir.value.copy(sunDir);
    this.skyUniforms.uScentFactor.value = this.scentBlend;

    this.fog.color.copy(pA.fogColor).lerp(pB.fogColor, t);
    if (this.scentBlend > 0.01) {
      this.fog.color.lerp(new THREE.Color('#3b5663'), this.scentBlend * 0.42);
    }
    this.fog.density = lerp(pA.fogDensity, pB.fogDensity, t) + this.scentBlend * 0.0014;

    water.uniforms.uSunDir.value.copy(sunDir);
    water.uniforms.uSunColor.value.copy(this.sunLight.color);
    water.uniforms.uSkyColor.value.copy(this.skyUniforms.uHorizonColor.value);
    water.uniforms.uFogColor.value.copy(this.fog.color);
    water.uniforms.uFogDensity.value = this.fog.density;
    water.uniforms.uDeepColor.value.copy(pA.waterDeep).lerp(pB.waterDeep, t);
    water.uniforms.uShallowColor.value.copy(pA.waterShallow).lerp(pB.waterShallow, t);

    this.skyMesh.position.copy(cameraPos);

    const targetMist = lerp(pA.mistOpacity, pB.mistOpacity, t);
    this.mistGroup.children.forEach((child, idx) => {
      child.rotation.y = time * (0.012 + idx * 0.003);
      this.mistMaterials[idx].opacity = targetMist;
      this.mistMaterials[idx].color.copy(this.fog.color);
    });
  }
}
