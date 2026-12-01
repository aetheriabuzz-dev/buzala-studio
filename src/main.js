import * as THREE from 'three';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { createViewport } from './viewport.js';
import { Terrain } from './terrain.js';
import { PlayMode } from './play.js';
import * as world from './world.js';
import * as io from './io.js';
import { UI } from './ui.js';

/* ------------------------------------------------------------------ *
 *  Core scene
 * ------------------------------------------------------------------ */

const container = document.getElementById('viewport');
const vp = createViewport(container);

const terrain = new Terrain({ size: 420, segments: 160, amplitude: 42, seed: 8137 });
vp.scene.add(terrain.mesh);

const worldGroup = new THREE.Group();
worldGroup.name = 'World';
vp.scene.add(worldGroup);

const transform = new TransformControls(vp.camera, vp.domElement);
transform.setSize(0.9);
transform.setSpace('world');
vp.scene.add(transform);

const selHelper = new THREE.BoxHelper(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)), 0x22d3ee);
selHelper.material.depthTest = false;
selHelper.material.transparent = true;
selHelper.material.opacity = 0.85;
selHelper.renderOrder = 5;
selHelper.visible = false;
vp.scene.add(selHelper);

const brushRing = new THREE.Mesh(
  new THREE.RingGeometry(0.92, 1, 56),
  new THREE.MeshBasicMaterial({
    color: 0x22d3ee,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.8,
    depthWrite: false,
  })
);
brushRing.rotation.x = -Math.PI / 2;
brushRing.renderOrder = 4;
brushRing.visible = false;
vp.scene.add(brushRing);

/* ------------------------------------------------------------------ *
 *  State
 * ------------------------------------------------------------------ */

const DEFAULT_ENV = {
  sky: '#8fb6e6',
  fog: 0.35,
  time: 9.5,
  autoCycle: false,
  cycleSpeed: 0.12,
  ambient: 0.85,
  grid: true,
  shadows: true,
};

const AUTOSAVE_KEY = 'buzala.autosave.v1';

let ui = null;
let play = null;
let selected = null;
let ready = false;
let autosaveTimer = null;
let autosaveWarned = false;

const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();

let pointerStart = null;
let pointerClickAt = -1;
let sculpting = false;

/* ------------------------------------------------------------------ *
 *  Helpers
 * ------------------------------------------------------------------ */

function worldObjects() {
  return worldGroup.children.filter((child) => child.userData && child.userData.buzala);
}

function projectName() {
  const el = document.getElementById('project-name');
  return (el && el.value.trim()) || 'Untitled World';
}

function slug(name) {
  return (
    String(name)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'buzala-world'
  );
}

function ctx() {
  return {
    scene: vp.scene,
    terrain,
    worldGroup,
    getProjectName: projectName,
    getEnvironment: () => ({ ...app.env }),
    setEnvironment: (env) => app.setEnvironment(env),
  };
}

function scheduleAutosave() {
  if (!ready) return;
  if (autosaveTimer) clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(runAutosave, 2500);
}

function runAutosave() {
  autosaveTimer = null;
  if (!ready) return;
  try {
    localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(io.serialize(ctx())));
  } catch (err) {
    if (!autosaveWarned) {
      autosaveWarned = true;
      ui.toast('Autosave skipped — the project is too big. Use Save to download it.', 'warn');
    }
  }
}

function statusNow() {
  if (play && play.active) {
    ui.setStatus('Playing', 'Esc returns to the editor');
    return;
  }
  if (app.sculptActive) {
    ui.setStatus('Sculpting', `${app.sculptMode} brush · left-drag paints · right-drag orbits`);
    return;
  }
  if (app.placement) {
    ui.setStatus(`Placing ${app.placement}`, 'Click the ground to drop · Esc to cancel');
    return;
  }
  ui.setStatus('Editing', 'Left-drag orbit · Scroll zoom · Right-drag pan · Click to select');
}

function updateGizmo() {
  if (!selected || app.tool === 'select' || app.sculptActive || (play && play.active)) {
    transform.detach();
    return;
  }
  transform.setMode(app.tool);
  transform.attach(selected);
}

