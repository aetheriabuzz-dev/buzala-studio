import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

/**
 * The 3D viewport: renderer, scene, camera, lights, grid and the render loop.
 */
export function createViewport(container) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#8fb6e6');
  scene.fog = new THREE.Fog('#8fb6e6', 600, 2400);

  const camera = new THREE.PerspectiveCamera(52, 1, 0.5, 9000);
  camera.position.set(120, 110, 160);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  container.appendChild(renderer.domElement);

  const domElement = renderer.domElement;

  /* ---------------- lights ---------------- */

  const hemi = new THREE.HemisphereLight(0xaecbff, 0x2f2b22, 0.85);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xffeed2, 2.5);
  sun.position.set(180, 240, 140);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -320;
  sun.shadow.camera.right = 320;
  sun.shadow.camera.top = 320;
  sun.shadow.camera.bottom = -320;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 1200;
  sun.shadow.bias = -0.0009;
  sun.shadow.normalBias = 0.8;
  scene.add(sun);
  scene.add(sun.target);

  /* ---------------- grid ---------------- */

  const grid = new THREE.GridHelper(900, 90, 0x35507a, 0x22304a);
  grid.position.y = 0.06;
  grid.material.transparent = true;
  grid.material.opacity = 0.35;
  grid.material.depthWrite = false;
  scene.add(grid);

  /* ---------------- controls ---------------- */

  const controls = new OrbitControls(camera, domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = Math.PI * 0.495;
  controls.minDistance = 5;
  controls.maxDistance = 2200;
  controls.zoomSpeed = 0.9;
  controls.target.set(0, 24, 0);
  controls.mouseButtons = {
    LEFT: THREE.MOUSE.ROTATE,
    MIDDLE: THREE.MOUSE.DOLLY,
    RIGHT: THREE.MOUSE.PAN,
  };
  controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };

  /* ---------------- resize ---------------- */

  function resize() {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  }

  const observer = new ResizeObserver(resize);
  observer.observe(container);
  resize();

  /* ---------------- loop ---------------- */

  const onFrame = [];
  const stats = { fps: 0, frames: 0, elapsed: 0 };
  let lastTime = performance.now();

  renderer.setAnimationLoop((time) => {
    const raw = (time - lastTime) / 1000;
    lastTime = time;
    const dt = raw > 0 ? Math.min(raw, 0.1) : 0.016;

    if (controls.enabled) controls.update();

    for (let i = 0; i < onFrame.length; i++) {
      try {
        onFrame[i](dt, time);
      } catch (err) {
        console.error('frame callback failed', err);
      }
    }

    renderer.render(scene, camera);

    stats.frames += 1;
    stats.elapsed += dt;
    if (stats.elapsed >= 0.5) {
      stats.fps = Math.round(stats.frames / stats.elapsed);
      stats.frames = 0;
      stats.elapsed = 0;
    }
  });

  /* ---------------- environment ---------------- */

  const DAY_SKY = new THREE.Color('#8fb6e6');
  const DUSK_SKY = new THREE.Color('#e8834f');
  const NIGHT_SKY = new THREE.Color('#070c1a');
  const SUN_HIGH = new THREE.Color('#fff3dc');
  const SUN_LOW = new THREE.Color('#ff9a4d');
  const HEMI_DAY = new THREE.Color('#aecbff');
  const HEMI_NIGHT = new THREE.Color('#16213f');
  const GROUND_DAY = new THREE.Color('#2f2b22');
  const GROUND_NIGHT = new THREE.Color('#0a0d16');

  const skyColor = new THREE.Color();
  const sunColor = new THREE.Color();
  const hemiColor = new THREE.Color();
  const groundColor = new THREE.Color();
  const userDay = new THREE.Color();

  const stars = createStars();
  scene.add(stars);

  function createStars() {
    const count = 1500;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const u = Math.random() * Math.PI * 2;
      const v = Math.random() * 0.62 + 0.06;
      const phi = Math.acos(1 - v);
      const r = 3000;
      positions[i * 3 + 0] = Math.sin(phi) * Math.cos(u) * r;
      positions[i * 3 + 1] = Math.cos(phi) * r;
      positions[i * 3 + 2] = Math.sin(phi) * Math.sin(u) * r;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const material = new THREE.PointsMaterial({
      color: 0xffffff,
      size: 2,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      fog: false,
    });
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    return points;
  }

  const tmp = new THREE.Vector3();

  function setEnvironment(env) {
    const rawTime = Number.isFinite(env.time) ? env.time : 12;
    const time = ((rawTime % 24) + 24) % 24;

    // The sun rises at 06:00, is overhead at 12:00 and sets at 18:00.
    const phi = ((time - 6) / 24) * Math.PI * 2;
    const height = Math.sin(phi);
    const side = Math.cos(phi);
    const radius = 620;

    tmp.set(side * radius, height * radius, radius * 0.32);
    sun.position.copy(tmp);
    sun.target.position.set(0, 0, 0);
    sun.target.updateMatrixWorld();

    const day = THREE.MathUtils.smoothstep(height, 0.02, 0.42);
    const night = 1 - THREE.MathUtils.smoothstep(height, -0.24, 0.06);
    const dusk = Math.max(0, 1 - Math.abs(height) / 0.34);

    userDay.set(env.sky || '#8fb6e6');
    skyColor.copy(NIGHT_SKY).lerp(DUSK_SKY, dusk).lerp(userDay, day);

    scene.background.copy(skyColor);
    if (scene.fog) scene.fog.color.copy(skyColor);

    const haze = THREE.MathUtils.clamp(env.fog ?? 0.35, 0, 1);
    if (scene.fog) {
      scene.fog.near = THREE.MathUtils.lerp(1400, 70, haze);
      scene.fog.far = THREE.MathUtils.lerp(4200, 520, haze);
    }

    sunColor.copy(SUN_LOW).lerp(SUN_HIGH, THREE.MathUtils.smoothstep(height, 0.02, 0.5));
    sun.color.copy(sunColor);
    sun.intensity = 2.6 * THREE.MathUtils.smoothstep(height, -0.06, 0.28);

    const ambient = THREE.MathUtils.clamp(env.ambient ?? 0.85, 0, 2.5);
    hemi.intensity = ambient * (0.22 + 0.78 * THREE.MathUtils.smoothstep(height, -0.2, 0.3));
    hemi.color.copy(hemiColor.copy(HEMI_NIGHT).lerp(HEMI_DAY, day));
    hemi.groundColor.copy(groundColor.copy(GROUND_NIGHT).lerp(GROUND_DAY, day));

    stars.material.opacity = night * 0.9;
    stars.visible = stars.material.opacity > 0.01;

    sun.castShadow = env.shadows !== false && sun.intensity > 0.05;
    grid.visible = env.grid !== false;
    grid.material.opacity = 0.35 * (0.25 + 0.75 * day);
  }

  return {
    scene,
    camera,
    renderer,
    domElement,
    controls,
    sun,
    hemi,
    grid,
    stats,
    onFrame,
    setEnvironment,
    resize,
  };
}
