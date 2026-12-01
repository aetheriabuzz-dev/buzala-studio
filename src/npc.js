import * as THREE from 'three';
import { createPrimitive, createInstance, cloneObject, disposeObject } from './world.js';

const MAX_NPC_TOTAL = 60;

const WALKER_COLORS = ['#e879a6', '#f0a35e', '#8fd18a', '#6fb7f0', '#c79bf0', '#f0d47a', '#7fe0d0', '#ef8b8b'];

const SKIN = new THREE.MeshStandardMaterial({ color: '#e6c9a8', roughness: 0.8 });

let walkerGeometry = null;

function getWalkerGeometry() {
  if (!walkerGeometry) {
    walkerGeometry = {
      body: new THREE.CapsuleGeometry(0.3, 0.82, 5, 12),
      head: new THREE.SphereGeometry(0.23, 14, 10),
      pack: new THREE.BoxGeometry(0.34, 0.42, 0.16),
    };
  }
  return walkerGeometry;
}

/** A cheap humanoid that reads well at a distance — no rig, no skinning. */
function buildWalker(color) {
  const geo = getWalkerGeometry();
  const group = new THREE.Group();

  const cloth = new THREE.MeshStandardMaterial({ color: new THREE.Color(color), roughness: 0.62, metalness: 0.04 });

  const body = new THREE.Mesh(geo.body, cloth);
  body.position.y = 0.86;

  const head = new THREE.Mesh(geo.head, SKIN);
  head.position.y = 1.44;

  const pack = new THREE.Mesh(geo.pack, cloth);
  pack.position.set(0, 1.02, 0.24);

  group.add(body, head, pack);
  group.traverse((child) => {
    if (child.isMesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });

  return group;
}

/**
 * Crowd simulation for play mode: every spawner seeds its own little
 * population, each NPC wanders around its home point, avoids props and
 * the other NPCs, and scatters when something is shot nearby.
 */
export class NpcSystem {
  constructor() {
    this.group = new THREE.Group();
    this.group.name = 'Npcs';
    this.npcs = [];
    this.session = 0;
  }

  get count() {
    return this.npcs.length;
  }

  async populate(spawners, options = {}) {
    const terrain = options.terrain;
    const alive = options.alive || (() => true);
    const token = ++this.session;

    for (const spawner of spawners) {
      if (this.npcs.length >= MAX_NPC_TOTAL) break;
      if (!alive() || token !== this.session) return;

      const meta = spawner.userData && spawner.userData.buzala;
      if (!meta || meta.type !== 'spawner') continue;

      const cfg = meta.spawn || {};
      const mode = cfg.mode === 'prop' ? 'prop' : 'npc';
      const count = Math.max(0, Math.min(40, Math.round(Number(cfg.count) || 0)));
      const radius = Math.max(2, Math.min(120, Number(cfg.radius) || 16));
      if (count === 0) continue;

      let prototype = null;
      if (mode === 'npc' && cfg.template && cfg.template !== 'capsule') {
        try {
          prototype = await createInstance(cfg.template, {});
        } catch (err) {
          console.warn('Spawner could not build its character template', err);
          prototype = null;
        }
      }

      if (!alive() || token !== this.session) {
        if (prototype) disposeObject(prototype);
        return;
      }

      for (let i = 0; i < count && this.npcs.length < MAX_NPC_TOTAL; i++) {
        if (!alive() || token !== this.session) return;

        const angle = Math.random() * Math.PI * 2;
        const distance = Math.sqrt(Math.random()) * radius;
        const x = spawner.position.x + Math.cos(angle) * distance;
        const z = spawner.position.z + Math.sin(angle) * distance;
        const groundY = terrain.heightAt(x, z);

        let object;
        if (mode === 'prop') {
          object = createPrimitive(cfg.propKind || 'block', {});
          object.scale.setScalar(0.5 + Math.random() * 0.7);
          object.rotation.y = Math.random() * Math.PI * 2;
          object.updateMatrixWorld(true);
          const box = new THREE.Box3().setFromObject(object);
          object.position.set(x, groundY - box.min.y, z);
        } else if (prototype) {
          object = cloneObject(prototype);
          object.position.set(x, groundY, z);
        } else {
          object = buildWalker(WALKER_COLORS[i % WALKER_COLORS.length]);
          object.position.set(x, groundY, z);
        }

        const yaw = Math.random() * Math.PI * 2;
        object.rotation.y = yaw;

        this.group.add(object);
        this.npcs.push({
          object,
          kind: mode,
          home: new THREE.Vector3(x, groundY, z),
          pos: new THREE.Vector3(x, groundY, z),
          target: new THREE.Vector3(x, groundY, z),
          yaw,
          speed: Math.max(0, Math.min(10, Number(cfg.speed) || 2.2)),
          wander: Math.max(2, Math.min(200, Number(cfg.wander) || 24)),
          state: 'idle',
          timer: Math.random() * 3,
          phase: Math.random() * Math.PI * 2,
          fleeTimer: 0,
        });
      }

      if (prototype) disposeObject(prototype);
    }
  }

  pickTarget(npc) {
    const angle = Math.random() * Math.PI * 2;
    const distance = npc.wander * (0.35 + Math.random() * 0.65);
    npc.target.set(npc.home.x + Math.cos(angle) * distance, 0, npc.home.z + Math.sin(angle) * distance);
    npc.state = 'walk';
    npc.timer = 4 + Math.random() * 6;
  }

  blocked(x, z, terrain, colliders) {
    const ground = terrain.heightAt(x, z);
    for (let i = 0; i < colliders.length; i++) {
      const box = colliders[i];
      if (box.max.y < ground + 1.1) continue; // low enough to walk over
      if (x > box.min.x - 0.4 && x < box.max.x + 0.4 && z > box.min.z - 0.4 && z < box.max.z + 0.4) {
        return true;
      }
    }
    return false;
  }

  step(npc, dt, terrain, colliders) {
    const dx = npc.target.x - npc.pos.x;
    const dz = npc.target.z - npc.pos.z;
    const distance = Math.hypot(dx, dz);

    if (distance < 0.8 || npc.timer <= 0) {
      npc.state = 'idle';
      npc.timer = 1 + Math.random() * 4;
      return;
    }

    const speed = npc.speed * (npc.fleeTimer > 0 ? 2.1 : 1);
    const stride = Math.min(speed * dt, distance);
    const nx = npc.pos.x + (dx / distance) * stride;
    const nz = npc.pos.z + (dz / distance) * stride;

    const limit = terrain.size / 2 - 3;
    if (Math.abs(nx) > limit || Math.abs(nz) > limit) {
      npc.state = 'idle';
      npc.timer = 1;
      return;
    }

    if (this.blocked(nx, nz, terrain, colliders)) {
      npc.state = 'idle';
      npc.timer = 0.4 + Math.random() * 0.8;
      return;
    }

    npc.pos.x = nx;
    npc.pos.z = nz;
    npc.yaw = Math.atan2(-dx, -dz);
  }

  update(dt, terrain, colliders) {
    for (let i = 0; i < this.npcs.length; i++) {
      const npc = this.npcs[i];
      if (npc.kind !== 'npc') continue;

      if (npc.fleeTimer > 0) npc.fleeTimer = Math.max(0, npc.fleeTimer - dt);
      npc.timer -= dt;

      if (npc.state === 'idle') {
        if (npc.timer <= 0) this.pickTarget(npc);
      } else {
        this.step(npc, dt, terrain, colliders);
      }

      const ground = terrain.heightAt(npc.pos.x, npc.pos.z);
      npc.pos.y = ground;

      const moving = npc.state === 'walk';
      if (moving) npc.phase += dt * (npc.fleeTimer > 0 ? 16 : 9);
      const bob = moving ? Math.abs(Math.sin(npc.phase)) * 0.08 : 0;

      npc.object.position.set(npc.pos.x, ground + bob, npc.pos.z);
      npc.object.rotation.y = npc.yaw;
    }

    this.separate();
  }

  /** Cheap O(n²) crowd spacing so the wanderers never stand inside each other. */
  separate() {
    const minDist = 0.85;
    const minSq = minDist * minDist;

    for (let i = 0; i < this.npcs.length; i++) {
      const a = this.npcs[i];
      if (a.kind !== 'npc') continue;
      for (let j = i + 1; j < this.npcs.length; j++) {
        const b = this.npcs[j];
        if (b.kind !== 'npc') continue;
        const dx = b.pos.x - a.pos.x;
        const dz = b.pos.z - a.pos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 > minSq || d2 < 1e-6) continue;
        const d = Math.sqrt(d2);
        const push = (minDist - d) * 0.5;
        const ux = dx / d;
        const uz = dz / d;
        a.pos.x -= ux * push;
        a.pos.z -= uz * push;
        b.pos.x += ux * push;
        b.pos.z += uz * push;
      }
    }
  }

  /** Everything within `radius` of a gunshot takes off in the opposite direction. */
  fleeFrom(point, radius = 22, seconds = 2.4) {
    for (const npc of this.npcs) {
      if (npc.kind !== 'npc') continue;
      const dx = npc.pos.x - point.x;
      const dz = npc.pos.z - point.z;
      const distance = Math.hypot(dx, dz);
      if (distance > radius) continue;

      npc.fleeTimer = seconds;
      const len = distance || 1;
      npc.target.set(npc.pos.x + (dx / len) * 18, 0, npc.pos.z + (dz / len) * 18);
      npc.state = 'walk';
      npc.timer = seconds;
    }
  }

  clear() {
    for (const npc of this.npcs) disposeObject(npc.object);
    this.npcs.length = 0;
    this.group.clear();
    this.session += 1;
  }
}