function afterWorldChange() {
  app.select(null);
  ui.syncTerrain(terrain);
  ui.syncEnvironment(app.env);
  ui.refreshAssets();
  ui.refreshOutliner(worldObjects(), null);
  statusNow();
  scheduleAutosave();
}

/* ------------------------------------------------------------------ *
 *  The application object the UI talks to
 * ------------------------------------------------------------------ */

const app = {
  tool: 'select',
  placement: null,
  sculptActive: false,
  sculptMode: 'raise',
  brush: { radius: 22, strength: 1.2 },
  env: { ...DEFAULT_ENV },

  /* ----- selection ----- */

  findById(id) {
    return worldObjects().find((child) => child.userData.buzala.id === id) || null;
  },

  select(object) {
    selected = object || null;

    if (selected) {
      selHelper.setFromObject(selected);
      selHelper.visible = true;
      ui.confirmSelection(selected.userData.buzala.id);
      ui.renderInspector(selected);
    } else {
      selHelper.visible = false;
      ui.confirmSelection(null);
      ui.renderInspector(null);
    }

    updateGizmo();
  },

  selectById(id) {
    const object = app.findById(id);
    if (object) app.select(object);
  },

  setTool(name) {
    app.tool = name;
    ui.syncTool(name);
    updateGizmo();
  },

  /* ----- building ----- */

  setPlacement(kind) {
    app.placement = kind || null;
    if (app.placement && app.sculptActive) app.setSculptActive(false);
    ui.syncPlacement(app.placement);
    statusNow();
  },

  /** Drop the current brush at the camera's focus point — the touch-friendly way to place. */
  placeAtCentre() {
    if (!app.placement) {
      ui.toast('Pick a shape first', 'warn');
      return;
    }
    const target = vp.controls.target;
    const point = new THREE.Vector3(target.x, terrain.heightAt(target.x, target.z), target.z);
    placePrimitive(app.placement, point);
  },

  setSculptActive(active) {
    app.sculptActive = !!active;

    if (app.sculptActive) {
      app.placement = null;
      ui.syncPlacement(null);
      vp.controls.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
      vp.controls.touches = { ONE: null, TWO: THREE.TOUCH.DOLLY_ROTATE };
    } else {
      vp.controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
      vp.controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
      brushRing.visible = false;
    }

    ui.syncSculpt(app.sculptActive, app.sculptMode);
    updateGizmo();
    statusNow();
  },

  toggleSculpt() {
    app.setSculptActive(!app.sculptActive);
  },

  setSculptMode(mode) {
    app.sculptMode = mode;
    if (!app.sculptActive) app.setSculptActive(true);
    ui.syncSculpt(app.sculptActive, app.sculptMode);
    statusNow();
  },

  setBrush(patch) {
    if (Number.isFinite(patch.radius)) app.brush.radius = patch.radius;
    if (Number.isFinite(patch.strength)) app.brush.strength = patch.strength;
  },

  regenerate(seed) {
    const value = Number.isFinite(seed) && seed > 0 ? Math.floor(seed) % 100000000 : terrain.seed;
    terrain.generate(value || 1);
    ui.syncTerrain(terrain);
    scheduleAutosave();
    ui.toast('New landscape generated', 'ok');
  },

  setTerrainConfig(patch) {
    terrain.setConfig(patch);
    ui.syncTerrain(terrain);
    scheduleAutosave();
    ui.toast('Terrain rebuilt');
  },

  setEnvironment(patch) {
    Object.assign(app.env, patch);
    vp.setEnvironment(app.env);
    if (ui) ui.syncEnvironment(app.env);
    scheduleAutosave();
  },

  clearWorld(silent) {
    if (!silent && !window.confirm('Remove every object from the world?')) return;
    for (const child of worldObjects()) world.disposeObject(child);
    app.select(null);
    ui.refreshOutliner(worldObjects(), null);
    scheduleAutosave();
    if (!silent) ui.toast('World cleared');
  },

  newProject() {
    if (!window.confirm('Start a new world? Unsaved changes are lost.')) return;
    app.clearWorld(true);
    terrain.generate(Math.floor(Math.random() * 900000) + 1);
    ui.syncTerrain(terrain);
    ui.setProjectName('Untitled World');
    seedDemoWorld();
    afterWorldChange();
    ui.toast('New world ready', 'ok');
  },

  /* ----- inspector ----- */

  setField(id, field, raw) {
    const object = app.findById(id);
    if (!object) return;
    const meta = object.userData.buzala;
    if (!meta) return;

    if (field === 'name') {
      meta.name = String(raw).trim() || 'Object';
      object.name = meta.name;
      ui.refreshOutliner(worldObjects(), meta.id);
      scheduleAutosave();
      return;
    }

    if (field.startsWith('position.') || field.startsWith('rotation.') || field.startsWith('scale.')) {
      const [prop, axis] = field.split('.');
      let value = parseFloat(raw);
      if (!Number.isFinite(value)) return;
      if (prop === 'rotation') value = THREE.MathUtils.degToRad(value);
      if (prop === 'scale' && Math.abs(value) < 0.0001) value = 0.0001;
      object[prop][axis] = value;
      object.updateMatrixWorld(true);
      selHelper.setFromObject(object);
      scheduleAutosave();
      return;
    }

    if (field === 'color') {
      meta.color = String(raw);
      if (object.material && object.material.color) object.material.color.set(String(raw));
      scheduleAutosave();
      return;
    }

    // Spawner configuration
    if (meta.type === 'spawner' && field.startsWith('spawn.')) {
      const key = field.slice('spawn.'.length);
      let value = raw;

      if (key === 'mode') {
        value = value === 'prop' ? 'prop' : 'npc';
      } else if (key === 'count' || key === 'radius' || key === 'speed' || key === 'wander') {
        value = parseFloat(raw);
        if (!Number.isFinite(value)) return; // keep the last good number while typing
      }

      meta.spawn[key] = value;
      world.updateSpawnerVisual(object);
      if (key === 'mode') {
        meta.name = value === 'prop' ? 'Prop Spawner' : 'NPC Spawner';
        object.name = meta.name;
        ui.refreshOutliner(worldObjects(), meta.id);
      }
      scheduleAutosave();
      return;
    }

    if (field === 'collider') {
      meta.collider = !!raw;
      scheduleAutosave();
      return;
    }

    if (field === 'anim') {
      meta.anim = String(raw);
      world.applyClip(object, String(raw));
      scheduleAutosave();
      return;
    }

    if (field === 'animSpeed') {
      const value = parseFloat(raw);
      meta.animSpeed = Number.isFinite(value) ? THREE.MathUtils.clamp(value, 0, 4) : 1;
      scheduleAutosave();
    }
  },

  duplicate(id) {
    const object = app.findById(id);
    if (!object) return;
    const copy = world.cloneObject(object);
    copy.position.x += 4;
    worldGroup.add(copy);
    app.select(copy);
    ui.refreshOutliner(worldObjects(), copy.userData.buzala.id);
    scheduleAutosave();
  },

  remove(id) {
    const object = app.findById(id);
    if (!object) return;
    const wasSelected = object === selected;
    world.disposeObject(object);
    if (wasSelected) app.select(null);
    ui.refreshOutliner(worldObjects(), selected ? selected.userData.buzala.id : null);
    scheduleAutosave();
  },

  focus(id) {
    const object = id ? app.findById(id) : null;
    if (!object) return;
    const box = new THREE.Box3().setFromObject(object);
    if (box.isEmpty()) return;
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const distance = Math.max(sphere.radius * 3.4, 14);
    const direction = new THREE.Vector3(1, 0.8, 1).normalize();
    vp.controls.target.copy(sphere.center);
    vp.camera.position.copy(sphere.center).addScaledVector(direction, distance);
    vp.controls.update();
  },

  /* ----- assets ----- */

  async importFiles(files) {
    const list = Array.from(files || []);
    for (const file of list) {
      if (!/\.(glb|gltf)$/i.test(file.name)) {
        ui.toast(`${file.name}: only .glb and .gltf are supported`, 'warn');
        continue;
      }
      try {
        const asset = await world.importFile(file);
        ui.refreshAssets();
        ui.toast(`Imported ${asset.name}`, 'ok');
        scheduleAutosave();
      } catch (err) {
        console.error(err);
        ui.toast(`${file.name} could not be parsed — use a .glb with embedded textures`, 'error');
      }
    }
  },

  async placeAsset(assetId) {
    try {
      const target = vp.controls.target.clone();
      const object = await world.createInstance(assetId, {
        position: new THREE.Vector3(target.x, terrain.heightAt(target.x, target.z), target.z),
      });
      worldGroup.add(object);
      app.select(object);
      ui.refreshOutliner(worldObjects(), object.userData.buzala.id);
      scheduleAutosave();
      ui.toast('Asset placed at the camera focus', 'ok');
    } catch (err) {
      console.error(err);
      ui.toast('Could not place that asset', 'error');
    }
  },

  /* ----- files ----- */

  save() {
    const name = projectName();
    io.downloadJSON(`${slug(name)}.buzala`, io.serialize(ctx()));
    ui.toast('Project saved — keep the .buzala file safe', 'ok');
  },

  async openFile(file) {
    try {
      const text = await io.readFileAsText(file);
      const data = JSON.parse(text);
      await io.deserialize(ctx(), data);
      if (data.name) ui.setProjectName(data.name);
      afterWorldChange();
      ui.toast(`Opened ${data.name || 'project'}`, 'ok');
    } catch (err) {
      console.error(err);
      ui.toast('That file could not be opened', 'error');
    }
  },

  async exportGLB() {
    try {
      ui.toast('Baking the world…');
      const blob = await io.exportGLB(ctx(), { includeTerrain: true });
      io.downloadBlob(`${slug(projectName())}.glb`, blob);
      ui.toast('Exported .glb — drop it into Unreal, Unity or Blender', 'ok');
    } catch (err) {
      console.error(err);
      ui.toast('GLB export failed', 'error');
    }
  },

  async exportHeightmap() {
    const blob = await io.exportHeightmapPNG(terrain);
    if (blob) {
      io.downloadBlob(`${slug(projectName())}-heightmap.png`, blob);
      ui.toast('Heightmap exported', 'ok');
    }
  },

  /* ----- play ----- */

  togglePlay() {
    if (!play) return;
    if (play.active) {
      play.exit();
      return;
    }
    app.setSculptActive(false);
    app.setPlacement(null);
    app.select(null);
    play.enter();
  },
};

