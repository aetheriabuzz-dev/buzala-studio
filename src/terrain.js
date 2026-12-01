import * as THREE from 'three';

const { clamp, lerp } = THREE.MathUtils;

/* ------------------------------------------------------------------ *
 *  Deterministic noise
 * ------------------------------------------------------------------ */

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), 1 | t);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createNoise(seed) {
  const rand = mulberry32(seed);
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const t = p[i];
    p[i] = p[j];
    p[j] = t;
  }
  const perm = new Uint8Array(512);
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];

  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const grad = (hash, x, y) => {
    switch (hash & 3) {
      case 0: return x + y;
      case 1: return -x + y;
      case 2: return x - y;
      default: return -x - y;
    }
  };

  return function noise2(x, y) {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const X = xi & 255;
    const Y = yi & 255;
    const u = fade(xf);
    const v = fade(yf);
    const aa = perm[perm[X] + Y];
    const ab = perm[perm[X] + Y + 1];
    const ba = perm[perm[X + 1] + Y];
    const bb = perm[perm[X + 1] + Y + 1];
    const x1 = lerp(grad(aa, xf, yf), grad(ba, xf - 1, yf), u);
    const x2 = lerp(grad(ab, xf, yf - 1), grad(bb, xf - 1, yf - 1), u);
    return lerp(x1, x2, v);
  };
}

function fbm(noise, x, y, octaves = 5, lacunarity = 2, gain = 0.5) {
  let amp = 1;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += noise(x * freq, y * freq) * amp;
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return sum / (norm || 1);
}

/* ------------------------------------------------------------------ *
 *  Palette
 * ------------------------------------------------------------------ */

const C_SAND = new THREE.Color('#c9b98d');
const C_GRASS = new THREE.Color('#4b7a3a');
const C_GRASS_HI = new THREE.Color('#6f9450');
const C_ROCK = new THREE.Color('#6f747b');
const C_ROCK_LO = new THREE.Color('#464b52');
const C_SNOW = new THREE.Color('#eef4fd');

/* ------------------------------------------------------------------ *
 *  Terrain
 * ------------------------------------------------------------------ */

