import * as THREE from 'three';
import { NpcSystem } from './npc.js';

const UP = new THREE.Vector3(0, 1, 0);

/**
 * Third-person play-test: walk the terrain, jump onto props, shoot at things.
 * Deliberately physics-lite — terrain height sampling plus axis-aligned boxes.
 */
export class PlayMode {
  constructor(deps) {
    this.scene = deps.scene;
    this.camera = deps.camera;
    this.renderer = deps.renderer;
    this.controls = deps.controls;
    this.terrain = deps.terrain;
    this.worldGroup = deps.worldGroup;
    this.onChange = deps.onChange || (() => {});
    this.onStats = deps.onStats || (() => {});

    this.active = false;
    this.keys = new Set();
    this.colliders = [];
    this.effects = [];
    this.hits = 0;
    this.speed = 0;
    this.cameraBackup = null;
    this.avatar = null;
    this.npcSystem = new NpcSystem();

    this.player = {
      pos: new THREE.Vector3(0, 10, 0),
      vel: new THREE.Vector3(),
      yaw: Math.PI * 0.25,
      pitch: -0.1,
      onGround: false,
      height: 1.75,
      radius: 0.45,
    };

    this.forward = new THREE.Vector3();
    this.right = new THREE.Vector3();
    this.wish = new THREE.Vector3();
    this.lookDir = new THREE.Vector3();
    this.camTarget = new THREE.Vector3();

    this.touchMove = new THREE.Vector2();
    this.touchLookId = null;
    this.touchLookLast = new THREE.Vector2();
    this.jumpRequested = false;

    this.bind();
  }

  /* ---------------- lifecycle ---------------- */

  enter() {
    if (this.active) return;
    this.active = true;
    this.hits = 0;

    this.cameraBackup = {
      position: this.camera.position.clone(),
      quaternion: this.camera.quaternion.clone(),
      target: this.controls.target.clone(),
    };

    this.controls.enabled = false;
    this.collectColliders();
    this.spawnPlayer();
    this.resetTouch();

    this.scene.add(this.npcSystem.group);
    this.npcSystem
      .populate(this.worldGroup.children, {
        terrain: this.terrain,
        alive: () => this.active,
      })
      .catch((err) => console.warn('Spawners could not populate', err));

    this.avatar = this.buildAvatar();
    this.scene.add(this.avatar);
    this.syncAvatar();

    this.renderer.domElement.style.cursor = 'crosshair';
    this.updateCamera();

    const request = this.renderer.domElement.requestPointerLock;
    if (typeof request === 'function') {
      try {
        const result = request.call(this.renderer.domElement);
        if (result && typeof result.catch === 'function') result.catch(() => {});
      } catch (err) {
        /* pointer lock unavailable (iframe permissions) — mouse movement still works */
      }
    }

    this.onChange({ playing: true });
  }

  exit() {
    if (!this.active) return;
    this.active = false;

    this.clearEffects();
    this.resetTouch();

    this.npcSystem.clear();
    this.scene.remove(this.npcSystem.group);

    if (this.avatar) {
      this.scene.remove(this.avatar);
      this.avatar = null;
    }

    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock();
    }

    if (this.cameraBackup) {
      this.camera.position.copy(this.cameraBackup.position);
      this.camera.quaternion.copy(this.cameraBackup.quaternion);
      this.controls.target.copy(this.cameraBackup.target);
    }

