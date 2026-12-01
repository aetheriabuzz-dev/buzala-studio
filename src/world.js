import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtilsNS from 'three/addons/utils/SkeletonUtils.js';

const skeletonClone = typeof SkeletonUtilsNS.clone === 'function'
  ? SkeletonUtilsNS.clone
  : (obj) => obj.clone(true);

/* ------------------------------------------------------------------ *
 *  Identifiers
 * ------------------------------------------------------------------ */

let counter = 0;

export function newId(prefix = 'obj') {
  counter += 1;
  return `${prefix}_${Date.now().toString(36)}_${counter}`;
}

/* ------------------------------------------------------------------ *
 *  Primitive shapes
 * ------------------------------------------------------------------ */

const GEOMETRY_FACTORY = {
  block: () => new THREE.BoxGeometry(4, 4, 4),
  platform: () => new THREE.BoxGeometry(16, 0.8, 16),
  wall: () => new THREE.BoxGeometry(14, 4.5, 1.2),
  cylinder: () => new THREE.CylinderGeometry(1.8, 1.8, 7, 24),
  cone: () => new THREE.ConeGeometry(2.6, 8, 24),
  sphere: () => new THREE.SphereGeometry(2.4, 26, 18),
  torus: () => new THREE.TorusGeometry(3.2, 0.85, 16, 36),
};

const PRIMITIVE_LABEL = {
  block: 'Block',
  platform: 'Platform',
  wall: 'Wall',
  cylinder: 'Column',
  cone: 'Spire',
  sphere: 'Sphere',
  torus: 'Ring',
};

const PRIMITIVE_COLOR = {
  block: '#9aa7bb',
  platform: '#8d99ad',
  wall: '#a5a294',
  cylinder: '#b0a89a',
  cone: '#8e9db0',
  sphere: '#9fb0c4',
  torus: '#a493c9',
};

export const PRIMITIVE_KINDS = Object.keys(GEOMETRY_FACTORY);

/* ------------------------------------------------------------------ *
 *  Asset library
 * ------------------------------------------------------------------ */

/** id -> { id, name, buffer, clipNames, byteLength } */
export const assets = new Map();

/** root object -> AnimationClip[]  (kept out of userData: cloning JSON-copies it) */
const clipsRegistry = new WeakMap();

/** object id -> { mixer, clips, action, name } */
export const mixers = new Map();

function parseGLB(buffer) {
  return new Promise((resolve, reject) => {
    const loader = new GLTFLoader();
    try {
      loader.parse(buffer, '', resolve, reject);
    } catch (err) {
      reject(err);
    }
  });
}

/**
 * Parse and store a GLB. Pass `id` to keep an id coming from a saved project.
 */
export async function addAsset(buffer, name, id) {
  const gltf = await parseGLB(buffer);
  const assetId = id || newId('asset');
  const asset = {
    id: assetId,
    name: name || 'Untitled asset',
    buffer,
    byteLength: buffer.byteLength,
    clipNames: (gltf.animations || []).map((c) => c.name),
  };
  assets.set(assetId, asset);
  return { asset, gltf };
}

export async function importFile(file) {
  const buffer = await file.arrayBuffer();
  const name = file.name.replace(/\.(glb|gltf)$/i, '');
  const { asset } = await addAsset(buffer, name);
  return asset;
}

/* ------------------------------------------------------------------ *
 *  Object creation
 * ------------------------------------------------------------------ */

