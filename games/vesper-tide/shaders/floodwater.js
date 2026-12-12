import * as THREE from "../vendor/three.module.min.js";

const MAX_RIPPLES = 16;
const MAX_LIGHTS = 8;

const VERTEX_SHADER = /* glsl */ `
uniform float uTime;
uniform vec4 uRipples[${MAX_RIPPLES}];

varying vec3 vWorldPos;
varying vec2 vUv;

void main() {
  vUv = uv;
  vec4 worldPos = modelMatrix * vec4(position, 1.0);

  // Subtle vertex heave from active combat/footstep ripples
  float heave = 0.0;
  for (int i = 0; i < ${MAX_RIPPLES}; i++) {
    vec4 rp = uRipples[i];
    if (rp.w > 0.001) {
      float age = uTime - rp.z;
      if (age >= 0.0 && age < 3.2) {
        float dist = length(worldPos.xz - rp.xy);
        float front = age * 5.2;
        float dr = dist - front;
        float env = exp(-dr * dr * 1.6) * exp(-age * 1.4) * exp(-dist * 0.14);
        heave += sin(dr * 8.5) * env * rp.w * 0.024;
      }
    }
  }

  worldPos.y += heave;
  vWorldPos = worldPos.xyz;
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const FRAGMENT_SHADER = /* glsl */ `
uniform float uTime;
uniform vec3 uCamPos;
uniform float uLightning;
uniform vec4 uRipples[${MAX_RIPPLES}];
uniform vec3 uLightsPos[${MAX_LIGHTS}];
uniform vec3 uLightsCol[${MAX_LIGHTS}];

varying vec3 vWorldPos;
varying vec2 vUv;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

// Procedural dual-layer animated underwater stone caustics
float causticLayer(vec2 p, float t) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  float minD1 = 8.0;
  float minD2 = 8.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 nb = vec2(float(x), float(y));
      vec2 rnd = hash22(i + nb);
      vec2 pt = nb + 0.5 + 0.42 * sin(t + 6.2831 * rnd) - f;
      float d = dot(pt, pt);
      if (d < minD1) {
        minD2 = minD1;
        minD1 = d;
      } else if (d < minD2) {
        minD2 = d;
      }
    }
  }
  float edge = sqrt(minD2) - sqrt(minD1);
  return pow(1.0 - smoothstep(0.0, 0.24, edge), 2.4);
}

// Subtle raindrop micro-rings scattered across flooded stone
void evalRainRings(vec2 xz, float t, out vec2 grad, out float glint) {
  grad = vec2(0.0);
  glint = 0.0;
  vec2 grid = xz * 1.55;
  vec2 cell = floor(grid);
  vec2 local = fract(grid);

  for (int oy = -1; oy <= 1; oy++) {
    for (int ox = -1; ox <= 1; ox++) {
      vec2 c = cell + vec2(float(ox), float(oy));
      vec2 rnd = hash22(c);
      float phase = fract(t * 1.15 + rnd.x * 5.73 + rnd.y * 2.11);
      vec2 center = vec2(float(ox), float(oy)) + 0.18 + 0.64 * rnd;
      vec2 delta = local - center;
      float dist = length(delta);
      float radius = phase * 0.58;
      float dr = dist - radius;
      float env = exp(-dr * dr * 110.0) * (1.0 - phase) * smoothstep(0.0, 0.06, phase);
      float wave = sin(dr * 36.0) * env;
      vec2 dir = delta / max(dist, 0.002);
      grad += dir * wave * 0.22;
      glint += env * 0.35;
    }
  }
}

