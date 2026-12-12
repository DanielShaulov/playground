import * as THREE from "../vendor/three.module.min.js";
import { OCEAN_WAVES, BASE_OCEAN_Y } from "../core/world.js";

const WAVE_GLSL_STRUCTS = OCEAN_WAVES.map(
  (w, i) => `
  // Wave ${i}
  {
    vec2 d = vec2(${w.dirX.toFixed(4)}, ${w.dirZ.toFixed(4)});
    float amp = ${w.amp.toFixed(4)};
    float freq = ${w.freq.toFixed(4)};
    float speed = ${w.speed.toFixed(4)};
    float steep = ${(w.steepness * w.amp * 1.45).toFixed(4)};
    float phase = freq * dot(d, xz) + speed * uTime;
    float s = sin(phase);
    float c = cos(phase);
    disp.y += amp * s;
    disp.xz += d * (steep * c);

    float kAmp = freq * amp;
    float kSteep = freq * steep;
    dPdx += vec3(-d.x * d.x * kSteep * s, d.x * kAmp * c, -d.x * d.y * kSteep * s);
    dPdz += vec3(-d.x * d.y * kSteep * s, d.y * kAmp * c, -d.y * d.y * kSteep * s);
  }`,
).join("\n");

const VERTEX_SHADER = /* glsl */ `
uniform float uTime;
uniform float uSurgePhase;
uniform float uSurgeWaveX;
uniform float uSurgeCrest;
uniform float uSurgeZMin;
uniform float uSurgeZMax;

varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying float vWaveHeight;
varying float vSurgeFoam;

void evalSurge(vec2 xz, out float h, out float curlX, out float dhdx, out float dhdz, out float foam) {
  float zCenter = 0.5 * (uSurgeZMin + uSurgeZMax);
  float zHalf = 0.5 * (uSurgeZMax - uSurgeZMin);
  float zDist = abs(xz.y - zCenter);
  float zMask = 1.0 - smoothstep(zHalf - 4.0, zHalf + 10.0, zDist);

  float dx = xz.x - uSurgeWaveX;
  float width = dx >= 0.0 ? 3.2 : 8.5;
  float normX = dx / width;
  float xProfile = exp(-normX * normX);

  float activeAmp = uSurgeCrest * step(0.05, uSurgePhase);
  h = activeAmp * zMask * xProfile;

  // Forward breaking curl on steep eastern face
  curlX = activeAmp * zMask * xProfile * 0.42 * smoothstep(-0.8, 0.9, -normX);

  // Analytical partial derivatives for surge normal & breaking crest foam
  float dzSign = xz.y >= zCenter ? 1.0 : -1.0;
  float dzEdge = smoothstep(zHalf - 4.0, zHalf + 10.0, zDist);
  float dzDeriv = (dzEdge > 0.001 && dzEdge < 0.999)
    ? -dzSign * (6.0 / 14.0) * zMask * (1.0 - zMask)
    : 0.0;

  dhdx = activeAmp * zMask * xProfile * (-2.0 * dx / (width * width));
  dhdz = activeAmp * xProfile * dzDeriv * 0.35;

  float frontFace = smoothstep(-0.2, 0.85, normX) * xProfile;
  foam = clamp((h / 2.6) * (0.45 + 0.85 * frontFace), 0.0, 1.0) * smoothstep(0.5, 1.5, uSurgePhase);
}

void main() {
  vec4 baseWorld = modelMatrix * vec4(position, 1.0);
  vec2 xz = baseWorld.xz;

  vec3 disp = vec3(0.0);
  vec3 dPdx = vec3(1.0, 0.0, 0.0);
  vec3 dPdz = vec3(0.0, 0.0, 1.0);

  ${WAVE_GLSL_STRUCTS}

  float surgeH;
  float surgeCurlX;
  float surgeDhDx;
  float surgeDhDz;
  float surgeFoam;
  evalSurge(xz, surgeH, surgeCurlX, surgeDhDx, surgeDhDz, surgeFoam);

  disp.y += surgeH;
  disp.x += surgeCurlX;
  dPdx.y += surgeDhDx;
  dPdz.y += surgeDhDz;

  vec3 worldPos = baseWorld.xyz + disp;
  // Keep ocean surface safely beneath enclosed Courtyard and Grand Nave floor slabs
  float inCourtX = 1.0 - smoothstep(13.0, 15.2, abs(xz.x));
  float inCourtZ = smoothstep(-29.5, -27.5, xz.y) * (1.0 - smoothstep(15.5, 17.5, xz.y));
  float inNaveX = 1.0 - smoothstep(14.2, 16.5, abs(xz.x));
  float inNaveZ = 1.0 - smoothstep(-78.5, -76.5, xz.y);
  float indoorMask = clamp(max(inCourtX * inCourtZ, inNaveX * inNaveZ), 0.0, 1.0);
  worldPos.y = mix(worldPos.y, baseWorld.y - 0.85, indoorMask);

  vec3 worldNormal = normalize(cross(dPdz, dPdx));

  vWorldPos = worldPos;
  vWorldNormal = worldNormal;
  vWaveHeight = disp.y;
  vSurgeFoam = surgeFoam;

  gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
}
`;

