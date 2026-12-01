import * as THREE from 'three';

// Seasons and times of day: one place that owns every colour that changes with them.
export const SEASONS = {
  autumn: {
    label: 'Autumn', ground: '#84944f', grass: '#7c9a42', park: '#779640', pitch: '#5f9a41', garden: '#739446', wood: '#6f7f3e',
    flowerbed: '#a5673f', leaves: ['#c9772a', '#a8442a', '#d9a53a', '#8f3a28', '#b98f3a', '#7f8a3f', '#a85a2a', '#93402c', '#c98a36'], conifer: '#3c6444',
    snow: 0, particles: 'leaf',
  },
  winter: {
    label: 'Winter', ground: '#dfe4ea', grass: '#eceff4', park: '#eaeef3', pitch: '#e2e8ec', garden: '#e8ecf0', wood: '#dde3e8',
    flowerbed: '#e6eaee', leaves: ['#e2e7ec', '#d3dae1', '#c8ced6', '#eceff3'], conifer: '#4a6f5a',
    snow: 1, particles: 'snow',
  },
  spring: {
    label: 'Spring', ground: '#7aa350', grass: '#7fae52', park: '#79a94f', pitch: '#64a34a', garden: '#82b058', wood: '#6e9b4b',
    flowerbed: '#d86a9a', leaves: ['#9fcf6a', '#86c05a', '#f3b9cc', '#f7e9ee', '#b1d67a', '#f0a3bd', '#93c862'], conifer: '#3f7446',
    snow: 0, particles: 'petal',
  },
  summer: {
    label: 'Summer', ground: '#6f9c4c', grass: '#6fa548', park: '#69a045', pitch: '#5d9b45', garden: '#73a84e', wood: '#4f7f3a',
    flowerbed: '#d0558a', leaves: ['#4f8f3c', '#5f9c42', '#467f38', '#6aa64a', '#3f7434', '#58953f'], conifer: '#2f6239',
    snow: 0, particles: null,
  },
};

export const TIMES = {
  day: {
    label: 'Midday', sun: [0.42, 0.8, 0.43], sunColor: '#fff0d8', sunI: 2.5, hemiSky: '#cfe0ff', hemiGround: '#a39a84', hemiI: 1.9,
    skyTop: '#2f74d2', skyHorizon: '#c4def5', fog: '#c9dff1', fogNear: 420, fogFar: 2900, night: 0, exposure: 1.0, glow: 0.35, cloud: 0.53, cloudLit: '#ffffff', cloudDark: '#a9b8cf',
  },
  golden: {
    label: 'Golden hour', sun: [-0.8, 0.26, 0.34], sunColor: '#ffb066', sunI: 3.0, hemiSky: '#f3cfae', hemiGround: '#7d6b66', hemiI: 1.5,
    skyTop: '#44669f', skyHorizon: '#ffc592', fog: '#f1c7a2', fogNear: 320, fogFar: 2500, night: 0.12, exposure: 1.02, glow: 1.0, cloud: 0.5, cloudLit: '#ffd0a0', cloudDark: '#8a6f8f',
  },
  night: {
    label: 'Night', sun: [0.35, 0.72, -0.45], sunColor: '#a9c0ff', sunI: 1.1, hemiSky: '#3f568c', hemiGround: '#20232f', hemiI: 1.5,
    skyTop: '#050814', skyHorizon: '#1b294a', fog: '#131b30', fogNear: 250, fogFar: 2200, night: 1, exposure: 1.05, glow: 0.25, cloud: 0.56, cloudLit: '#3a4a72', cloudDark: '#141b30',
  },
  // Not offered in the menu: the Night Proctor's Cambridge. Low full moon, close fog.
  watch: {
    label: 'Night watch', sun: [-0.5, 0.42, 0.38], sunColor: '#b9c8ff', sunI: 1.5, hemiSky: '#4b5d9a', hemiGround: '#1e2133', hemiI: 1.55,
    skyTop: '#02040d', skyHorizon: '#182247', fog: '#0e1530', fogNear: 110, fogFar: 1500, night: 1, exposure: 1.12, glow: 1.1, disk: 0.9962, cloud: 0.46, cloudLit: '#55648f', cloudDark: '#0e1428',
  },
};