export function createPrimitive(kind, options = {}) {
  const factory = GEOMETRY_FACTORY[kind] || GEOMETRY_FACTORY.block;
  const geometry = factory();
  const color = options.color || PRIMITIVE_COLOR[kind] || '#9aa7bb';

  const material = new THREE.MeshStandardMaterial({
    color: new THREE.Color(color),
    roughness: 0.72,
    metalness: 0.06,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = PRIMITIVE_LABEL[kind] || 'Object';

  if (options.position) mesh.position.copy(options.position);

  mesh.userData.buzala = {
    id: newId(kind),
    kind: kind in GEOMETRY_FACTORY ? kind : 'block',
    type: 'primitive',
    name: PRIMITIVE_LABEL[kind] || 'Object',
    color,
    collider: true,
    anim: null,
    animSpeed: 1,
  };

  return mesh;
}

/* ------------------------------------------------------------------ *
 *  Spawners
 * ------------------------------------------------------------------ */

export const SPAWN_DEFAULTS = {
  mode: 'npc',
  template: 'capsule',
  propKind: 'block',
  count: 6,
  radius: 16,
  speed: 2.2,
  wander: 24,
};

const SPAWNER_COLOR = { npc: '#22d3ee', prop: '#a78bfa' };

export function normalizeSpawn(spawn) {
  const cfg = { ...SPAWN_DEFAULTS, ...(spawn || {}) };

  cfg.mode = cfg.mode === 'prop' ? 'prop' : 'npc';
  cfg.template = typeof cfg.template === 'string' ? cfg.template : 'capsule';
  cfg.propKind = typeof cfg.propKind === 'string' ? cfg.propKind : 'block';

  const count = Number(cfg.count);
  cfg.count = Number.isFinite(count) ? Math.max(0, Math.min(40, Math.round(count))) : 6;

  const radius = Number(cfg.radius);
  cfg.radius = Number.isFinite(radius) ? Math.max(2, Math.min(120, radius)) : 16;

  const speed = Number(cfg.speed);
  cfg.speed = Number.isFinite(speed) ? Math.max(0, Math.min(10, speed)) : 2.2;

  const wander = Number(cfg.wander);
  cfg.wander = Number.isFinite(wander) ? Math.max(2, Math.min(200, wander)) : 24;

  return cfg;
}

export function createSpawner(mode = 'npc', options = {}) {
  const group = new THREE.Group();
  const color = SPAWNER_COLOR[mode] || SPAWNER_COLOR.npc;

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.94, 1, 64),
    new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.7, depthWrite: false })
  );
  ring.name = 'spawn-ring';
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.14;
  ring.renderOrder = 3;

  const glow = new THREE.Mesh(
    new THREE.CircleGeometry(1, 40),
    new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.09, depthWrite: false })
  );
  glow.name = 'spawn-glow';
  glow.rotation.x = -Math.PI / 2;
  glow.position.y = 0.12;

  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.07, 0.07, 3, 8),
    new THREE.MeshStandardMaterial({ color, emissive: new THREE.Color(color), emissiveIntensity: 0.45, roughness: 0.4 })
  );
  pole.name = 'spawn-pole';
  pole.position.y = 1.5;

  const orb = new THREE.Mesh(
    new THREE.SphereGeometry(0.32, 16, 12),
    new THREE.MeshStandardMaterial({ color, emissive: new THREE.Color(color), emissiveIntensity: 0.9, roughness: 0.3 })
  );
  orb.name = 'spawn-orb';
  orb.position.y = 3.15;

  group.add(ring, glow, pole, orb);
  if (options.position) group.position.copy(options.position);

  group.userData.buzala = {
    id: newId('spawner'),
    kind: 'spawner',
    type: 'spawner',
    name: mode === 'prop' ? 'Prop Spawner' : 'NPC Spawner',
    color,
    collider: false,
    anim: null,
    animSpeed: 1,
    spawn: normalizeSpawn({ mode, propKind: options.propKind }),
  };

  updateSpawnerVisual(group);
  return group;
}

