import * as THREE from 'three';
import { WORLD_SIZE } from './terrain';

export class StylizedWater {
  public readonly mesh: THREE.Mesh;
  public readonly uniforms: {
    uTime: { value: number };
    uTideLevel: { value: number };
    uSunDir: { value: THREE.Vector3 };
    uDeepColor: { value: THREE.Color };
    uShallowColor: { value: THREE.Color };
    uSkyColor: { value: THREE.Color };
    uSunColor: { value: THREE.Color };
    uFogColor: { value: THREE.Color };
    uFogDensity: { value: number };
    uHeightMap: { value: THREE.DataTexture };
    uWorldSize: { value: number };
  };

  constructor(heightTexture: THREE.DataTexture, initialTide: number) {
    this.uniforms = {
      uTime: { value: 0 },
      uTideLevel: { value: initialTide },
      uSunDir: { value: new THREE.Vector3(0.4, 0.5, -0.5).normalize() },
      uDeepColor: { value: new THREE.Color('#23465a') },
      uShallowColor: { value: new THREE.Color('#4f8f96') },
      uSkyColor: { value: new THREE.Color('#9ab9c9') },
      uSunColor: { value: new THREE.Color('#fff1d6') },
      uFogColor: { value: new THREE.Color('#b6cbd6') },
      uFogDensity: { value: 0.0068 },
      uHeightMap: { value: heightTexture },
      uWorldSize: { value: WORLD_SIZE },
    };

    const geo = new THREE.PlaneGeometry(1150, 1150, 160, 160);
    geo.rotateX(-Math.PI / 2);

    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uTideLevel;
        varying vec3 vWorldPos;
        varying float vWave;

        void main() {
          vec3 pos = position;
          vec4 wp = modelMatrix * vec4(pos, 1.0);
          float w1 = sin(wp.x * 0.14 + uTime * 1.15) * cos(wp.z * 0.11 + uTime * 0.85) * 0.12;
          float w2 = sin((wp.x * 0.27 - wp.z * 0.21) + uTime * 1.7) * 0.05;
          float wave = w1 + w2;
          pos.y += wave;
          vWave = wave;
          vec4 finalWorld = modelMatrix * vec4(pos, 1.0);
          vWorldPos = finalWorld.xyz;
          gl_Position = projectionMatrix * viewMatrix * finalWorld;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uTideLevel;
        uniform vec3 uSunDir;
        uniform vec3 uDeepColor;
        uniform vec3 uShallowColor;
        uniform vec3 uSkyColor;
        uniform vec3 uSunColor;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        uniform sampler2D uHeightMap;
        uniform float uWorldSize;

        varying vec3 vWorldPos;
        varying float vWave;

        void main() {
          // Sample baked terrain heightmap for real-time shoreline depth & foam
          vec2 uv = (vWorldPos.xz / uWorldSize) + 0.5;
          float terrainH = -5.6;
          if (uv.x >= 0.0 && uv.x <= 1.0 && uv.y >= 0.0 && uv.y <= 1.0) {
            terrainH = texture2D(uHeightMap, uv).r * 36.0 - 6.0;
          }

          float waterDepth = (uTideLevel + vWave) - terrainH;

          // Subtle wave-perturbed normal
          vec3 N = normalize(vec3(
            cos(vWorldPos.x * 0.18 + uTime * 1.3) * 0.08 + sin(vWorldPos.z * 0.31 - uTime * 1.5) * 0.04,
            1.0,
            sin(vWorldPos.z * 0.16 + uTime * 1.1) * 0.08 + cos(vWorldPos.x * 0.25 + uTime * 1.4) * 0.04
          ));

          vec3 V = normalize(cameraPosition - vWorldPos);
          float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.2);

          // Shallow to deep color transition
          float shallowFactor = smoothstep(3.6, 0.15, waterDepth);
          vec3 baseCol = mix(uDeepColor, uShallowColor, shallowFactor);

          // Fresnel sky reflection
          vec3 col = mix(baseCol, uSkyColor, clamp(fresnel * 0.72 + 0.08, 0.0, 0.85));

          // Stylized sun specular sparkle
          vec3 H = normalize(normalize(uSunDir) + V);
          float spec = pow(max(dot(N, H), 0.0), 96.0);
          col += uSunColor * spec * 0.65;

          // Animated shoreline white foam band
          float foamWave = sin(waterDepth * 9.5 - uTime * 2.4 + sin(vWorldPos.x * 0.4 + vWorldPos.z * 0.35) * 2.0);
          float shoreLine = smoothstep(0.65, 0.05, waterDepth);
          float foamRipple = smoothstep(0.35, 0.85, foamWave) * smoothstep(1.35, 0.15, waterDepth);
          float foam = clamp(shoreLine * 0.92 + foamRipple * 0.45, 0.0, 1.0);
          col = mix(col, vec3(0.94, 0.97, 0.98), foam * 0.82);

          // Distance exponential fog matching scene FogExp2
          float dist = length(cameraPosition - vWorldPos);
          float fogFactor = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
          col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

          float alpha = clamp(smoothstep(-0.04, 0.38, waterDepth) * 0.88 + foam * 0.25, 0.0, 0.96);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.position.y = initialTide;
    this.mesh.renderOrder = 1;
  }

  public update(dt: number, tideLevel: number): void {
    this.uniforms.uTime.value += dt;
    this.uniforms.uTideLevel.value = tideLevel;
    this.mesh.position.y = tideLevel;
  }
}