const SKY_VERT = `varying vec3 vDir; void main() { vDir = position; vec4 p = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w; }`;
const SKY_FRAG = `
  varying vec3 vDir; uniform vec3 uTop, uHorizon, uSunDir, uSunColor; uniform float uNight, uGlow, uTime, uDisk;
  uniform float uCloud; uniform vec3 uCloudLit, uCloudDark, uFog;
  float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
  float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(13.7, 7.1); a *= 0.5; } return s; }
  void main() {
    vec3 d = normalize(vDir);
    float h = clamp(d.y, -0.2, 1.0);
    vec3 col = mix(uHorizon, uTop, pow(smoothstep(-0.02, 1.0, h), 0.55));
    col = mix(col, uHorizon * 0.9, smoothstep(0.0, -0.2, d.y));
    float s = max(dot(d, normalize(uSunDir)), 0.0);
    col += uSunColor * (pow(s, 6.0) * 0.18 * uGlow + pow(s, 60.0) * 0.35 * uGlow);
    col += uSunColor * smoothstep(uDisk, uDisk + 0.0004, s) * mix(4.0, 1.6, uNight);
    // cumulus layer: a flat sheet of noise seen in perspective, lit from the sun side
    float cover = 0.0; vec3 cloud = vec3(0.0);
    if (d.y > 0.015) {
      vec2 uv = d.xz / (d.y + 0.16) * 1.15 + vec2(uTime * 0.006, uTime * 0.002);
      float n = fbm(uv), n2 = fbm(uv + normalize(uSunDir).xz * 0.22);
      cover = smoothstep(uCloud, uCloud + 0.2, n) * smoothstep(0.015, 0.2, d.y);
      float lit = clamp(0.55 + (n - n2) * 3.2 + 0.25 * (1.0 - smoothstep(uCloud, uCloud + 0.35, n)), 0.0, 1.0);
      cloud = mix(uCloudDark, uCloudLit, lit) + uSunColor * pow(s, 10.0) * 0.12 * uGlow;
    }
    if (uNight > 0.5 && d.y > 0.0) {
      vec3 g = floor(d * 190.0);
      float st = hash(g);
      float tw = 0.75 + 0.25 * sin(uTime * 2.0 + st * 80.0);
      col += vec3(0.85, 0.9, 1.0) * step(0.9972, st) * tw * smoothstep(0.02, 0.3, d.y) * (1.0 - cover);
    }
    col = mix(col, cloud, cover * 0.94);
    col = mix(uFog, col, smoothstep(-0.01, 0.1, d.y));
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export function createEnv(scene, renderer) {
  const env = {
    uniforms: { uNight: { value: 0 }, uSnow: { value: 0 }, uTime: { value: 0 }, uDissolve: { value: 1 } },
    season: 'autumn', time: 'day', S: SEASONS.autumn, T: TIMES.day,
    seasonal: {},   // name -> material whose colour tracks the season
    listeners: [],
    shadows: true,
  };

  const hemi = new THREE.HemisphereLight(0xffffff, 0x888888, 1);
  const sun = new THREE.DirectionalLight(0xffffff, 1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -130; sc.right = 130; sc.top = 130; sc.bottom = -130; sc.near = 1; sc.far = 700;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.35;
  scene.add(hemi, sun, sun.target);
  scene.fog = new THREE.Fog(0xffffff, 300, 2500);
  env.sun = sun; env.hemi = hemi;

  const skyU = {
    uTop: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunColor: { value: new THREE.Color() }, uNight: env.uniforms.uNight, uGlow: { value: 0.4 }, uTime: env.uniforms.uTime, uDisk: { value: 0.9993 }, uCloud: { value: 0.5 }, uFog: { value: new THREE.Color() }, uCloudLit: { value: new THREE.Color('#ffffff') }, uCloudDark: { value: new THREE.Color('#9fb0c8') },
  };
  const sky = new THREE.Mesh(new THREE.SphereGeometry(100, 24, 12), new THREE.ShaderMaterial({ uniforms: skyU, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, fog: false }));
  sky.frustumCulled = false; sky.renderOrder = -10;
  scene.add(sky);
  env.sky = sky;
  env.sunDir = new THREE.Vector3();

  // ---- live mode: the real hour in Cambridge sets the sun, and the weather shapes the sky
  const DAYLIGHT = { autumn: [6.6, 17.2, 36], winter: [7.1, 16.4, 25], spring: [5.9, 19.2, 55], summer: [5.2, 20.3, 68] }; // sunrise, sunset, noon elevation
  const mixT = (A, B, k) => {
    const out = {};
    for (const key of Object.keys(A)) {
      const a = A[key], b = B[key] ?? a;
      if (typeof a === 'number') out[key] = a + (b - a) * k;
      else if (typeof a === 'string' && a[0] === '#') out[key] = '#' + new THREE.Color(a).lerp(new THREE.Color(b), k).getHexString();
      else out[key] = k < 0.5 ? a : b;
    }
    return out;
  };
  env.clock = () => {
    try {
      const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: 'numeric', hour12: false }).formatToParts(new Date());
      const h = +parts.find((x) => x.type === 'hour').value % 24, m = +parts.find((x) => x.type === 'minute').value;
      return { h: h + m / 60, label: `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}` };
    } catch { const d = new Date(); return { h: d.getHours() + d.getMinutes() / 60, label: '' }; }
  };
  env.weather = { kind: 'partly', label: 'Partly cloudy', temp: null };
  const liveT = () => {
    const [rise, set, maxEl] = DAYLIGHT[env.season], h = env.hour ?? env.clock().h;
    const t = (h - rise) / (set - rise);
    let el, az = 180;
    if (t > 0 && t < 1) { el = Math.sin(Math.PI * t) * maxEl; az = 90 + 180 * t; }
    else el = -Math.min(h < rise ? rise - h : h - set, h < rise ? h + 24 - set : rise + 24 - h) * 15;
    let T = el <= -6 ? { ...TIMES.night } : el <= 2 ? mixT(TIMES.night, TIMES.golden, (el + 6) / 8) : el <= 14 ? mixT(TIMES.golden, TIMES.day, (el - 2) / 12) : { ...TIMES.day };
    if (el > -2) {
      const e = Math.max(4, el) * Math.PI / 180, a = az * Math.PI / 180;
      T.sun = [Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)];
    } else T.sun = TIMES.night.sun;
    // weather
    const w = env.weather.kind, dark = T.night > 0.5;
    if (w === 'clear') T.cloud = 0.66;
    else if (w === 'overcast' || w === 'rain' || w === 'snow' || w === 'fog') {
      T.cloud = 0.3; T.sunI *= 0.5; T.glow *= 0.4;
      T.skyTop = mixT({ c: T.skyTop }, { c: dark ? '#0b0e16' : '#8793a3' }, 0.7).c; T.skyHorizon = mixT({ c: T.skyHorizon }, { c: dark ? '#1a1f2c' : '#c3c9d0' }, 0.7).c;
      T.fog = mixT({ c: T.fog }, { c: dark ? '#141925' : '#c0c6cd' }, 0.7).c; T.cloudLit = dark ? '#2f3646' : '#d9dde2'; T.cloudDark = dark ? '#12161f' : '#8f98a4';
      T.fogFar *= w === 'fog' ? 0.22 : w === 'overcast' ? 0.8 : 0.55; T.fogNear *= w === 'fog' ? 0.12 : 0.6;
    }
    return T;
  };
  env.rainOn = () => env.rain || (env.time === 'live' && env.weather.kind === 'rain');
  env.snowOn = () => env.time === 'live' && env.weather.kind === 'snow';

  env.apply = (season, time) => {
    if (season) { env.season = season; env.S = SEASONS[season]; }
    if (time) env.time = time;
    env.T = env.time === 'live' ? liveT() : TIMES[env.time];
    const S = env.S, T = env.T;
    env.uniforms.uNight.value = T.night;
    env.uniforms.uSnow.value = S.snow;
    env.sunDir.set(T.sun[0], T.sun[1], T.sun[2]).normalize();
    sun.color.set(T.sunColor); sun.intensity = T.sunI * (S.snow ? 0.92 : 1);
    hemi.color.set(T.hemiSky); hemi.groundColor.set(T.hemiGround); hemi.intensity = T.hemiI * (S.snow && T.night < 0.5 ? 1.12 : 1);
    if (S.snow) hemi.groundColor.lerp(new THREE.Color('#aab4c4'), T.night > 0.5 ? 0.25 : 0.6);
    skyU.uTop.value.set(T.skyTop); skyU.uHorizon.value.set(T.skyHorizon);
    if (S.snow && T.night < 0.5) { skyU.uTop.value.lerp(new THREE.Color('#8fa6c2'), 0.45); skyU.uHorizon.value.lerp(new THREE.Color('#e8eef4'), 0.5); }
    skyU.uSunDir.value.copy(env.sunDir); skyU.uSunColor.value.set(T.sunColor); skyU.uGlow.value = T.glow; skyU.uDisk.value = T.disk || 0.9993;
    skyU.uCloud.value = (T.cloud ?? 0.52) - (S.snow ? 0.1 : 0); skyU.uCloudLit.value.set(T.cloudLit || '#ffffff'); skyU.uCloudDark.value.set(T.cloudDark || '#a3b3ca');
    scene.fog.color.set(T.fog);
    if (S.snow && T.night < 0.5) scene.fog.color.lerp(new THREE.Color('#e3e9f0'), 0.5);
    skyU.uFog.value.copy(scene.fog.color);
    scene.fog.near = T.fogNear; scene.fog.far = T.fogFar * (env.fogScale || 1);
    renderer.toneMappingExposure = T.exposure;
    for (const [name, mat] of Object.entries(env.seasonal)) if (S[name]) mat.color.set(S[name]);
    for (const fn of env.listeners) fn(env);
  };

  // Keep the shadow frustum centred on the player, snapped to texels so shadows do not swim.
  const tmp = new THREE.Vector3();
  env.follow = (target, camera) => {
    sky.position.copy(camera.position);
    const texel = 260 / sun.shadow.mapSize.x * 4;
    tmp.set(Math.round(target.x / texel) * texel, 0, Math.round(target.z / texel) * texel);
    sun.target.position.copy(tmp);
    sun.position.copy(tmp).addScaledVector(env.sunDir, 320);
    sun.target.updateMatrixWorld();
  };
  env.setShadows = (on, size = 2048) => {
    env.shadows = on; sun.castShadow = on; renderer.shadowMap.enabled = on;
    if (sun.shadow.mapSize.x !== size) { sun.shadow.mapSize.set(size, size); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
    renderer.shadowMap.needsUpdate = true;
  };
  return env;
}