const FRAGMENT_SHADER = /* glsl */ `
uniform float uTime;
uniform float uLightning;
uniform float uBaseOceanY;
uniform vec3 uCamPos;

varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying float vWaveHeight;
varying float vSurgeFoam;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbmFoam(vec2 p) {
  float v = 0.0;
  v += 0.55 * noise2(p);
  v += 0.30 * noise2(p * 2.13 + vec2(1.7, -2.3));
  v += 0.15 * noise2(p * 4.37 + vec2(-3.1, 4.2));
  return v;
}

float boxDistance(vec2 p, vec2 center, vec2 halfExt) {
  vec2 d = abs(p - center) - halfExt;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

void main() {
  vec3 V = normalize(uCamPos - vWorldPos);
  float camDist = length(uCamPos - vWorldPos);

  // High-frequency capillary ripple perturbation faded cleanly with distance
  float detailFade = 1.0 - smoothstep(25.0, 130.0, camDist);
  vec2 uv1 = vWorldPos.xz * 0.42 + vec2(uTime * 0.36, -uTime * 0.24);
  vec2 uv2 = vWorldPos.xz * 0.88 + vec2(-uTime * 0.52, uTime * 0.41);
  float r1 = sin(uv1.x * 3.1 + cos(uv1.y * 2.7)) * 0.5 + 0.5;
  float r2 = cos(uv2.x * 4.3 - sin(uv2.y * 3.9)) * 0.5 + 0.5;
  vec3 microPerturb = vec3((r1 - 0.5) * 0.14, 0.0, (r2 - 0.5) * 0.14) * detailFade;

  vec3 N = normalize(vWorldNormal + microPerturb);
  float NdotV = clamp(dot(N, V), 0.0, 1.0);

  // Signed distance to Courtyard seawall (z > -32, |x| < 15) & Viaduct piers (-78 < z < -32, |x| < 6.5) & Nave
  float dCourtyard = boxDistance(vWorldPos.xz, vec2(0.0, -8.0), vec2(14.5, 24.0));
  float dViaduct = boxDistance(vWorldPos.xz, vec2(0.0, -55.0), vec2(6.2, 23.0));
  float dNave = boxDistance(vWorldPos.xz, vec2(0.0, -102.0), vec2(14.8, 24.0));
  float shoreDist = min(min(dCourtyard, dViaduct), dNave);
  float shallowFactor = 1.0 - smoothstep(0.0, 11.0, max(shoreDist, 0.0));

  // Beer-Lambert depth absorption: deep abyssal troughs (#050c18) to translucent storm teal (#135b6d) crests
  vec3 abyssalCol = vec3(0.0196, 0.0471, 0.0941); // #050c18
  vec3 stormTeal = vec3(0.0745, 0.3569, 0.4275);  // #135b6d
  vec3 crestGlow = vec3(0.135, 0.505, 0.585);

  float opticalDepth = clamp(2.35 - vWaveHeight * 0.85 - shallowFactor * 0.95 - (1.0 - NdotV) * 0.35, 0.15, 3.8);
  vec3 sigma = vec3(1.55, 0.62, 0.48);
  vec3 transmittance = exp(-sigma * opticalDepth);
  vec3 bodyColor = mix(abyssalCol, stormTeal, clamp(transmittance.g * 1.15, 0.0, 1.0));

  // Subsurface scattering through backlit storm wave crests
  vec3 moonDir = normalize(vec3(-0.26, 0.44, -0.86));
  float sssView = pow(clamp(dot(V, -moonDir + N * 0.55), 0.0, 1.0), 3.0);
  float crestHeight = smoothstep(0.2, 1.85, vWaveHeight);
  bodyColor += crestGlow * sssView * (0.25 + 0.75 * crestHeight) * (0.55 + uLightning * 0.85);
  bodyColor = mix(bodyColor, stormTeal * 1.15, shallowFactor * 0.35);

  // Schlick Fresnel sky/moonlight/lightning reflection
  float F0 = 0.02;
  float fresnel = F0 + (1.0 - F0) * pow(1.0 - NdotV, 5.0);

  vec3 R = reflect(-V, N);
  float skyGrad = smoothstep(-0.05, 0.55, max(R.y, 0.0));
  vec3 skyRefl = mix(vec3(0.045, 0.088, 0.175), vec3(0.105, 0.195, 0.34), skyGrad);
  skyRefl += vec3(0.32, 0.48, 0.78) * uLightning * (0.45 + 0.55 * skyGrad);

  // Moonlight specular glint + subtle warm cathedral window reflection
  vec3 H = normalize(moonDir + V);
  float moonSpec = pow(max(dot(N, H), 0.0), 180.0);
  float moonSheen = pow(max(dot(N, H), 0.0), 22.0);
  vec3 moonCol = vec3(0.76, 0.86, 1.0) * (1.0 + uLightning * 0.8);

  vec3 color = mix(bodyColor, skyRefl, clamp(fresnel * 0.92, 0.04, 0.92));
  color += moonCol * (moonSpec * 2.1 + moonSheen * 0.22);

  // Storm-whitecap foam on steep crests + surge breaking foam
  float slopeSteep = 1.0 - clamp(vWorldNormal.y, 0.0, 1.0);
  float foamNoise = fbmFoam(vWorldPos.xz * 0.38 + vec2(uTime * 0.18, -uTime * 0.12));
  float crestMask = smoothstep(0.55, 1.45, vWaveHeight) * smoothstep(0.04, 0.22, slopeSteep);
  float whitecap = smoothstep(0.42, 0.72, crestMask + foamNoise * 0.45 - 0.18);
  whitecap = max(whitecap, smoothstep(0.32, 0.78, vSurgeFoam * (0.65 + 0.6 * foamNoise)));

  // Pulsing shoreline/pier contact foam near Courtyard seawall & Viaduct piers
  float nearCourtyard = step(-32.0, vWorldPos.z) * step(abs(vWorldPos.x), 15.0 + 6.0);
  float nearViaduct = step(-78.0, vWorldPos.z) * step(vWorldPos.z, -32.0) * step(abs(vWorldPos.x), 6.5 + 6.0);
  float zoneFoamBoost = max(nearCourtyard, nearViaduct);
  float contactBand = (1.0 - smoothstep(0.0, 3.4, max(shoreDist, 0.0))) * step(-1.8, shoreDist);
  float pulseRing = 0.5 + 0.5 * sin(shoreDist * 4.2 - uTime * 3.4 + foamNoise * 2.4);
  float contactFoam = contactBand * (0.42 + 0.58 * pulseRing) * smoothstep(0.28, 0.65, foamNoise + 0.22) * (0.65 + 0.35 * zoneFoamBoost);

  float totalFoam = clamp(whitecap * 0.9 + contactFoam * 0.95, 0.0, 1.0);
  vec3 foamColor = mix(vec3(0.48, 0.66, 0.78), vec3(0.86, 0.94, 1.0), 0.65 + 0.35 * uLightning);
  color = mix(color, foamColor, totalFoam);

  // Distance fog blending smoothly into storm sky horizon
  float fogFactor = smoothstep(70.0, 165.0, camDist);
  vec3 horizonFog = mix(vec3(0.027, 0.052, 0.105), vec3(0.18, 0.28, 0.46), uLightning * 0.65);
  color = mix(color, horizonFog, fogFactor);

  gl_FragColor = vec4(color, 1.0);
}
`;