/** Re-apply colour and radius to an existing spawner marker. */
export function updateSpawnerVisual(object) {
  const meta = object.userData && object.userData.buzala;
  if (!meta || meta.type !== 'spawner') return;

  const cfg = normalizeSpawn(meta.spawn);
  meta.spawn = cfg;

  const color = SPAWNER_COLOR[cfg.mode] || SPAWNER_COLOR.npc;
  meta.color = color;

  const ring = object.getObjectByName('spawn-ring');
  const glow = object.getObjectByName('spawn-glow');
  const pole = object.getObjectByName('spawn-pole');
  const orb = object.getObjectByName('spawn-orb');

  if (ring) {
    ring.scale.setScalar(cfg.radius);
    ring.material.color.set(color);
  }
  if (glow) {
    glow.scale.setScalar(cfg.radius);
    glow.material.color.set(color);
  }
  for (const part of [pole, orb]) {
    if (!part) continue;
    part.material.color.set(color);
    if (part.material.emissive) part.material.emissive.set(color);
  }
}

export function createPlaceholder(name) {
  const group = new THREE.Group();
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(2, 2, 2),
    new THREE.MeshStandardMaterial({ color: '#f472b6', wireframe: true })
  );
  mesh.position.y = 1;
  group.add(mesh);
  group.userData.buzala = {
    id: newId('missing'),
    kind: 'glb',
    type: 'asset',
    name: name || 'Missing asset',
    color: '#f472b6',
    collider: true,
    anim: null,
    animSpeed: 1,
  };
  return group;
}

/** Build a fresh instance of a stored GLB asset, ready to drop into the world. */
export async function createInstance(assetId, options = {}) {
  const asset = assets.get(assetId);
  if (!asset) throw new Error(`Unknown asset: ${assetId}`);

  const gltf = await parseGLB(asset.buffer);
  const root = new THREE.Group();
  const inner = gltf.scene;

  // Assets authored in centimetres would be absurdly huge here — fit them to ~1.8 units.
  inner.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(inner);
  const rawHeight = box.max.y - box.min.y;
  let scale = 1;
  if (rawHeight > 30) scale = 1.8 / rawHeight;
  else if (rawHeight > 0 && rawHeight < 0.02) scale = 40;
  inner.scale.setScalar(scale);

  inner.updateMatrixWorld(true);
  const box2 = new THREE.Box3().setFromObject(inner);
  inner.position.y -= box2.min.y;

  inner.traverse((child) => {
    if (child.isMesh || child.isSkinnedMesh) {
      child.castShadow = true;
      child.receiveShadow = true;
      if (child.isSkinnedMesh) child.frustumCulled = false;
    }
  });

  root.add(inner);
  if (options.position) root.position.copy(options.position);
  root.name = asset.name;

  const clips = gltf.animations || [];
  clipsRegistry.set(root, clips);

  root.userData.buzala = {
    id: newId('glb'),
    kind: 'glb',
    type: 'asset',
    name: asset.name,
    assetId,
    color: '#8b9bb4',
    collider: true,
    anim: clips.length ? clips[0].name : null,
    animSpeed: 1,
  };

  if (clips.length) applyClip(root, clips[0].name);

  return root;
}

/* ------------------------------------------------------------------ *
 *  Animation
 * ------------------------------------------------------------------ */

export function getClips(object) {
  return clipsRegistry.get(object) || [];
}

function ensureMixer(object) {
  const meta = object.userData.buzala;
  if (!meta) return null;

  let entry = mixers.get(meta.id);
  if (!entry) {
    const clips = clipsRegistry.get(object) || [];
    if (!clips.length) return null;
    entry = { object, mixer: new THREE.AnimationMixer(object), clips, action: null, name: null };
    mixers.set(meta.id, entry);
  }
  return entry;
}

export function applyClip(object, clipName) {
  const entry = ensureMixer(object);
  if (!entry) return;

  const clip = entry.clips.find((c) => c.name === clipName) || entry.clips[0];
  if (!clip) return;

  if (entry.action) entry.action.stop();
  const action = entry.mixer.clipAction(clip);
  action.reset();
  action.setLoop(THREE.LoopRepeat, Infinity);
  action.play();
  entry.action = action;
  entry.name = clip.name;
  entry.mixer.update(0);

  const meta = object.userData.buzala;
  if (meta) meta.anim = clip.name;
}

