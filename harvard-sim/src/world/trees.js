import * as THREE from 'three';
import { GeoBuilder } from './meshutil.js';
import { hash01 } from '../shared/geom.js';

const CHUNK = 300;
const TRUNK = new THREE.Color('#5d4635');

// A limb from a to b as a tapered prism. Works for any direction, including straight up: the
// cross-section is built from two axes perpendicular to the limb, not from how far it leans.
function limb(gb, a, b, r0, r1, n = 5) {
  let dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const l = Math.hypot(dx, dy, dz) || 1;
  dx /= l; dy /= l; dz /= l;
  const ref = Math.abs(dy) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  let ux = dy * ref[2] - dz * ref[1], uy = dz * ref[0] - dx * ref[2], uz = dx * ref[1] - dy * ref[0];
  const ul = Math.hypot(ux, uy, uz) || 1; ux /= ul; uy /= ul; uz /= ul;
  const vx = dy * uz - dz * uy, vy = dz * ux - dx * uz, vz = dx * uy - dy * ux;
  for (let i = 0; i < n; i++) {
    const t0 = (i / n) * 6.283, t1 = ((i + 1) / n) * 6.283;
    const P = (t, r, o) => [o[0] + (Math.cos(t) * ux + Math.sin(t) * vx) * r, o[1] + (Math.cos(t) * uy + Math.sin(t) * vy) * r, o[2] + (Math.cos(t) * uz + Math.sin(t) * vz) * r];
    const A = P(t0, r0, a), B = P(t1, r0, a), C = P(t1, r1, b), D = P(t0, r1, b);
    gb.tri(A[0], A[1], A[2], B[0], B[1], B[2], C[0], C[1], C[2]); gb.tri(A[0], A[1], A[2], C[0], C[1], C[2], D[0], D[1], D[2]);
  }
}

// ---- foliage -------------------------------------------------------------------------------
// A crown is a dark inner mass wrapped in clusters of leaf cards: quads carrying a texture of
// individual leaves with gaps between them, so the outline is ragged and sky shows through.
// Card normals point away from the crown's centre, which shades the whole crown like one volume.

const PATCH = 0.02; // uv of the small solid square used by trunks, limbs and cores