export function createOceanMesh({ gridSegs = 160 } = {}) {
  const geo = new THREE.PlaneGeometry(340, 340, gridSegs, gridSegs);
  geo.rotateX(-Math.PI / 2);

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uLightning: { value: 0 },
      uBaseOceanY: { value: BASE_OCEAN_Y },
      uCamPos: { value: new THREE.Vector3(0, 8, 20) },
      uSurgePhase: { value: 0 },
      uSurgeWaveX: { value: -24 },
      uSurgeCrest: { value: 0 },
      uSurgeZMin: { value: -72 },
      uSurgeZMax: { value: -36 },
    },
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    side: THREE.FrontSide,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "storm_ocean";
  mesh.position.set(0, BASE_OCEAN_Y, -55);
  mesh.frustumCulled = false;
  return mesh;
}

export function updateOcean(mesh, time, lightningIntensity = 0, surgeState = null, camPos = null) {
  if (!mesh?.material?.uniforms) return;
  const u = mesh.material.uniforms;
  u.uTime.value = time;
  u.uLightning.value = lightningIntensity;

  if (camPos) {
    u.uCamPos.value.set(camPos.x, camPos.y, camPos.z);
  }

  if (surgeState) {
    let phaseVal = 0;
    if (typeof surgeState.phase === "number") {
      phaseVal = surgeState.phase;
    } else if (surgeState.phase === "telegraph") {
      phaseVal = 1;
    } else if (surgeState.phase === "washing") {
      phaseVal = 2;
    } else if ((surgeState.crestHeight ?? 0) > 0.1) {
      phaseVal = 0.5;
    }
    u.uSurgePhase.value = phaseVal;
    u.uSurgeWaveX.value = surgeState.waveX ?? -24;
    u.uSurgeCrest.value = surgeState.crestHeight ?? 0;
    u.uSurgeZMin.value = surgeState.zMin ?? -72;
    u.uSurgeZMax.value = surgeState.zMax ?? -36;
  }
}