/* ------------------------------------------------------------------ *
 *  Demo world
 * ------------------------------------------------------------------ */

function seedDemoWorld() {
  const colors = ['#9aa7bb', '#8d99ad', '#a5a294', '#b0a89a'];
  const plan = [
    ['platform', 0, 0, 0],
    ['block', -15, 0, 10],
    ['block', -15, 4.05, 10],
    ['block', 15, 0, 10],
    ['wall', 0, 0, 22],
    ['wall', 0, 0, -8],
    ['cylinder', 24, 0, -16],
    ['cylinder', -24, 0, -16],
    ['cone', 32, 0, 6],
    ['sphere', -9, 0, -24],
    ['torus', 9, 0, -24],
  ];

  for (let i = 0; i < plan.length; i++) {
    const [kind, x, lift, z] = plan[i];
    const mesh = world.createPrimitive(kind, { color: colors[i % colors.length] });
    mesh.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(mesh);
    const half = (box.max.y - box.min.y) / 2;
    mesh.position.set(x, terrain.heightAt(x, z) + half + lift, z);
    if (kind === 'wall') mesh.rotation.y = Math.PI / 2;
    worldGroup.add(mesh);
  }

  const spawner = world.createSpawner('npc');
  spawner.position.set(4, terrain.heightAt(4, 26), 26);
  worldGroup.add(spawner);
}

