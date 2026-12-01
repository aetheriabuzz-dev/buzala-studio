import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { assets, addAsset, serializeObject, deserializeObject, disposeObject } from './world.js';

export const PROJECT_FORMAT = 'buzala-world';
export const PROJECT_VERSION = 1;

/* ------------------------------------------------------------------ *
 *  base64 helpers
 * ------------------------------------------------------------------ */

export function toBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function fromBase64(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

/* ------------------------------------------------------------------ *
 *  Project (de)serialization
 * ------------------------------------------------------------------ */

export function serialize(ctx) {
  const { terrain, worldGroup } = ctx;

  const objects = [];
  for (const child of worldGroup.children) {
    if (child.userData.buzala) objects.push(serializeObject(child));
  }

  return {
    format: PROJECT_FORMAT,
    version: PROJECT_VERSION,
    name: ctx.getProjectName ? ctx.getProjectName() : 'Untitled World',
    savedAt: new Date().toISOString(),
    environment: ctx.getEnvironment ? ctx.getEnvironment() : {},
    terrain: {
      size: terrain.size,
      segments: terrain.segments,
      amplitude: terrain.amplitude,
      seed: terrain.seed,
      // three decimals is plenty and keeps the file small
      heights: Array.from(terrain.heights, (v) => Math.round(v * 1000) / 1000),
    },
    assets: Array.from(assets.values()).map((asset) => ({
      id: asset.id,
      name: asset.name,
      data: toBase64(asset.buffer),
    })),
    objects,
  };
}

export async function deserialize(ctx, data) {
  if (!data || data.format !== PROJECT_FORMAT) {
    throw new Error('That file is not a Buzala world.');
  }

  const { terrain, worldGroup } = ctx;

  if (data.environment && ctx.setEnvironment) ctx.setEnvironment(data.environment);

  // Assets first: objects reference them by id.
  assets.clear();
  for (const entry of data.assets || []) {
    try {
      await addAsset(fromBase64(entry.data), entry.name, entry.id);
    } catch (err) {
      console.warn('Could not restore asset', entry.name, err);
    }
  }

  if (data.terrain) terrain.setHeights(data.terrain.heights, data.terrain);

  for (const child of [...worldGroup.children]) {
    if (child.userData.buzala) disposeObject(child);
  }

  for (const entry of data.objects || []) {
    try {
      const object = await deserializeObject(entry);
      worldGroup.add(object);
    } catch (err) {
      console.warn('Could not restore object', entry, err);
    }
  }
}

/* ------------------------------------------------------------------ *
 *  Downloads
 * ------------------------------------------------------------------ */

export function downloadBlob(filename, blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function downloadJSON(filename, data) {
  downloadBlob(filename, new Blob([JSON.stringify(data)], { type: 'application/json' }));
}

export function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error || new Error('Could not read the file'));
    reader.readAsText(file);
  });
}

/* ------------------------------------------------------------------ *
 *  GLB export
 * ------------------------------------------------------------------ */

export async function exportGLB(ctx, { includeTerrain = true } = {}) {
  const { scene, worldGroup, terrain } = ctx;

  const staging = new THREE.Group();
  staging.name = 'BuzalaWorld';

  const restore = [];
  if (includeTerrain && terrain && terrain.mesh) {
    staging.add(terrain.mesh);
    restore.push([terrain.mesh, scene]);
  }
  for (const child of [...worldGroup.children]) {
    const meta = child.userData.buzala;
    if (!meta) continue;
    if (meta.type === 'spawner') continue; // editor-only marker, never part of the bake
    staging.add(child);
    restore.push([child, worldGroup]);
  }

  const exporter = new GLTFExporter();

  try {
    const result = await new Promise((resolve, reject) => {
      exporter.parse(staging, resolve, reject, { binary: true, onlyVisible: true });
    });

    if (!result) throw new Error('The exporter returned nothing.');
    return new Blob([result], { type: 'model/gltf-binary' });
  } finally {
    for (const [object, parent] of restore) parent.add(object);
  }
}

/* ------------------------------------------------------------------ *
 *  Heightmap export
 * ------------------------------------------------------------------ */

export function exportHeightmapPNG(terrain) {
  const S = terrain.segments;
  const size = S + 1;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;

  const context = canvas.getContext('2d');
  const image = context.createImageData(size, size);
  const heights = terrain.heights;

  let max = 1;
  for (let i = 0; i < heights.length; i++) if (heights[i] > max) max = heights[i];

  for (let i = 0; i < heights.length && i < size * size; i++) {
    const v = Math.round((Math.max(0, heights[i]) / max) * 255);
    image.data[i * 4 + 0] = v;
    image.data[i * 4 + 1] = v;
    image.data[i * 4 + 2] = v;
    image.data[i * 4 + 3] = 255;
  }

  context.putImageData(image, 0, 0);

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png');
  });
}