void main() {
  vec2 xz = vWorldPos.xz;
  vec3 V = normalize(uCamPos - vWorldPos);

  // Ambient cathedral breeze wavelets
  vec2 grad = vec2(
    cos(xz.x * 1.9 + uTime * 1.8) * sin(xz.y * 1.4 - uTime * 1.2) * 0.032 +
      cos(xz.x * 4.3 - xz.y * 3.1 + uTime * 2.9) * 0.014,
    sin(xz.y * 2.1 - uTime * 1.6) * cos(xz.x * 1.5 + uTime * 1.3) * 0.032 +
      sin(xz.y * 4.1 + xz.x * 2.7 - uTime * 2.6) * 0.014
  );

  // 16-slot damped radial ripples propagating outward at 5.2 m/s
  float rippleFoam = 0.0;
  for (int i = 0; i < ${MAX_RIPPLES}; i++) {
    vec4 rp = uRipples[i];
    if (rp.w > 0.001) {
      float age = uTime - rp.z;
      if (age >= 0.0 && age < 3.4) {
        vec2 delta = xz - rp.xy;
        float dist = length(delta);
        float front = age * 5.2;
        float dr = dist - front;
        float fadeIn = smoothstep(0.0, 0.04, age);
        float env = exp(-dr * dr * 2.4) * exp(-age * 1.45) * exp(-dist * 0.14) * rp.w * fadeIn;
        float osc = cos(dr * 10.5);
        vec2 dir = delta / max(dist, 0.002);
        grad += dir * (osc * env * 0.42);
        rippleFoam += max(0.0, sin(dr * 10.5)) * env * 0.55;
      }
    }
  }

  // Raindrop micro-rings
  vec2 rainGrad;
  float rainGlint;
  evalRainRings(xz, uTime, rainGrad, rainGlint);
  grad += rainGrad;

  vec3 N = normalize(vec3(-grad.x, 1.0, -grad.y));
  float NdotV = clamp(dot(N, V), 0.0, 1.0);

  // Schlick Fresnel reflection weighting
  float fresnel = 0.04 + 0.96 * pow(1.0 - NdotV, 4.4);

  // Dual-layer animated underwater stone caustics (fine organic ripple network)
  float c1 = causticLayer(xz * 0.92 + vec2(uTime * 0.14, -uTime * 0.09), uTime * 1.45);
  float c2 = causticLayer(xz * 1.45 + vec2(-uTime * 0.11, uTime * 0.16), uTime * 1.15 + 2.3);
  float caustics = (c1 * 0.58 + c2 * 0.42);

  vec3 baseWater = vec3(0.018, 0.048, 0.086);
  vec3 causticTint = vec3(0.16, 0.50, 0.74) * caustics * (0.20 + uLightning * 0.45);

  // Sky / cathedral vault reflection tint
  vec3 R = reflect(-V, N);
  float skyPitch = smoothstep(0.0, 0.65, max(R.y, 0.0));
  vec3 skyRefl = mix(vec3(0.04, 0.08, 0.16), vec3(0.12, 0.22, 0.38), skyPitch);
  skyRefl += vec3(0.36, 0.54, 0.85) * uLightning * 0.65;

  // Real-time planar-style specular & mirror reflection streaks from dynamic 8-light array
  vec3 lightRefl = vec3(0.0);
  vec3 causticLight = vec3(0.0);
  for (int i = 0; i < ${MAX_LIGHTS}; i++) {
    vec3 lCol = uLightsCol[i];
    if (dot(lCol, lCol) > 0.0001) {
      vec3 toL = uLightsPos[i] - vWorldPos;
      float dist = length(toL);
      vec3 L = toL / max(dist, 0.001);
      float atten = 1.0 / (1.0 + 0.028 * dist * dist);

      // Sharp glistening water specular
      vec3 H = normalize(L + V);
      float spec = pow(max(dot(N, H), 0.0), 130.0);
      float broad = pow(max(dot(N, H), 0.0), 16.0);

      // Stretched mirror column reflection streak aligned horizontally across ripples
      vec2 reflXZ = normalize(R.xz + vec2(1e-5));
      vec2 lightXZ = normalize(L.xz + vec2(1e-5));
      float horizAlign = pow(max(dot(reflXZ, lightXZ), 0.0), 28.0);
      float vertAlign = exp(-abs(R.y - max(L.y, 0.05)) * 4.8);
      float mirrorStreak = horizAlign * vertAlign * (0.45 + 0.55 * fresnel);

      lightRefl += lCol * (spec * 1.9 + broad * 0.18 + mirrorStreak * 1.35) * atten;
      causticLight += lCol * caustics * atten * 0.65;
    }
  }

  // Subtle moonlight specular across rippled cathedral floor
  vec3 moonDir = normalize(vec3(-0.26, 0.44, -0.86));
  vec3 moonH = normalize(moonDir + V);
  float moonSpec = pow(max(dot(N, moonH), 0.0), 110.0) * (0.45 + uLightning * 0.8);
  lightRefl += vec3(0.65, 0.80, 1.0) * (moonSpec + rainGlint * 0.14 * (0.35 + uLightning));

  vec3 color = mix(baseWater + causticTint + causticLight, skyRefl, fresnel * 0.72);
  color += lightRefl;
  color += vec3(0.55, 0.84, 1.0) * clamp(rippleFoam, 0.0, 0.7) * 0.48;

  // Translucent depth-feeling alpha: see stone floor & caustics beneath, mirror at grazing angles
  float lightBoost = clamp(length(lightRefl) * 0.25, 0.0, 0.28);
  float alpha = clamp(0.42 + fresnel * 0.42 + lightBoost + rippleFoam * 0.16, 0.38, 0.88);

  gl_FragColor = vec4(color, alpha);
}
`;

const _tmpColor = new THREE.Color();

export function createFloodWaterMesh({ width, depth, x = 0, z = 0, y = 0.18, segs = 48 } = {}) {
  const geo = new THREE.PlaneGeometry(width, depth, segs, segs);
  geo.rotateX(-Math.PI / 2);

  const ripples = [];
  for (let i = 0; i < MAX_RIPPLES; i++) {
    ripples.push(new THREE.Vector4(0, 0, -100, 0));
  }
  const lightsPos = [];
  const lightsCol = [];
  for (let i = 0; i < MAX_LIGHTS; i++) {
    lightsPos.push(new THREE.Vector3(0, 2, 0));
    lightsCol.push(new THREE.Vector3(0, 0, 0));
  }

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCamPos: { value: new THREE.Vector3(0, 8, 20) },
      uLightning: { value: 0 },
      uRipples: { value: ripples },
      uLightsPos: { value: lightsPos },
      uLightsCol: { value: lightsCol },
    },
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "cathedral_floodwater";
  mesh.position.set(x, y, z);
  mesh.renderOrder = 2;
  mesh.userData.rippleHead = 0;
  return mesh;
}

export function addRipple(waterMesh, x, z, strength = 1.0) {
  if (!waterMesh?.material?.uniforms?.uRipples) return;
  const u = waterMesh.material.uniforms;
  const idx = (waterMesh.userData.rippleHead ?? 0) % MAX_RIPPLES;
  u.uRipples.value[idx].set(x, z, u.uTime.value, strength);
  waterMesh.userData.rippleHead = (idx + 1) % MAX_RIPPLES;
}

export function updateFloodWater(
  waterMesh,
  time,
  camPos = null,
  lightningIntensity = 0,
  lightsArray = null,
) {
  if (!waterMesh?.material?.uniforms) return;
  const u = waterMesh.material.uniforms;
  u.uTime.value = time;
  u.uLightning.value = lightningIntensity;

  if (camPos) {
    u.uCamPos.value.set(camPos.x, camPos.y, camPos.z);
  }

  const posArr = u.uLightsPos.value;
  const colArr = u.uLightsCol.value;
  const count = Array.isArray(lightsArray) ? Math.min(MAX_LIGHTS, lightsArray.length) : 0;

  for (let i = 0; i < MAX_LIGHTS; i++) {
    if (i < count) {
      const l = lightsArray[i];
      const p = l.pos || l.position || l;
      posArr[i].set(p.x ?? 0, p.y ?? 2, p.z ?? 0);

      const intensity = l.intensity ?? 1.0;
      const c = l.color ?? l.col;
      if (c && typeof c === "object" && "r" in c) {
        colArr[i].set(c.r * intensity, c.g * intensity, c.b * intensity);
      } else if (Array.isArray(c)) {
        colArr[i].set((c[0] ?? 0) * intensity, (c[1] ?? 0) * intensity, (c[2] ?? 0) * intensity);
      } else if (c !== undefined) {
        _tmpColor.set(c);
        colArr[i].set(_tmpColor.r * intensity, _tmpColor.g * intensity, _tmpColor.b * intensity);
      } else if ("r" in l) {
        colArr[i].set(l.r * intensity, l.g * intensity, l.b * intensity);
      } else {
        colArr[i].set(0, 0, 0);
      }
    } else {
      colArr[i].set(0, 0, 0);
    }
  }
}