function leafTexture() {
  const S = 256, cv = document.createElement('canvas'); cv.width = cv.height = S;
  const g = cv.getContext('2d');
  for (let i = 0; i < 300; i++) {
    const a = hash01(i * 3 + 1) * 6.283, r = Math.pow(hash01(i * 3 + 2), 0.62) * 112;
    const x = S / 2 + Math.cos(a) * r, y = S / 2 + Math.sin(a) * r;
    if (x < 26 && y > S - 26) continue;                  // keep clear of the solid patch
    const v = Math.round(150 + hash01(i * 7) * 105);      // light and dark leaves
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.beginPath(); g.ellipse(x, y, 7 + hash01(i * 5) * 7, 4 + hash01(i * 9) * 4, hash01(i * 11) * 3.14, 0, 6.3); g.fill();
  }
  g.fillStyle = '#fff'; g.fillRect(0, S - 12, 12, 12);   // canvas bottom-left is uv (0, 0)
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

// Turns a GeoBuilder of solids plus a list of leaf clusters into one geometry with uvs.
function withLeaves(gb, crown, clusters, size) {
  const base = gb.geometry();
  const P = Array.from(base.attributes.position.array), Nn = Array.from(base.attributes.normal.array), Cc = Array.from(base.attributes.color.array);
  const U = new Array((P.length / 3) * 2).fill(PATCH);
  const [cx, cy, cz, rx, ry, rz] = crown;
  clusters.forEach(([ux, uy, uz, rad, dim = 1], i) => {
    const x = cx + ux * rx * rad, y = cy + uy * ry * rad, z = cz + uz * rz * rad;
    // shared normal: outward from the crown centre, tipped up so tops catch the light
    let nx = ux, ny = uy + 0.45, nz = uz; const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
    const s = size * (0.85 + hash01(i * 13 + 4) * 0.4), shade = (0.82 + hash01(i * 17 + 2) * 0.3) * dim;
    for (let k = 0; k < 3; k++) {
      const a = hash01(i * 5 + 3) * 3.14 + (k * Math.PI) / 3, tilt = (hash01(i * 3 + k) - 0.5) * 0.9;
      const rX = Math.cos(a), rZ = Math.sin(a);
      const uX = -rZ * Math.sin(tilt), uY = Math.cos(tilt), uZ = rX * Math.sin(tilt);
      const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([e, f]) => [x + rX * s * e + uX * s * f, y + uY * s * f, z + rZ * s * e + uZ * s * f, 0.06 + (e + 1) * 0.47, 0.06 + (f + 1) * 0.47]);
      for (const j of [0, 1, 2, 0, 2, 3]) { P.push(q[j][0], q[j][1], q[j][2]); Nn.push(nx, ny, nz); Cc.push(shade, shade, shade); U.push(q[j][3], q[j][4]); }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(Cc, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.computeBoundingSphere(); g.computeBoundingBox();
  base.dispose();
  return g;
}

// Points spread evenly over a sphere, leaving out the underside where the trunk comes in.
function shell(n, floor, seed) {
  const out = [];
  for (let i = 0; i < n * 2 && out.length < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / (n * 2), r = Math.sqrt(1 - y * y), a = i * 2.39996 + seed;
    if (y < floor) continue;
    out.push([Math.cos(a) * r, y, Math.sin(a) * r, 0.78 + hash01(i * 7 + seed * 31) * 0.24]);
  }
  return out;
}

// Darker leaves inside the crown: they give it depth and hide the limbs from below.
function inner(seed) {
  return shell(7, -0.75, seed + 5).map(([x, y, z]) => [x, y, z, 0.5, 0.62]).concat([[0, -0.1, 0, 0.1, 0.55]]);
}

// Broad shade tree (oak, maple): stout trunk, a few heavy limbs, wide crown. About 13 m.
function broadGeo(n, far = false) {
  const gb = new GeoBuilder(), crown = [0, 9.4, 0, 4.2, 3.1, 4.2];
  gb.color(TRUNK);
  if (far) { limb(gb, [0, 0, 0], [0.1, 8.4, 0], 0.44, 0.24, 4); return withLeaves(gb, crown, shell(n, -0.5, 1), 3.5); }
  limb(gb, [0, 0, 0], [0.1, 6.4, 0], 0.44, 0.3, 6);
  limb(gb, [0.1, 5.6, 0], [1.9, 8.6, 0.6], 0.26, 0.14); limb(gb, [0.1, 5.6, 0], [-1.7, 8.8, -1.0], 0.26, 0.14); limb(gb, [0.1, 5.8, 0], [-0.3, 9.4, 1.5], 0.24, 0.12);
  return withLeaves(gb, crown, shell(n, -0.5, 1).concat(inner(1)), 2.25);
}
// Vase-shaped tree (the Yard's elms and honey locusts): tall trunk, limbs arching up into a
// crown held high so you can see under it. About 17 m.
function vaseGeo(n, far = false) {
  const gb = new GeoBuilder(), crown = [0, 12.6, 0, 4.4, 3.4, 4.4];
  gb.color(TRUNK);
  if (far) { limb(gb, [0, 0, 0], [0, 11.4, 0], 0.42, 0.2, 4); return withLeaves(gb, crown, shell(n, -0.62, 2), 3.6); }
  limb(gb, [0, 0, 0], [0, 8.2, 0], 0.42, 0.28, 6);
  limb(gb, [0, 7.6, 0], [2.3, 11.4, 0.8], 0.24, 0.12); limb(gb, [0, 7.6, 0], [-2.1, 11.6, -1.1], 0.24, 0.12); limb(gb, [0, 7.8, 0], [-0.6, 12.0, 2.0], 0.22, 0.1); limb(gb, [0, 7.8, 0], [0.7, 12.2, -2.0], 0.22, 0.1);
  return withLeaves(gb, crown, shell(n, -0.62, 2).concat(inner(2)), 2.3);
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
  return withLeaves(gb, [0, 0, 0, 1, 1, 1], [], 1);
}

export function buildTrees(world, env, collider, quality) {
  const group = new THREE.Group();
  group.name = 'trees';
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, map: leafTexture(), alphaTest: 0.42, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = env.uniforms.uTime;
    sh.uniforms.uDissolve = env.uniforms.uDissolve;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <color_vertex>', '#include <color_vertex>\nif (color.g < 0.2) vColor.rgb = color.rgb;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float sway = smoothstep(5.0, 15.0, position.y);
          float ph = instanceMatrix[3].x * 0.35 + instanceMatrix[3].z * 0.27;
          transformed.x += sin(uTime * 1.1 + ph + position.y * 0.3) * 0.16 * sway;
          transformed.z += cos(uTime * 0.95 + ph * 1.3) * 0.12 * sway;
        #endif`);
    // dissolve foliage that would otherwise sit between the camera and the player
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);').replace('#include <common>', '#include <common>\nuniform float uDissolve;').replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
      float vd = length(vViewPosition);
      if (uDissolve > 0.5 && vd < 6.5 && vMapUv.x > 0.05) { float th = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); if (th > (vd - 2.0) / 4.5) discard; }`);
  };
  const clusters = quality === 'high' ? 20 : quality === 'medium' ? 15 : 10;
  const geos = { b: broadGeo(clusters), v: vaseGeo(clusters), c: coniferGeo() };
  // a much lighter model for trees too far away to make out their leaves: there are thousands of them
  const farGeos = { b: broadGeo(6, true), v: vaseGeo(6, true) };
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
    if (farGeos[g]) {
      const far = new THREE.InstancedMesh(farGeos[g], mat, list.length);
      far.instanceMatrix = mesh.instanceMatrix; far.instanceColor = mesh.instanceColor;   // same trees, same colours
      far.boundingSphere = mesh.boundingSphere; far.receiveShadow = true; far.visible = false;
      mesh.userData.far = far;
      group.add(far);
    }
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
    const list = world.trees.map((t, i) => ({ t, i })).filter(({ t, i }) => t.kind < 2 && i % 3 === 0 && !world.isRiver(t.x, t.z));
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
  const near = quality === 'high' ? 170 : quality === 'medium' ? 130 : 90;
  const cull = (cam) => {
    for (const m of meshes) {
      const c = m.boundingSphere.center, d = Math.hypot(c.x - cam.x, c.z - cam.z) - m.boundingSphere.radius, far = m.userData.far;
      m.visible = d < (far ? near : range);
      if (far) far.visible = d >= near && d < range;
    }
  };
  return { group, meshes, cull };
}
