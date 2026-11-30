import * as THREE from 'three';
import { GeoBuilder } from './meshutil.js';
import { hash01 } from '../shared/geom.js';

const CHUNK = 300;
const TRUNK = new THREE.Color('#5d4635');

function deciduousGeo(detail) {
  const gb = new GeoBuilder();
  gb.color(TRUNK);
  gb.prism(0, 0, 0, 0.26, 3.2, 0.16, 5, 0.3, false);
  gb.rgb(1, 1, 1);
  gb.blob(0, 5.1, 0, 2.9, 2.4, 2.9, detail);
  gb.rgb(0.9, 0.9, 0.9);
  gb.blob(1.3, 4.2, 0.7, 1.9, 1.6, 1.9, 0);
  gb.blob(-1.2, 4.5, -0.9, 1.8, 1.5, 1.8, 0);
  return jitter(gb.geometry(), 0.22);
}
function coniferGeo() {
  const gb = new GeoBuilder();
  gb.color(TRUNK);
  gb.prism(0, 0, 0, 0.22, 1.6, 0.18, 5, 0, false);
  gb.rgb(1, 1, 1);
  gb.prism(0, 1.2, 0, 2.3, 4.2, 0.0, 7, 0.2, false);
  gb.rgb(0.92, 0.92, 0.92);
  gb.prism(0, 3.1, 0, 1.75, 6.0, 0.0, 7, 0.6, false);
  gb.rgb(1, 1, 1);
  gb.prism(0, 4.9, 0, 1.15, 7.6, 0.0, 6, 0.1, false);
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
  g.computeVertexNormals();
  return g;
}

export function buildTrees(world, env, collider, quality) {
  const group = new THREE.Group();
  group.name = 'trees';
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = env.uniforms.uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <color_vertex>', '#include <color_vertex>\nif (color.g < 0.6) vColor.rgb = color.rgb;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float sway = smoothstep(2.0, 7.0, position.y);
          float ph = instanceMatrix[3].x * 0.35 + instanceMatrix[3].z * 0.27;
          transformed.x += sin(uTime * 1.25 + ph + position.y * 0.4) * 0.09 * sway;
          transformed.z += cos(uTime * 1.05 + ph * 1.3) * 0.07 * sway;
        #endif`);
    // dissolve foliage that would otherwise sit between the camera and the player
    sh.fragmentShader = sh.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
      float vd = length(vViewPosition);
      if (vd < 11.0) { float th = fract(dot(floor(gl_FragCoord.xy), vec2(0.7548777, 0.5698403))); if (th > (vd - 3.5) / 7.5) discard; }`);
  };
  const geoD = deciduousGeo(quality === 'low' ? 0 : 1), geoC = coniferGeo();
  const { x0, z0 } = world.bounds;
  const chunks = new Map();
  const stride = quality === 'low' ? 2 : 1;
  world.trees.forEach((t, i) => {
    if (t.kind !== 3) collider.addPost(t.x, t.z, 0.28 * t.size + 0.1, 3);
    if (stride > 1 && i % stride && t.kind !== 2) return;
    const key = `${Math.floor((t.x - x0) / CHUNK)},${Math.floor((t.z - z0) / CHUNK)},${t.kind === 2 ? 'c' : 'd'}`;
    if (!chunks.has(key)) chunks.set(key, []);
    chunks.get(key).push({ t, i });
  });
  const dummy = new THREE.Object3D();
  const meshes = [];
  for (const [key, list] of chunks) {
    const conifer = key.endsWith('c');
    const mesh = new THREE.InstancedMesh(conifer ? geoC : geoD, mat, list.length);
    list.forEach(({ t, i }, n) => {
      const h = hash01(i * 3 + 1), h2 = hash01(i * 3 + 2);
      let sx = t.size, sy = t.size, y = 0;
      if (t.kind === 1) { sx *= 0.82; sy *= 1.32; }
      if (t.kind === 3) { sx *= 0.5; sy *= 0.42; y = -1.25 * t.size; }
      if (t.kind === 2) { sy *= 1.05 + h * 0.3; }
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
  const col = new THREE.Color();
  const recolor = (e) => {
    const S = e.S, pal = S.leaves.map((c) => new THREE.Color(c)), con = new THREE.Color(S.conifer);
    for (const mesh of meshes) {
      const { list, conifer } = mesh.userData;
      list.forEach(({ t, i }, n) => {
        if (conifer) col.copy(con).multiplyScalar(0.85 + hash01(i) * 0.3);
        else {
          col.copy(pal[Math.floor(hash01(i * 11 + 5) * pal.length) % pal.length]).multiplyScalar(0.86 + hash01(i * 17) * 0.28);
          if (t.kind === 3 && !S.snow) col.lerp(con, 0.55);
        }
        if (conifer && S.snow) col.lerp(new THREE.Color('#dfe6ea'), 0.35);
        mesh.setColorAt(n, col);
      });
      mesh.instanceColor.needsUpdate = true;
    }
  };
  env.listeners.push(recolor);
  return { group, meshes };
}
