import * as THREE from 'three';
import { GeoBuilder } from './meshutil.js';
import { hash01 } from '../shared/geom.js';

const CHUNK = 300;
const TRUNK = new THREE.Color('#5d4635');

// A limb from (x0,y0,z0) to (x1,y1,z1) as a tapered prism.
function limb(gb, a, b, r0, r1, n = 5) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  let ux = -dz, uz = dx; const ul = Math.hypot(ux, uz) || 1; ux /= ul; uz /= ul; // horizontal perpendicular
  const l = Math.hypot(dx, dy, dz) || 1;
  const vx = (dy * uz) / l, vy = (dz * ux - dx * uz) / l, vz = (-dy * ux) / l; // second perpendicular
  for (let i = 0; i < n; i++) {
    const t0 = (i / n) * 6.283, t1 = ((i + 1) / n) * 6.283;
    const P = (t, r, o) => [o[0] + (Math.cos(t) * ux + Math.sin(t) * vx) * r, o[1] + Math.sin(t) * vy * r, o[2] + (Math.cos(t) * uz + Math.sin(t) * vz) * r];
    const A = P(t0, r0, a), B = P(t1, r0, a), C = P(t1, r1, b), D = P(t0, r1, b);
    gb.tri(A[0], A[1], A[2], B[0], B[1], B[2], C[0], C[1], C[2]); gb.tri(A[0], A[1], A[2], C[0], C[1], C[2], D[0], D[1], D[2]);
  }
}

// Broad shade tree (oak, maple): a stout trunk whose limbs disappear into one wide, soft crown.
// About 13 m tall. `lobes` is the detail of the side masses.
function broadGeo(detail, lobes) {
  const gb = new GeoBuilder();
  gb.color(TRUNK);
  limb(gb, [0, 0, 0], [0.1, 5.4, 0], 0.42, 0.3, 6);
  limb(gb, [0.1, 5.0, 0], [1.6, 8.2, 0.5], 0.24, 0.12); limb(gb, [0.1, 5.0, 0], [-1.4, 8.4, -0.9], 0.24, 0.12); limb(gb, [0.1, 5.0, 0], [-0.2, 8.8, 1.2], 0.22, 0.1);
  gb.rgb(1, 1, 1); gb.blob(0, 9.7, 0, 4.5, 3.5, 4.5, detail, true);
  gb.rgb(0.9, 0.9, 0.9); gb.blob(2.5, 8.8, 0.8, 3.1, 2.5, 3.1, lobes, true); gb.blob(-2.4, 9.0, -1.2, 3.0, 2.4, 3.0, lobes, true);
  gb.rgb(1.05, 1.05, 1.05); gb.blob(0.4, 11.7, -0.5, 2.9, 2.2, 2.9, lobes, true);
  return jitter(gb.geometry(), 0.2);
}
// Vase-shaped tree (the Yard's elms and honey locusts): tall bare trunk, limbs arching up into a
// crown held high so you can see under it. About 17 m.
function vaseGeo(detail, lobes) {
  const gb = new GeoBuilder();
  gb.color(TRUNK);
  limb(gb, [0, 0, 0], [0, 6.6, 0], 0.4, 0.28, 6);
  limb(gb, [0, 6.2, 0], [2.2, 10.8, 0.7], 0.22, 0.1); limb(gb, [0, 6.2, 0], [-2.0, 11.0, -1.0], 0.22, 0.1); limb(gb, [0, 6.2, 0], [-0.5, 11.3, 1.9], 0.2, 0.09); limb(gb, [0, 6.2, 0], [0.6, 11.5, -1.9], 0.2, 0.09);
  gb.rgb(1, 1, 1); gb.blob(0, 13.3, 0, 4.7, 3.6, 4.7, detail, true);
  gb.rgb(0.9, 0.9, 0.9); gb.blob(2.8, 12.2, 0.9, 3.1, 2.4, 3.1, lobes, true); gb.blob(-2.6, 12.4, -1.3, 3.0, 2.4, 3.0, lobes, true);
  gb.rgb(1.05, 1.05, 1.05); gb.blob(0, 15.3, 0.3, 3.0, 2.1, 3.0, lobes, true);
  return jitter(gb.geometry(), 0.2);
}
function coniferGeo() {
  const gb = new GeoBuilder();
  gb.color(TRUNK);
  gb.prism(0, 0, 0, 0.32, 2.6, 0.26, 5, 0, false);
  gb.rgb(1, 1, 1);
  gb.prism(0, 1.9, 0, 3.4, 6.4, 0.0, 7, 0.2, false);
  gb.rgb(0.92, 0.92, 0.92);
  gb.prism(0, 4.7, 0, 2.7, 9.2, 0.0, 7, 0.6, false);
  gb.rgb(1, 1, 1);
  gb.prism(0, 7.5, 0, 1.8, 11.6, 0.0, 6, 0.1, false);
  gb.prism(0, 10.0, 0, 1.0, 13.4, 0.0, 6, 0.4, false);
  return gb.geometry();
}
// Nudge canopy vertices so the blobs do not read as perfect spheres (same nudge for shared vertices).
function jitter(g, amt) {
  const p = g.attributes.position.array, c = g.attributes.color.array;
  for (let i = 0; i < p.length; i += 3) {
    if (c[i + 1] < 0.6) continue;
    const k = Math.round(p[i] * 31) * 7 + Math.round(p[i + 1] * 31) * 13 + Math.round(p[i + 2] * 31) * 17;
    p[i] += (hash01(k) - 0.5) * amt * 2; p[i + 1] += (hash01(k + 1) - 0.5) * amt * 1.4; p[i + 2] += (hash01(k + 2) - 0.5) * amt * 2;
  }
  return g;
}

