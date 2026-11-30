import * as THREE from 'three';
import { makeCharacter, makeBike, makeUmbrella } from './character.js';

const WALK = 4.4, RUN = 8.6, BIKE = 12.5, BIKE_FAST = 17, GLIDE = 9.5;
const GRAVITY = 21, JUMP = 7.2, RADIUS = 0.42;

export function createPlayer(game, look) {
  const { scene, world, collider, camera } = game;
  const ch = makeCharacter(look);
  scene.add(ch.group);
  const bike = makeBike(); bike.visible = false; ch.group.add(bike);
  const umbrella = makeUmbrella(); umbrella.visible = false; umbrella.position.set(0.3, 1.0, 0.1); ch.group.add(umbrella);

  const p = {
    ch, pos: new THREE.Vector3(-28, 0, -6), vel: new THREE.Vector3(), vy: 0, heading: Math.PI / 2,
    onGround: true, mode: 'walk', gliding: false, speed: 0, frozen: false, hidden: false, focus: null,
    lastSafe: new THREE.Vector3(-28, 0, -6), airTime: 0, glideTime: 0, topSpeed: 0,
    cam: { yaw: -Math.PI / 2, pitch: 0.32, dist: 7.5, cur: new THREE.Vector3(), target: new THREE.Vector3(), shake: 0, idle: 0 },
  };
  p.cam.target.copy(p.pos).y += 1.5;

  p.setLook = (l) => ch.setLook(l);
  p.teleport = (x, z, y = 0, heading) => {
    p.pos.set(x, y, z); p.vel.set(0, 0, 0); p.vy = 0;
    if (y < 0.5) {
      const tmp = { x, z };
      // Never start inside a wall or a building footprint.
      const solid = collider.solidAt(x, z) || world.isWater(x, z);
      if (solid) {
        let best = null;
        for (let a = 0; a < 16; a++) for (let r = 4; r < 160; r += 4) {
          const tx = x + Math.cos((a / 16) * Math.PI * 2) * r, tz = z + Math.sin((a / 16) * Math.PI * 2) * r;
          if (!collider.solidAt(tx, tz) && !world.isWater(tx, tz)) { if (!best || r < best.r) best = { r, tx, tz }; break; }
        }
        if (best) { tmp.x = best.tx; tmp.z = best.tz; }
      }
      collider.resolve(tmp, RADIUS + 0.1, 0);
      p.pos.x = tmp.x; p.pos.z = tmp.z;
    }
    if (heading !== undefined) { p.heading = heading; p.cam.yaw = heading + Math.PI; }
    p.onGround = y < 0.5; p.lastSafe.copy(p.pos);
    p.cam.target.set(p.pos.x, p.pos.y + 1.5, p.pos.z);
    p.cam.snap = true;
  };
  p.setMode = (m) => {
    p.mode = m; bike.visible = m === 'bike';
  };

  const move = new THREE.Vector3(), tmp2 = { x: 0, z: 0 };
  p.update = (dt, input) => {
    const cam = p.cam;
    // --- camera input
    if (input.look.dx || input.look.dy) {
      cam.yaw -= input.look.dx; cam.pitch = Math.max(-0.35, Math.min(1.45, cam.pitch + input.look.dy));
      input.look.dx = input.look.dy = 0; cam.idle = 0;
    } else cam.idle += dt;
    if (input.turn) { cam.yaw -= input.turn * dt * 2.2; }
    if (input.zoom) { cam.dist = Math.max(2.2, Math.min(60, cam.dist * Math.exp(input.zoom * 0.0011))); input.zoom = 0; }

    if (!p.frozen) {
      // --- desired velocity in camera space
      const fx = -Math.sin(cam.yaw), fz = -Math.cos(cam.yaw);
      const rx = Math.cos(cam.yaw), rz = -Math.sin(cam.yaw);
      let mx = input.move.x * rx + input.move.y * fx, mz = input.move.x * rz + input.move.y * fz;
      const ml = Math.hypot(mx, mz);
      if (ml > 1) { mx /= ml; mz /= ml; }
      const airborne = !p.onGround;
      let top = p.mode === 'bike' ? (input.run ? BIKE_FAST : BIKE) : input.run ? RUN : WALK;
      if (p.gliding) top = GLIDE;
      const accel = p.mode === 'bike' ? 3.2 : airborne ? 3.5 : 11;
      const k = Math.min(1, accel * dt);
      p.vel.x += (mx * top - p.vel.x) * k; p.vel.z += (mz * top - p.vel.z) * k;
      p.speed = Math.hypot(p.vel.x, p.vel.z);
      if (p.speed > 0.4) {
        const want = Math.atan2(p.vel.x, p.vel.z);
        let d = want - p.heading; d = Math.atan2(Math.sin(d), Math.cos(d));
        p.heading += d * Math.min(1, dt * (p.mode === 'bike' ? 6 : 12));
      }
      if (p.mode === 'bike') p.topSpeed = Math.max(p.topSpeed, p.speed);

      // --- jump / glide
      if (input.take('jump') && p.onGround) { p.vy = p.mode === 'bike' ? JUMP * 0.75 : JUMP; p.onGround = false; game.audio?.jump(); }
      const floorBelow = Math.max(collider.floorAt(p.pos.x, p.pos.z, p.pos.y), world.isWater(p.pos.x, p.pos.z) ? -0.55 : 0);
      p.gliding = airborne && input.jumpHeld && p.vy < -1.5 && p.pos.y - floorBelow > 2.5 && p.mode === 'walk';
      umbrella.visible = p.gliding;

      // --- horizontal move in small sub-steps so thin walls cannot be tunnelled
      const dist = p.speed * dt;
      const steps = Math.min(10, Math.max(1, Math.ceil(dist / 0.22)));
      for (let s = 0; s < steps; s++) {
        const ox = p.pos.x, oz = p.pos.z;
        tmp2.x = ox + (p.vel.x * dt) / steps; tmp2.z = oz + (p.vel.z * dt) / steps;
        collider.resolve(tmp2, RADIUS, p.pos.y);
        if (p.pos.y < 0.4 && world.isWater(tmp2.x, tmp2.z) && !world.isWater(ox, oz)) {
          // slide along the bank instead of walking into the river
          if (!world.isWater(tmp2.x, oz)) tmp2.z = oz; else if (!world.isWater(ox, tmp2.z)) tmp2.x = ox; else { tmp2.x = ox; tmp2.z = oz; }
        }
        const b = world.bounds, m = 6;
        if (tmp2.x < b.x0 + m || tmp2.x > b.x1 - m || tmp2.z < b.z0 + m || tmp2.z > b.z1 - m) {
          tmp2.x = Math.max(b.x0 + m, Math.min(b.x1 - m, tmp2.x)); tmp2.z = Math.max(b.z0 + m, Math.min(b.z1 - m, tmp2.z));
          game.ui?.edge();
        }
        p.pos.x = tmp2.x; p.pos.z = tmp2.z;
      }

      // --- vertical
      const floor = collider.floorAt(p.pos.x, p.pos.z, p.pos.y);
      if (!p.onGround) {
        p.vy -= GRAVITY * dt;
        if (p.gliding) { p.vy = Math.max(p.vy, -2.4); p.glideTime += dt; }
        p.pos.y += p.vy * dt; p.airTime += dt;
        if (p.pos.y <= floor) {
          if (floor < 0.4 && world.isWater(p.pos.x, p.pos.z)) {
            if (p.pos.y < -0.5) { game.splash?.(p.pos.x, p.pos.z); p.teleport(p.lastSafe.x, p.lastSafe.z, 0); }
          } else {
            if (p.airTime > 0.5) game.audio?.land();
            p.pos.y = floor; p.vy = 0; p.onGround = true; p.airTime = 0;
          }
        }
      } else if (p.pos.y > floor + 0.08) { p.onGround = false; p.vy = 0; }
      else p.pos.y = floor;
      if (p.onGround && p.pos.y < 0.4 && !world.isWater(p.pos.x, p.pos.z)) {
        p.safeT = (p.safeT || 0) + dt;
        if (p.safeT > 0.5) { p.safeT = 0; p.lastSafe.copy(p.pos); }
      }
    } else { p.speed = 0; p.vel.set(0, 0, 0); umbrella.visible = false; }

    // --- character
    ch.group.visible = !p.hidden;
    ch.group.position.set(p.pos.x, p.pos.y + 0.1, p.pos.z);
    ch.group.rotation.y = p.heading;
    ch.animate(dt, { speed: p.speed, air: !p.onGround, glide: p.gliding, bike: p.mode === 'bike' });
    if (p.gliding) umbrella.rotation.z = Math.sin(performance.now() * 0.003) * 0.06;

    p.updateCamera(dt, p.focus);
  };

  // Third-person orbit camera that stays out of buildings.
  const camDir = new THREE.Vector3();
  p.updateCamera = (dt, focus) => {
    const cam = p.cam;
    const f = focus || p.pos;
    const eye = p.mode === 'bike' ? 1.55 : 1.5;
    const want = move.set(f.x, f.y + (focus ? 2.6 : eye), f.z);
    if (cam.snap) { cam.target.copy(want); cam.snap = false; }
    else cam.target.lerp(want, Math.min(1, dt * 14));
    // drift back behind the player when they are moving and not steering the camera
    if (!focus && cam.idle > 2.2 && p.speed > 2 && !game.input.locked) {
      let d = p.heading + Math.PI - cam.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
      if (Math.abs(d) < 2.6) cam.yaw += d * Math.min(1, dt * 0.9);
    }
    const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
    camDir.set(Math.sin(cam.yaw) * cp, sp, Math.cos(cam.yaw) * cp);
    let dist = cam.dist + (p.mode === 'bike' ? 1.2 : 0) + (focus ? 7 : 0);
    const hl = Math.hypot(camDir.x, camDir.z);
    if (hl > 0.05) {
      const maxH = dist * hl;
      const hit = collider.raycast(cam.target.x, cam.target.z, camDir.x / hl, camDir.z / hl, maxH, (t) => cam.target.y + (t / hl) * camDir.y);
      if (hit < maxH) dist = Math.max(1.6, (hit - 0.35) / hl);
    }
    cam.curDist = cam.curDist === undefined ? dist : dist < cam.curDist ? dist : cam.curDist + (dist - cam.curDist) * Math.min(1, dt * 4);
    camera.position.copy(cam.target).addScaledVector(camDir, cam.curDist);
    const minY = Math.max(0.35, collider.floorAt(camera.position.x, camera.position.z, camera.position.y + 0.3, 0) + 0.3);
    if (camera.position.y < minY) camera.position.y = minY;
    camera.lookAt(cam.target);
  };
  return p;
}