export class Terrain {
  constructor(options = {}) {
    this.size = options.size ?? 420;
    this.segments = options.segments ?? 160;
    this.amplitude = options.amplitude ?? 42;
    this.seed = options.seed ?? 8137;
    this.maxHeight = this.amplitude;

    const count = (this.segments + 1) * (this.segments + 1);
    this.heights = new Float32Array(count);

    this.geometry = this.buildGeometry();
    this.material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.96,
      metalness: 0.02,
    });

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'Terrain';
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = false;
    this.mesh.userData.isTerrain = true;

    this.generate();
  }

  /* ---------------- geometry ---------------- */

  buildGeometry() {
    const S = this.segments;
    const rows = S + 1;
    const count = rows * rows;
    const half = this.size / 2;

    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const uvs = new Float32Array(count * 2);
    const indices = new Uint32Array(S * S * 6);

    for (let iz = 0; iz < rows; iz++) {
      for (let ix = 0; ix < rows; ix++) {
        const i = iz * rows + ix;
        positions[i * 3 + 0] = -half + (ix / S) * this.size;
        positions[i * 3 + 1] = 0;
        positions[i * 3 + 2] = -half + (iz / S) * this.size;
        uvs[i * 2 + 0] = ix / S;
        uvs[i * 2 + 1] = iz / S;
        colors[i * 3 + 0] = 1;
        colors[i * 3 + 1] = 1;
        colors[i * 3 + 2] = 1;
      }
    }

    let o = 0;
    for (let iz = 0; iz < S; iz++) {
      for (let ix = 0; ix < S; ix++) {
        const a = iz * rows + ix;
        const b = a + 1;
        const c = a + rows;
        const d = c + 1;
        indices[o++] = a; indices[o++] = c; indices[o++] = d;
        indices[o++] = a; indices[o++] = d; indices[o++] = b;
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    return geo;
  }

  /* ---------------- generation ---------------- */

  generate(seed = this.seed) {
    this.seed = (seed >>> 0) || 1;
    const noise = createNoise(this.seed);
    const S = this.segments;
    const rows = S + 1;
    const half = this.size / 2;
    const freq = 1 / 115;
    const h = this.heights;
    let max = 0;

    for (let iz = 0; iz < rows; iz++) {
      for (let ix = 0; ix < rows; ix++) {
        const x = -half + (ix / S) * this.size;
        const z = -half + (iz / S) * this.size;

        const base = fbm(noise, x * freq, z * freq, 5) * 0.5 + 0.5;
        const ridge = 1 - Math.abs(fbm(noise, x * freq * 2.6 + 31.7, z * freq * 2.6 - 12.3, 4));
        let value = base * 0.74 + Math.pow(clamp(ridge, 0, 1), 2.1) * 0.42;

        const edge = Math.max(Math.abs(x), Math.abs(z)) / half;
        value *= 1 - Math.pow(clamp(edge, 0, 1), 3) * 0.82;

        const i = iz * rows + ix;
        h[i] = clamp(value, 0, 1.15) * this.amplitude;
        if (h[i] > max) max = h[i];
      }
    }

    this.maxHeight = Math.max(max, 1);
    this.applyHeights();
  }

  /* ---------------- heights -> buffers ---------------- */

  applyHeights() {
    const S = this.segments;
    const rows = S + 1;
    const h = this.heights;

    const pos = this.geometry.getAttribute('position');
    const posArr = pos.array;
    for (let i = 0; i < h.length; i++) posArr[i * 3 + 1] = h[i];
    pos.needsUpdate = true;

    this.geometry.computeVertexNormals();

    const nrm = this.geometry.getAttribute('normal').array;
    const col = this.geometry.getAttribute('color');
    const colArr = col.array;
    const maxH = Math.max(this.maxHeight, 1);
    const c = new THREE.Color();

    for (let i = 0; i < h.length; i++) {
      const y = h[i];
      const ny = nrm[i * 3 + 1];
      const t = clamp(y / maxH, 0, 1);

      if (y < 1.1) {
        c.copy(C_SAND);
      } else if (t < 0.2) {
        c.copy(C_SAND).lerp(C_GRASS, clamp((t - 0.02) / 0.18, 0, 1));
      } else if (t < 0.62) {
        c.copy(C_GRASS).lerp(C_GRASS_HI, (t - 0.2) / 0.42);
      } else if (t < 0.86) {
        c.copy(C_GRASS_HI).lerp(C_ROCK, (t - 0.62) / 0.24);
      } else {
        c.copy(C_ROCK).lerp(C_SNOW, clamp((t - 0.86) / 0.14, 0, 1));
      }

      const steep = clamp((0.88 - ny) / 0.55, 0, 1);
      if (steep > 0.01) c.lerp(C_ROCK_LO, steep * 0.7);

      // subtle per-vertex grain so large flat areas are not perfectly uniform
      const n = ((i * 9301 + 49297) % 233280) / 233280;
      const grain = 0.93 + n * 0.14;

      colArr[i * 3 + 0] = c.r * grain;
      colArr[i * 3 + 1] = c.g * grain;
      colArr[i * 3 + 2] = c.b * grain;
    }
    col.needsUpdate = true;

    this.geometry.computeBoundingSphere();
  }

  /* ---------------- sampling ---------------- */

  heightAt(x, z) {
    const S = this.segments;
    const rows = S + 1;
    const half = this.size / 2;
    const u = clamp((x + half) / this.size, 0, 1) * S;
    const v = clamp((z + half) / this.size, 0, 1) * S;

    const x0 = Math.floor(u);
    const z0 = Math.floor(v);
    const x1 = Math.min(x0 + 1, S);
    const z1 = Math.min(z0 + 1, S);
    const fx = u - x0;
    const fz = v - z0;

    const h = this.heights;
    const a = h[z0 * rows + x0] * (1 - fx) + h[z0 * rows + x1] * fx;
    const b = h[z1 * rows + x0] * (1 - fx) + h[z1 * rows + x1] * fx;
    return a * (1 - fz) + b * fz;
  }

  /* ---------------- sculpting ---------------- */

  sculpt(x, z, { mode = 'raise', radius = 20, strength = 1.2 } = {}) {
    const S = this.segments;
    const rows = S + 1;
    const half = this.size / 2;
    const cell = this.size / S;

    const cu = (x + half) / cell;
    const cv = (z + half) / cell;
    const cr = Math.max(0.75, radius / cell);

    const x0 = Math.max(0, Math.floor(cu - cr));
    const x1 = Math.min(S, Math.ceil(cu + cr));
    const z0 = Math.max(0, Math.floor(cv - cr));
    const z1 = Math.min(S, Math.ceil(cv + cr));

    const h = this.heights;
    const source = mode === 'smooth' ? h.slice() : h;
    const target = h[Math.round(clamp(cv, 0, S)) * rows + Math.round(clamp(cu, 0, S))] || 0;

    for (let iz = z0; iz <= z1; iz++) {
      for (let ix = x0; ix <= x1; ix++) {
        const dx = ix - cu;
        const dz = iz - cv;
        const d = Math.sqrt(dx * dx + dz * dz) / cr;
        if (d >= 1) continue;

        const w = Math.pow(1 - d * d, 2);
        const i = iz * rows + ix;

        if (mode === 'raise') {
          h[i] += strength * w * cell * 0.16;
        } else if (mode === 'lower') {
          h[i] -= strength * w * cell * 0.16;
        } else if (mode === 'smooth') {
          const l = ix > 0 ? source[i - 1] : source[i];
          const r = ix < S ? source[i + 1] : source[i];
          const u2 = iz > 0 ? source[i - rows] : source[i];
          const d2 = iz < S ? source[i + rows] : source[i];
          const avg = (l + r + u2 + d2) * 0.25;
          h[i] += (avg - h[i]) * clamp(w * 0.85, 0, 1);
        } else if (mode === 'flatten') {
          h[i] += (target - h[i]) * clamp(w * 0.3, 0, 1);
        }
      }
    }

    let max = 0;
    for (let i = 0; i < h.length; i++) if (h[i] > max) max = h[i];
    this.maxHeight = Math.max(max, 1);

    this.applyHeights();
  }

  /* ---------------- config ---------------- */

  setConfig({ size, segments, amplitude } = {}) {
    const nextSize = Number.isFinite(size) ? clamp(size, 80, 2000) : this.size;
    const nextSegments = Number.isFinite(segments) ? Math.round(clamp(segments, 32, 256)) : this.segments;
    const nextAmplitude = Number.isFinite(amplitude) ? clamp(amplitude, 4, 220) : this.amplitude;

    const rebuild = nextSize !== this.size || nextSegments !== this.segments;

    this.size = nextSize;
    this.segments = nextSegments;
    this.amplitude = nextAmplitude;

    if (rebuild) {
      this.geometry.dispose();
      this.geometry = this.buildGeometry();
      this.mesh.geometry = this.geometry;
      this.heights = new Float32Array((this.segments + 1) * (this.segments + 1));
    }

    this.generate(this.seed);
  }

  /** Restore a saved heightfield (used when loading a .buzala project). */
  setHeights(heights, config = {}) {
    const size = Number.isFinite(config.size) ? clamp(config.size, 80, 2000) : this.size;
    const segments = Number.isFinite(config.segments) ? Math.round(clamp(config.segments, 32, 256)) : this.segments;
    const rebuild = size !== this.size || segments !== this.segments;

    this.size = size;
    this.segments = segments;
    if (Number.isFinite(config.amplitude)) this.amplitude = clamp(config.amplitude, 4, 220);
    if (Number.isFinite(config.seed)) this.seed = config.seed >>> 0;

    if (rebuild) {
      this.geometry.dispose();
      this.geometry = this.buildGeometry();
      this.mesh.geometry = this.geometry;
    }

    const expected = (this.segments + 1) * (this.segments + 1);
    if (heights && heights.length === expected) {
      this.heights = heights instanceof Float32Array ? heights : Float32Array.from(heights);
    } else {
      this.heights = new Float32Array(expected);
    }

    let max = 0;
    for (let i = 0; i < this.heights.length; i++) if (this.heights[i] > max) max = this.heights[i];
    this.maxHeight = Math.max(max, 1);

    this.applyHeights();
  }
}