export function updateMixers(dt) {
  mixers.forEach((entry) => {
    const meta = entry.object.userData.buzala;
    const speed = meta && Number.isFinite(meta.animSpeed) ? meta.animSpeed : 1;
    if (speed <= 0) return;
    entry.mixer.update(dt * speed);
  });
}

/* ------------------------------------------------------------------ *
 *  Clone / dispose
 * ------------------------------------------------------------------ */

export function cloneObject(object) {
  const meta = object.userData.buzala;
  const isAsset = meta && meta.type === 'asset';

  const copy = isAsset ? skeletonClone(object) : object.clone(true);

  if (isAsset) {
    const clips = clipsRegistry.get(object);
    if (clips) clipsRegistry.set(copy, clips);
  }

  // Object3D.copy deep-copies userData through JSON, so the meta here is a fresh object.
  if (!copy.userData.buzala) copy.userData.buzala = { ...(meta || {}) };
  copy.userData.buzala.id = newId(copy.userData.buzala.kind || 'obj');

  const newMeta = copy.userData.buzala;
  if (isAsset && newMeta.anim) applyClip(copy, newMeta.anim);

  return copy;
}

export function disposeObject(object) {
  const meta = object.userData && object.userData.buzala;
  if (meta) {
    const entry = mixers.get(meta.id);
    if (entry) {
      entry.mixer.stopAllAction();
      entry.mixer.uncacheRoot(object);
      mixers.delete(meta.id);
    }
  }
  clipsRegistry.delete(object);
  if (object.parent) object.parent.remove(object);
}

/* ------------------------------------------------------------------ *
 *  Serialization
 * ------------------------------------------------------------------ */

export function serializeObject(object) {
  const meta = object.userData.buzala || {};
  const data = {
    kind: meta.kind,
    type: meta.type,
    name: meta.name,
    color: meta.color,
    collider: meta.collider !== false,
    visible: object.visible !== false,
    position: [object.position.x, object.position.y, object.position.z],
    rotation: [object.rotation.x, object.rotation.y, object.rotation.z],
    scale: [object.scale.x, object.scale.y, object.scale.z],
    anim: meta.anim || null,
    animSpeed: Number.isFinite(meta.animSpeed) ? meta.animSpeed : 1,
  };
  if (meta.type === 'asset') data.assetId = meta.assetId;
  if (meta.type === 'spawner') data.spawn = normalizeSpawn(meta.spawn);
  return data;
}

export async function deserializeObject(data) {
  let object;

  if (data.type === 'spawner') {
    object = createSpawner(data.spawn && data.spawn.mode === 'prop' ? 'prop' : 'npc');
  } else if (data.type === 'asset') {
    if (data.assetId && assets.has(data.assetId)) {
      object = await createInstance(data.assetId, {});
    } else {
      object = createPlaceholder(data.name);
    }
  } else {
    object = createPrimitive(data.kind || 'block', { color: data.color });
  }

  const p = data.position || [0, 0, 0];
  object.position.set(p[0] || 0, p[1] || 0, p[2] || 0);

  const r = data.rotation || [0, 0, 0];
  object.rotation.set(r[0] || 0, r[1] || 0, r[2] || 0);

  const s = data.scale || [1, 1, 1];
  object.scale.set(s[0] || 0.0001, s[1] || 0.0001, s[2] || 0.0001);

  object.visible = data.visible !== false;

  const meta = object.userData.buzala;
  if (meta) {
    if (data.name) meta.name = data.name;
    meta.collider = data.collider !== false;
    meta.animSpeed = Number.isFinite(data.animSpeed) ? data.animSpeed : 1;
    if (data.type === 'asset' && data.anim && getClips(object).length) {
      applyClip(object, data.anim);
    }
    if (data.type === 'spawner') {
      meta.spawn = normalizeSpawn(data.spawn);
      updateSpawnerVisual(object);
    }
  }

  return object;
}