    this.controls.enabled = true;
    this.renderer.domElement.style.cursor = '';
    this.onChange({ playing: false });
  }

  toggle() {
    if (this.active) this.exit();
    else this.enter();
  }

  /* ---------------- world queries ---------------- */

  collectColliders() {
    this.colliders = [];
    const box = new THREE.Box3();
    for (const child of this.worldGroup.children) {
      const meta = child.userData.buzala;
      if (!meta || meta.collider === false || !child.visible) continue;
      box.setFromObject(child);
      if (!box.isEmpty()) this.colliders.push(box.clone());
    }
  }

  spawnPlayer() {
    const p = this.player;
    const START_YAW = Math.PI * 0.25;
    const CAM_DIST = 6.2;

    // Search outward for a spot with room around both the player and the camera.
    const candidates = [{ x: 0, z: 0 }];
    for (let ring = 1; ring <= 5; ring++) {
      const radius = ring * 7;
      for (let i = 0; i < 8; i++) {
        const angle = (i / 8) * Math.PI * 2 + ring * 0.4;
        candidates.push({ x: Math.cos(angle) * radius, z: Math.sin(angle) * radius });
      }
    }

    const camOffsetX = Math.sin(START_YAW) * CAM_DIST;
    const camOffsetZ = Math.cos(START_YAW) * CAM_DIST;

    let best = candidates[0];
    let bestScore = -Infinity;

    for (const spot of candidates) {
      const ground = this.terrain.heightAt(spot.x, spot.z);
      const clear = Math.min(
        this.clearanceAt(spot.x, spot.z, ground),
        this.clearanceAt(spot.x + camOffsetX, spot.z + camOffsetZ, ground) * 0.85
      );
      const score = Math.min(clear, 18) - Math.hypot(spot.x, spot.z) * 0.12;
      if (score > bestScore) {
        bestScore = score;
        best = spot;
      }
    }

    let y = this.terrain.heightAt(best.x, best.z) + 2.5;
    for (const b of this.colliders) {
      if (best.x > b.min.x - 0.6 && best.x < b.max.x + 0.6 && best.z > b.min.z - 0.6 && best.z < b.max.z + 0.6) {
        y = Math.max(y, b.max.y + 0.6);
      }
    }

    p.pos.set(best.x, y, best.z);
    p.vel.set(0, 0, 0);
    p.yaw = START_YAW;
    p.pitch = -0.1;
    p.onGround = false;
  }

  /** Horizontal distance from a point to the nearest prop tall enough to block a walker. */
  clearanceAt(x, z, feetY) {
    let best = 24;
    for (const b of this.colliders) {
      if (b.max.y < feetY + 0.8) continue;
      if (b.min.y > feetY + 2.2) continue;
      const dx = Math.max(b.min.x - x, 0, x - b.max.x);
      const dz = Math.max(b.min.z - z, 0, z - b.max.z);
      best = Math.min(best, Math.hypot(dx, dz));
    }
    return best;
  }

  groundHeight(pos) {
    let ground = this.terrain.heightAt(pos.x, pos.z);
    const step = 0.7;
    for (const b of this.colliders) {
      if (b.max.y > pos.y + step) continue;
      if (b.max.y < ground) continue;
      if (pos.x < b.min.x - 0.3 || pos.x > b.max.x + 0.3) continue;
      if (pos.z < b.min.z - 0.3 || pos.z > b.max.z + 0.3) continue;
      ground = b.max.y;
    }
    return ground;
  }

  resolveHorizontal(pos) {
    const r = this.player.radius;
    const step = 0.7;
    const feet = pos.y;
    const head = pos.y + this.player.height;

    for (const b of this.colliders) {
      if (b.max.y <= feet + step) continue;   // low enough to walk onto
      if (b.min.y >= head) continue;          // above the player's head

      const cx = THREE.MathUtils.clamp(pos.x, b.min.x, b.max.x);
      const cz = THREE.MathUtils.clamp(pos.z, b.min.z, b.max.z);
      const dx = pos.x - cx;
      const dz = pos.z - cz;
      const d2 = dx * dx + dz * dz;

      if (d2 > r * r) continue;

      if (d2 > 1e-6) {
        const d = Math.sqrt(d2);
        pos.x = cx + (dx / d) * r;
        pos.z = cz + (dz / d) * r;
      } else {
        // centre is inside the box: push out through the nearest face
        const toMinX = pos.x - b.min.x;
        const toMaxX = b.max.x - pos.x;
        const toMinZ = pos.z - b.min.z;
        const toMaxZ = b.max.z - pos.z;
        const m = Math.min(toMinX, toMaxX, toMinZ, toMaxZ);
        if (m === toMinX) pos.x = b.min.x - r;
        else if (m === toMaxX) pos.x = b.max.x + r;
        else if (m === toMinZ) pos.z = b.min.z - r;
        else pos.z = b.max.z + r;
      }
    }
  }

  /* ---------------- simulation ---------------- */

  update(dt) {
    if (!this.active) return;

    const p = this.player;

    let ix = 0;
    let iz = 0;
    if (this.keys.has('w')) iz += 1;
    if (this.keys.has('s')) iz -= 1;
    if (this.keys.has('a')) ix -= 1;
    if (this.keys.has('d')) ix += 1;

    // virtual stick overrides the keys when it is being pushed
    if (this.touchMove.lengthSq() > 0.01) {
      ix = this.touchMove.x;
      iz = -this.touchMove.y;
    }

    const length = Math.hypot(ix, iz);
    const analog = Math.min(length, 1);
    const speed = this.keys.has('shift') ? 17 : 8.5;

    this.forward.set(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
    this.right.set(Math.cos(p.yaw), 0, -Math.sin(p.yaw));

    this.wish.set(0, 0, 0);
    if (length > 0) {
      this.wish
        .addScaledVector(this.forward, iz / length)
        .addScaledVector(this.right, ix / length)
        .normalize();

      p.pos.x += this.wish.x * speed * analog * dt;
      p.pos.z += this.wish.z * speed * analog * dt;
    }
    this.speed = length > 0 ? speed * analog : 0;

    const wantsJump = this.keys.has('space') || this.jumpRequested;
    this.jumpRequested = false;

    if (wantsJump && p.onGround) {
      p.vel.y = 10;
      p.onGround = false;
    }

    p.vel.y -= 27 * dt;
    p.pos.y += p.vel.y * dt;

    this.resolveHorizontal(p.pos);

    const ground = this.groundHeight(p.pos);
    if (p.pos.y <= ground) {
      p.pos.y = ground;
      p.vel.y = 0;
      p.onGround = true;
    } else {
      p.onGround = false;
    }

    // keep the player inside the terrain square
    const limit = this.terrain.size / 2 - 2;
    p.pos.x = THREE.MathUtils.clamp(p.pos.x, -limit, limit);
    p.pos.z = THREE.MathUtils.clamp(p.pos.z, -limit, limit);

    this.npcSystem.update(dt, this.terrain, this.colliders);

    this.syncAvatar();
    this.updateCamera();
    this.updateEffects(dt);

    this.onStats({ hits: this.hits, speed: this.speed, npcs: this.npcSystem.count });
  }

  syncAvatar() {
    if (!this.avatar) return;
    const p = this.player;
    this.avatar.position.copy(p.pos);
    this.avatar.rotation.y = p.yaw;
  }

  updateCamera() {
    const p = this.player;
    this.camTarget.set(p.pos.x, p.pos.y + 1.55, p.pos.z);

    const cp = Math.cos(p.pitch);
    const sp = Math.sin(p.pitch);
    this.lookDir.set(-Math.sin(p.yaw) * cp, sp, -Math.cos(p.yaw) * cp);

    const distance = 6.2;
    const camPos = this.camTarget.clone().addScaledVector(this.lookDir, -distance);

    const floor = this.terrain.heightAt(camPos.x, camPos.z) + 1.3;
    if (camPos.y < floor) camPos.y = floor;

    this.camera.position.copy(camPos);
    this.camera.lookAt(this.camTarget);
  }

  /* ---------------- shooting ---------------- */

  shoot() {
    if (!this.active) return;

    this.camera.getWorldDirection(this.lookDir);
    const raycaster = new THREE.Raycaster(
      this.camera.position.clone(),
      this.lookDir.clone().normalize(),
      0.2,
      4000
    );

    const targets = [this.terrain.mesh, this.worldGroup, this.npcSystem.group];
    const hits = raycaster.intersectObjects(targets, true);

    if (hits.length > 0) {
      this.spawnImpact(hits[0].point);
      this.npcSystem.fleeFrom(hits[0].point);
      this.hits += 1;
      this.onStats({ hits: this.hits, speed: this.speed, npcs: this.npcSystem.count });
    }
  }

  spawnImpact(point) {
    const material = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    });
    const spark = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), material);
    spark.position.copy(point);
    this.scene.add(spark);
    this.effects.push({ mesh: spark, life: 0 });
  }

  updateEffects(dt) {
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const fx = this.effects[i];
      fx.life += dt;
      const t = fx.life / 0.4;
      if (t >= 1) {
        this.scene.remove(fx.mesh);
        fx.mesh.geometry.dispose();
        fx.mesh.material.dispose();
        this.effects.splice(i, 1);
        continue;
      }
      const s = 1 + t * 4;
      fx.mesh.scale.setScalar(s);
      fx.mesh.material.opacity = 0.95 * (1 - t);
    }
  }

  clearEffects() {
    for (const fx of this.effects) {
      this.scene.remove(fx.mesh);
      fx.mesh.geometry.dispose();
      fx.mesh.material.dispose();
    }
    this.effects.length = 0;
  }

  /* ---------------- avatar ---------------- */

  buildAvatar() {
    const group = new THREE.Group();
    group.name = 'PlayerAvatar';

    const suit = new THREE.MeshStandardMaterial({ color: '#5b7cfa', roughness: 0.45, metalness: 0.25 });
    const skin = new THREE.MeshStandardMaterial({ color: '#e6c9a8', roughness: 0.7 });
    const glow = new THREE.MeshStandardMaterial({
      color: '#22d3ee',
      emissive: new THREE.Color('#22d3ee'),
      emissiveIntensity: 1.4,
      roughness: 0.3,
    });

    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.34, 0.92, 6, 14), suit);
    body.position.y = 0.95;

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.27, 18, 14), skin);
    head.position.y = 1.62;

    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.09, 0.12), glow);
    visor.position.set(0, 1.65, -0.22);

    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.5, 0.18), suit);
    pack.position.set(0, 1.1, 0.3);

    group.add(body, head, visor, pack);
    group.traverse((child) => {
      if (child.isMesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });

    return group;
  }

  /* ---------------- input ---------------- */

  bind() {
    const dom = this.renderer.domElement;

    this.onKeyDown = (event) => {
      if (!this.active) return;
      const key = event.key.toLowerCase();
      if (key === 'w' || key === 'a' || key === 's' || key === 'd' || key === ' ') event.preventDefault();
      if (key === 'w' || key === 'a' || key === 's' || key === 'd') this.keys.add(key);
      else if (key === ' ') this.keys.add('space');
      else if (key === 'shift') this.keys.add('shift');
      else if (key === 'escape') this.exit();
    };

    this.onKeyUp = (event) => {
      const key = event.key.toLowerCase();
      if (key === 'w' || key === 'a' || key === 's' || key === 'd') this.keys.delete(key);
      else if (key === ' ') this.keys.delete('space');
      else if (key === 'shift') this.keys.delete('shift');
    };

    this.onMouseMove = (event) => {
      if (!this.active) return;
      const p = this.player;
      const mx = event.movementX || 0;
      const my = event.movementY || 0;
      p.yaw -= mx * 0.0024;
      p.pitch = THREE.MathUtils.clamp(p.pitch - my * 0.0022, -1.15, 0.95);
    };

    this.onMouseDown = (event) => {
      if (!this.active) return;
      if (event.button !== 0) return;
      this.shoot();
    };

    this.onContextMenu = (event) => {
      if (this.active) event.preventDefault();
    };

    this.onBlur = () => this.keys.clear();

    this.onPointerDown = (event) => {
      if (!this.active || event.pointerType !== 'touch') return;
      if (this.touchLookId !== null) return;
      this.touchLookId = event.pointerId;
      this.touchLookLast.set(event.clientX, event.clientY);
    };

    this.onPointerMove = (event) => {
      if (!this.active || event.pointerId !== this.touchLookId) return;
      const dx = event.clientX - this.touchLookLast.x;
      const dy = event.clientY - this.touchLookLast.y;
      this.touchLookLast.set(event.clientX, event.clientY);
      const p = this.player;
      p.yaw -= dx * 0.006;
      p.pitch = THREE.MathUtils.clamp(p.pitch - dy * 0.005, -1.15, 0.95);
    };

    this.onPointerUp = (event) => {
      if (event.pointerId === this.touchLookId) this.touchLookId = null;
    };

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    dom.addEventListener('mousemove', this.onMouseMove);
    dom.addEventListener('mousedown', this.onMouseDown);
    dom.addEventListener('contextmenu', this.onContextMenu);
    dom.addEventListener('pointerdown', this.onPointerDown);
    dom.addEventListener('pointermove', this.onPointerMove);
    dom.addEventListener('pointerup', this.onPointerUp);
    dom.addEventListener('pointercancel', this.onPointerUp);

    this.bindTouch();
  }

  /** On-screen stick and buttons, shown by CSS on coarse-pointer devices. */
  bindTouch() {
    const stick = document.getElementById('stick');
    const knob = document.getElementById('stick-knob');
    const jump = document.getElementById('btn-jump');
    const fire = document.getElementById('btn-fire');
    if (!stick || !knob) return;

    const RADIUS = 46;
    let stickId = null;

    const move = (event) => {
      const rect = stick.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = event.clientX - cx;
      const dy = event.clientY - cy;
      const len = Math.hypot(dx, dy) || 1;
      const clamped = Math.min(len, RADIUS);
      const nx = (dx / len) * (clamped / RADIUS);
      const ny = (dy / len) * (clamped / RADIUS);
      this.touchMove.set(nx, ny);
      knob.style.transform = `translate(calc(-50% + ${nx * RADIUS}px), calc(-50% + ${ny * RADIUS}px))`;
    };

    stick.addEventListener('pointerdown', (event) => {
      if (!this.active) return;
      event.preventDefault();
      stickId = event.pointerId;
      try { stick.setPointerCapture(event.pointerId); } catch (err) { /* ignore */ }
      move(event);
    });

    stick.addEventListener('pointermove', (event) => {
      if (event.pointerId !== stickId) return;
      move(event);
    });

    const release = (event) => {
      if (event.pointerId !== stickId) return;
      stickId = null;
      this.touchMove.set(0, 0);
      knob.style.transform = 'translate(-50%, -50%)';
    };
    stick.addEventListener('pointerup', release);
    stick.addEventListener('pointercancel', release);

    if (jump) {
      jump.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        if (this.active) this.jumpRequested = true;
      });
    }
    if (fire) {
      fire.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        if (this.active) this.shoot();
      });
    }
  }

  resetTouch() {
    this.touchMove.set(0, 0);
    this.touchLookId = null;
    this.jumpRequested = false;
    const knob = document.getElementById('stick-knob');
    if (knob) knob.style.transform = 'translate(-50%, -50%)';
  }

  dispose() {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    const dom = this.renderer.domElement;
    dom.removeEventListener('mousemove', this.onMouseMove);
    dom.removeEventListener('mousedown', this.onMouseDown);
    dom.removeEventListener('contextmenu', this.onContextMenu);
    dom.removeEventListener('pointerdown', this.onPointerDown);
    dom.removeEventListener('pointermove', this.onPointerMove);
    dom.removeEventListener('pointerup', this.onPointerUp);
    dom.removeEventListener('pointercancel', this.onPointerUp);
  }
}