export function buildTrees(world, env, collider, quality) {
  const group = new THREE.Group();
  group.name = 'trees';
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = env.uniforms.uTime;
    sh.uniforms.uDissolve = env.uniforms.uDissolve;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <color_vertex>', '#include <color_vertex>\nif (color.g < 0.6) vColor.rgb = color.rgb;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float sway = smoothstep(5.0, 15.0, position.y);
          float ph = instanceMatrix[3].x * 0.35 + instanceMatrix[3].z * 0.27;
          transformed.x += sin(uTime * 1.1 + ph + position.y * 0.3) * 0.16 * sway;
          transformed.z += cos(uTime * 0.95 + ph * 1.3) * 0.12 * sway;
        #endif`);
    // dissolve foliage that would otherwise sit between the camera and the player
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uDissolve;').replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
      float vd = length(vViewPosition);
      if (uDissolve > 0.5 && vd < 6.5) { float th = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); if (th > (vd - 2.0) / 4.5) discard; }`);
  };
  const lod = quality === 'low' ? 0 : 1;
  const lobes = quality === 'high' ? 1 : 0;
  const geos = { b: broadGeo(lod, lobes), v: vaseGeo(lod, lobes), c: coniferGeo() };
  const { x0, z0 } = world.bounds;
  const chunks = new Map();
  const stride = quality === 'low' ? 2 : 1;
  world.trees.forEach((t, i) => {
    if (t.kind !== 3) collider.addPost(t.x, t.z, 0.34 * t.size + 0.12, 4);
    if (stride > 1 && i % stride && t.kind !== 2) return;
    const g = t.kind === 2 ? 'c' : t.kind === 1 ? 'v' : 'b';
    const key = `${Math.floor((t.x - x0) / CHUNK)},${Math.floor((t.z - z0) / CHUNK)},${g}`;
    if (!chunks.has(key)) chunks.set(key, []);
    chunks.get(key).push({ t, i });
  });
  const dummy = new THREE.Object3D();
  const meshes = [];
  for (const [key, list] of chunks) {
    const g = key.slice(-1), conifer = g === 'c';
    const mesh = new THREE.InstancedMesh(geos[g], mat, list.length);
    list.forEach(({ t, i }, n) => {
      const h = hash01(i * 3 + 1), h2 = hash01(i * 3 + 2);
      let sx = t.size * 0.95, sy = t.size * (0.9 + h2 * 0.25), y = 0;
      if (t.kind === 3) { sx = t.size * 0.34; sy = t.size * 0.2; y = -1.2 * t.size; }  // shrubs: a crown with the trunk buried
      dummy.position.set(t.x, y, t.z);
      dummy.rotation.set(0, h * Math.PI * 2, 0);
      dummy.scale.set(sx * (0.92 + h2 * 0.16), sy, sx * (0.92 + h * 0.16));
      dummy.updateMatrix();
      mesh.setMatrixAt(n, dummy.matrix);
    });
    mesh.userData = { list, conifer };
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 3), 3);
    mesh.computeBoundingSphere();
    group.add(mesh);
    meshes.push(mesh);
  }
  // fallen leaves under the deciduous trees (autumn only)
  let litter = null;
  if (quality !== 'low') {
    const cv = document.createElement('canvas'); cv.width = cv.height = 256;
    const g = cv.getContext('2d');
    for (let i = 0; i < 520; i++) {
      const a = hash01(i * 3) * 6.283, r = Math.sqrt(hash01(i * 3 + 1)) * 122;
      g.fillStyle = `rgba(255,255,255,${0.75 + hash01(i * 7) * 0.25})`;
      g.beginPath(); g.ellipse(128 + Math.cos(a) * r, 128 + Math.sin(a) * r, 1.0 + hash01(i * 5) * 0.9, 0.7 + hash01(i * 9) * 0.5, hash01(i) * 3, 0, 7); g.fill();
    }
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const plane = new THREE.PlaneGeometry(1, 1); plane.rotateX(-Math.PI / 2);
    const list = world.trees.map((t, i) => ({ t, i })).filter(({ t, i }) => t.kind < 2 && i % 2 === 0 && !world.isRiver(t.x, t.z));
    litter = new THREE.InstancedMesh(plane, new THREE.MeshLambertMaterial({ map: tex, alphaTest: 0.5, transparent: false, polygonOffset: true, polygonOffsetFactor: -7, polygonOffsetUnits: -14 }), list.length);
    list.forEach(({ t, i }, n) => {
      const sc = 9 + t.size * 6;
      dummy.position.set(t.x + (hash01(i) - 0.5) * 3, 0.15, t.z + (hash01(i + 9) - 0.5) * 3); dummy.rotation.set(0, hash01(i * 5) * 6.283, 0); dummy.scale.set(sc, 1, sc); dummy.updateMatrix();
      litter.setMatrixAt(n, dummy.matrix);
    });
    litter.userData = { list }; litter.receiveShadow = true; litter.frustumCulled = false; litter.renderOrder = 1;
    litter.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 3), 3);
    group.add(litter);
  }
  const col = new THREE.Color();
  let lastSeason = null;
  const recolor = (e) => {
    if (e.season === lastSeason) return; // only the season changes foliage, not the hour
    lastSeason = e.season;
    const S = e.S, pal = S.leaves.map((c) => new THREE.Color(c)), con = new THREE.Color(S.conifer);
    for (const mesh of meshes) {
      const { list, conifer } = mesh.userData;
      list.forEach(({ t, i }, n) => {
        if (conifer) col.copy(con).multiplyScalar(0.85 + hash01(i) * 0.3);
        else {
          col.copy(pal[Math.floor(hash01(i * 11 + 5) * pal.length) % pal.length]).multiplyScalar(0.86 + hash01(i * 17) * 0.28);
          if (t.kind === 3 && !S.snow) col.lerp(con, 0.85);
        }
        if (conifer && S.snow) col.lerp(new THREE.Color('#dfe6ea'), 0.35);
        mesh.setColorAt(n, col);
      });
      mesh.instanceColor.needsUpdate = true;
    }
    if (litter) {
      litter.visible = e.season === 'autumn';
      litter.userData.list.forEach(({ i }, n) => { col.copy(pal[Math.floor(hash01(i * 11 + 5) * pal.length) % pal.length]).multiplyScalar(0.8); litter.setColorAt(n, col); });
      litter.instanceColor.needsUpdate = true;
    }
  };
  env.listeners.push(recolor);
  // far trees are hidden: they are lost in the haze anyway and are most of the triangle count
  const range = quality === 'high' ? 1900 : quality === 'medium' ? 1300 : 700;
  const cull = (cam) => {
    for (const m of meshes) { const c = m.boundingSphere.center; m.visible = Math.hypot(c.x - cam.x, c.z - cam.z) - m.boundingSphere.radius < range; }
  };
  return { group, meshes, cull };
}