/* ------------------------------------------------------------------ *
 *  Picking
 * ------------------------------------------------------------------ */

function setNdc(event) {
  const rect = vp.domElement.getBoundingClientRect();
  ndc.x = ((event.clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1;
  ndc.y = -((event.clientY - rect.top) / Math.max(rect.height, 1)) * 2 + 1;
  return ndc;
}

function pickTerrain(event) {
  setNdc(event);
  raycaster.setFromCamera(ndc, vp.camera);
  const hits = raycaster.intersectObject(terrain.mesh, false);
  return hits.length ? hits[0] : null;
}

function pickObject(event) {
  setNdc(event);
  raycaster.setFromCamera(ndc, vp.camera);
  const hits = raycaster.intersectObjects(worldGroup.children, true);
  for (const hit of hits) {
    let node = hit.object;
    while (node && !(node.userData && node.userData.buzala)) node = node.parent;
    if (node && node.userData.buzala) return node;
  }
  return null;
}

function updateBrushRing(event) {
  if (!app.sculptActive && !app.placement) {
    brushRing.visible = false;
    return;
  }
  const hit = pickTerrain(event);
  if (!hit) {
    brushRing.visible = false;
    return;
  }
  const radius = app.sculptActive ? app.brush.radius : 2.6;
  brushRing.position.copy(hit.point);
  brushRing.position.y += 0.18;
  brushRing.scale.setScalar(radius);
  brushRing.visible = true;
}

function applySculpt(point) {
  terrain.sculpt(point.x, point.z, {
    mode: app.sculptMode,
    radius: app.brush.radius,
    strength: app.brush.strength,
  });
  scheduleAutosave();
}

function placePrimitive(kind, point) {
  const groundY = terrain.heightAt(point.x, point.z);
  let object;

  if (kind === 'spawner-npc' || kind === 'spawner-prop') {
    object = world.createSpawner(kind === 'spawner-prop' ? 'prop' : 'npc');
    object.position.set(point.x, groundY, point.z);
  } else {
    object = world.createPrimitive(kind, {});
    object.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(object);
    const half = (box.max.y - box.min.y) / 2;
    object.position.set(point.x, groundY + half, point.z);
  }

  worldGroup.add(object);
  app.select(object);
  ui.refreshOutliner(worldObjects(), object.userData.buzala.id);
  scheduleAutosave();

  const stick = ui.dom.optStick ? ui.dom.optStick.checked : true;
  if (!stick) app.setPlacement(null);
}

function handleClick(event) {
  if (app.placement) {
    const hit = pickTerrain(event);
    if (hit) {
      placePrimitive(app.placement, hit.point);
      return;
    }
  }
  app.select(pickObject(event));
}

/* ------------------------------------------------------------------ *
 *  Pointer input
 * ------------------------------------------------------------------ */

vp.domElement.addEventListener('pointerdown', (event) => {
  if (play && play.active) return;
  if (event.button !== 0) return;
  if (transform.axis) return;

  pointerStart = { x: event.clientX, y: event.clientY, time: performance.now() };

  if (app.sculptActive) {
    const hit = pickTerrain(event);
    if (hit) {
      sculpting = true;
      try {
        vp.domElement.setPointerCapture(event.pointerId);
      } catch (err) { /* capture is best effort */ }
      applySculpt(hit.point);
    }
  }
});

vp.domElement.addEventListener('pointermove', (event) => {
  if (play && play.active) return;

  if (sculpting) {
    const hit = pickTerrain(event);
    if (hit) applySculpt(hit.point);
  }
  updateBrushRing(event);
});

vp.domElement.addEventListener('pointerup', (event) => {
  pointerClickAt = performance.now();

  if (sculpting) {
    sculpting = false;
    try {
      vp.domElement.releasePointerCapture(event.pointerId);
    } catch (err) { /* ignore */ }
    pointerStart = null;
    return;
  }

  if (play && play.active) return;
  if (!pointerStart) return;

  const moved = Math.hypot(event.clientX - pointerStart.x, event.clientY - pointerStart.y);
  const elapsed = performance.now() - pointerStart.time;
  pointerStart = null;

  if (moved > 6 || elapsed > 700) return;
  handleClick(event);
});

// Synthetic clicks as a fallback: this inspector's canvas clicks are seen as
// click events only, so placement and selection cannot rely on the pointer pair.
vp.domElement.addEventListener('click', (event) => {
  if (play && play.active) return;
  if (performance.now() - pointerClickAt < 450) return; // already handled by pointerup
  if (transform.axis) return;
  handleClick(event);
});

vp.domElement.addEventListener('pointerleave', () => {
  brushRing.visible = false;
});

/* ------------------------------------------------------------------ *
 *  Gizmo + keyboard
 * ------------------------------------------------------------------ */

transform.addEventListener('dragging-changed', (event) => {
  vp.controls.enabled = !event.value && !(play && play.active);
});

transform.addEventListener('objectChange', () => {
  if (!selected) return;
  selHelper.setFromObject(selected);
  ui.updateInspectorValues(selected);
});

window.addEventListener('keydown', (event) => {
  if (play && play.active) return;
  const target = event.target;
  if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;

  const key = event.key.toLowerCase();
  const mod = event.metaKey || event.ctrlKey;

  if (mod && key === 'd') {
    if (selected) {
      event.preventDefault();
      app.duplicate(selected.userData.buzala.id);
    }
    return;
  }
  if (mod) return;

  if (key === 'q') app.setTool('select');
  else if (key === 'w') app.setTool('translate');
  else if (key === 'e') app.setTool('rotate');
  else if (key === 'r') app.setTool('scale');
  else if (key === 'f') {
    if (selected) app.focus(selected.userData.buzala.id);
  } else if (key === 'escape') {
    app.setPlacement(null);
    app.setSculptActive(false);
    app.select(null);
  } else if (key === 'delete' || key === 'backspace') {
    if (selected) {
      event.preventDefault();
      app.remove(selected.userData.buzala.id);
    }
  } else if (key === ' ') {
    event.preventDefault();
    app.togglePlay();
  }
});

/* ------------------------------------------------------------------ *
 *  Frame loop
 * ------------------------------------------------------------------ */

let fpsClock = 0;

vp.onFrame.push((dt) => {
  world.updateMixers(dt);

  if (app.env.autoCycle) {
    const speed = Number.isFinite(app.env.cycleSpeed) ? app.env.cycleSpeed : 0;
    app.env.time = (((app.env.time + dt * speed) % 24) + 24) % 24;
    vp.setEnvironment(app.env);
    if (ui) ui.syncTime(app.env.time);
  }

  if (play && play.active) play.update(dt);

  selHelper.visible = !!selected && !(play && play.active);

  fpsClock += dt;
  if (fpsClock > 0.5) {
    fpsClock = 0;
    ui.setFps(vp.stats.fps);
  }
});

/* ------------------------------------------------------------------ *
 *  Boot
 * ------------------------------------------------------------------ */

async function restoreSession() {
  let raw = null;
  try {
    raw = localStorage.getItem(AUTOSAVE_KEY);
  } catch (err) {
    raw = null;
  }
  if (!raw) return false;

  try {
    const data = JSON.parse(raw);
    await io.deserialize(ctx(), data);
    if (data.name) ui.setProjectName(data.name);
    afterWorldChange();
    ui.toast('Restored your last session');
    return true;
  } catch (err) {
    console.warn('Autosave could not be restored', err);
    return false;
  }
}

async function boot() {
  play = new PlayMode({
    scene: vp.scene,
    camera: vp.camera,
    renderer: vp.renderer,
    controls: vp.controls,
    terrain,
    worldGroup,
    onChange: (state) => {
      if (!ui) return;
      ui.setPlaying(!!state.playing);
      statusNow();
      updateGizmo();
      selHelper.visible = false;
    },
    onStats: (stats) => {
      if (ui) ui.setPlayStats(stats);
    },
  });

  ui = new UI(app);
  ui.init();
  ui.bind();

  ui.syncTerrain(terrain);
  ui.syncTool(app.tool);
  ui.syncPlacement(null);
  ui.syncSculpt(false, app.sculptMode);
  ui.syncEnvironment(app.env);
  ui.refreshAssets();
  ui.refreshOutliner(worldObjects(), null);
  ui.renderInspector(null);

  vp.setEnvironment(app.env);
  statusNow();

  const restored = await restoreSession();
  if (!restored) {
    seedDemoWorld();
    ui.refreshOutliner(worldObjects(), null);
  }

  ready = true;
  scheduleAutosave();
}

boot();

/* ------------------------------------------------------------------ *
 *  Context menu guard
 * ------------------------------------------------------------------ */

window.addEventListener('contextmenu', (event) => {
  if (event.target === vp.domElement) event.preventDefault();
});
