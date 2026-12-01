import * as THREE from 'three';
import { assets, getClips, normalizeSpawn, PRIMITIVE_KINDS } from './world.js';

const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c]));

const fmt = (v, digits = 2) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return '0';
  const r = Number(n.toFixed(digits));
  return String(r);
};

const fmtSize = (bytes) => {
  if (!bytes) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const formatClock = (hours) => {
  const h = Number.isFinite(hours) ? ((hours % 24) + 24) % 24 : 0;
  const hh = Math.floor(h);
  const mm = Math.floor((h - hh) * 60);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
};

export class UI {
  constructor(app) {
    this.app = app;
    this.selectedId = null;
    this.dom = {};
  }

  /** Grab every element the UI cares about. Safe to call before panels render. */
  init() {
    const q = (id) => document.getElementById(id);
    this.dom = {
      projectName: q('project-name'),
      pName: q('p-name'),
      tools: q('tools'),
      btnNew: q('btn-new'),
      btnOpen: q('btn-open'),
      btnSave: q('btn-save'),
      btnExport: q('btn-export'),
      btnExportHeightmap: q('btn-export-heightmap'),
      btnPlay: q('btn-play'),
      btnHelp: q('btn-help'),
      btnClear: q('btn-clear'),
      btnAddCentre: q('btn-add-centre'),
      btnRegenerate: q('btn-regenerate'),
      fileOpen: q('file-open'),

      leftTabs: q('left-tabs'),
      palette: q('palette'),
      optStick: q('opt-stick'),

      terrainSize: q('terrain-size'),
      terrainSegments: q('terrain-segments'),
      terrainAmplitude: q('terrain-amplitude'),
      terrainSeed: q('terrain-seed'),

      sculptModes: q('sculpt-modes'),
      sculptToggle: q('sculpt-toggle'),
      brushRadius: q('brush-radius'),
      brushRadiusVal: q('brush-radius-val'),
      brushStrength: q('brush-strength'),
      brushStrengthVal: q('brush-strength-val'),

      dropZone: q('drop-zone'),
      btnImport: q('btn-import'),
      fileImport: q('file-import'),
      assetList: q('asset-list'),
      assetCount: q('asset-count'),

      envSky: q('env-sky'),
      envTime: q('env-time'),
      envTimeVal: q('env-time-val'),
      envCycle: q('env-cycle'),
      envCycleSpeed: q('env-cyclespeed'),
      envCycleSpeedVal: q('env-cyclespeed-val'),
      envAmbient: q('env-ambient'),
      envAmbientVal: q('env-ambient-val'),
      envFog: q('env-fog'),
      envFogVal: q('env-fog-val'),
      envGrid: q('env-grid'),
      envShadows: q('env-shadows'),

      outliner: q('outliner'),
      outlinerCount: q('outliner-count'),
      inspector: q('inspector'),

      statMode: q('stat-mode'),
      statObjects: q('stat-objects'),
      statFps: q('stat-fps'),
      statHint: q('stat-hint'),

      hud: q('hud'),
      hudHits: q('hud-hits'),
      hudSpeed: q('hud-speed'),
      hudNpcs: q('hud-npcs'),
      statTime: q('stat-time'),

      toasts: q('toasts'),
      dropVeil: q('drop-veil'),

      helpModal: q('help-modal'),
      helpClose: q('help-close'),

      btnPanelLeft: q('btn-panel-left'),
      btnPanelRight: q('btn-panel-right'),
    };
  }

  bind() {
    const d = this.dom;
    const app = this.app;

    /* ---------- top bar ---------- */

    if (d.tools) {
      // Delegated on the document so the tool buttons inside the left panel work too.
      document.addEventListener('click', (event) => {
        const button = event.target.closest('[data-tool]');
        if (button) app.setTool(button.dataset.tool);
      });
    }

    if (d.btnNew) d.btnNew.addEventListener('click', () => app.newProject());
    if (d.btnSave) d.btnSave.addEventListener('click', () => app.save());
    if (d.btnExport) d.btnExport.addEventListener('click', () => app.exportGLB());
    if (d.btnExportHeightmap) d.btnExportHeightmap.addEventListener('click', () => app.exportHeightmap());
    if (d.btnPlay) d.btnPlay.addEventListener('click', () => app.togglePlay());
    if (d.btnClear) d.btnClear.addEventListener('click', () => app.clearWorld());
    if (d.btnAddCentre) d.btnAddCentre.addEventListener('click', () => app.placeAtCentre());

    /* ---------- left panel mirrors of the top bar actions ---------- */

    const pNew = document.getElementById('p-new');
    const pOpen = document.getElementById('p-open');
    const pSave = document.getElementById('p-save');
    const pExport = document.getElementById('p-export');
    if (pNew) pNew.addEventListener('click', () => app.newProject());
    if (pSave) pSave.addEventListener('click', () => app.save());
    if (pExport) pExport.addEventListener('click', () => app.exportGLB());
    if (pOpen && d.fileOpen) pOpen.addEventListener('click', () => d.fileOpen.click());

    const scrim = document.getElementById('scrim');
    if (scrim) {
      scrim.addEventListener('click', () => {
        document.body.classList.remove('panel-left-open', 'panel-right-open');
      });
    }

    if (d.btnOpen && d.fileOpen) {
      d.btnOpen.addEventListener('click', () => d.fileOpen.click());
      d.fileOpen.addEventListener('change', () => {
        const file = d.fileOpen.files && d.fileOpen.files[0];
        if (file) app.openFile(file);
        d.fileOpen.value = '';
      });
    }

    if (d.btnHelp && d.helpModal) {
      d.btnHelp.addEventListener('click', () => d.helpModal.classList.remove('hidden'));
    }
    if (d.helpClose && d.helpModal) {
      d.helpClose.addEventListener('click', () => d.helpModal.classList.add('hidden'));
      d.helpModal.addEventListener('click', (event) => {
        if (event.target === d.helpModal) d.helpModal.classList.add('hidden');
      });
    }

    if (d.btnPanelLeft) {
      d.btnPanelLeft.addEventListener('click', () => {
        document.body.classList.toggle('panel-left-open');
        document.body.classList.remove('panel-right-open');
        const panel = document.getElementById('left-panel');
        if (panel) panel.scrollTop = 0;
      });
    }
    if (d.btnPanelRight) {
      d.btnPanelRight.addEventListener('click', () => {
        document.body.classList.toggle('panel-right-open');
        document.body.classList.remove('panel-left-open');
      });
    }

    if (d.projectName && d.pName) {
      d.projectName.addEventListener('input', () => { d.pName.value = d.projectName.value; });
      d.pName.addEventListener('input', () => { d.projectName.value = d.pName.value; });
    }

    /* ---------- left tabs ---------- */

    const tabs = document.getElementById('left-tabs');
    if (tabs) {
      tabs.addEventListener('click', (event) => {
        const button = event.target.closest('[data-tab]');
        if (!button) return;
        const name = button.dataset.tab;
        tabs.querySelectorAll('[data-tab]').forEach((t) => t.classList.toggle('is-active', t === button));
        document.querySelectorAll('[data-pane]').forEach((pane) => {
          pane.classList.toggle('is-active', pane.dataset.pane === name);
        });
      });
    }

    /* ---------- palette ---------- */

    if (d.palette) {
      d.palette.addEventListener('click', (event) => {
        const button = event.target.closest('[data-kind]');
        if (!button) return;
        app.setPlacement(button.dataset.kind);
      });
    }

    /* ---------- terrain ---------- */

    const terrainInputs = [d.terrainSize, d.terrainSegments, d.terrainAmplitude];
    for (const input of terrainInputs) {
      if (!input) continue;
      input.addEventListener('change', () => {
        app.setTerrainConfig({
          size: Number(d.terrainSize.value),
          segments: Number(d.terrainSegments.value),
          amplitude: Number(d.terrainAmplitude.value),
        });
      });
    }

    if (d.btnRegenerate) {
      d.btnRegenerate.addEventListener('click', () => {
        const seed = Math.floor(Math.random() * 1e6);
        if (d.terrainSeed) d.terrainSeed.value = String(seed);
        app.regenerate(seed);
      });
    }
    if (d.terrainSeed) {
      d.terrainSeed.addEventListener('change', () => app.regenerate(Number(d.terrainSeed.value)));
    }

    /* ---------- sculpt ---------- */

    if (d.sculptModes) {
      d.sculptModes.addEventListener('click', (event) => {
        const button = event.target.closest('[data-sculpt]');
        if (button) app.setSculptMode(button.dataset.sculpt);
      });
    }
    if (d.sculptToggle) d.sculptToggle.addEventListener('click', () => app.toggleSculpt());

    if (d.brushRadius) {
      d.brushRadius.addEventListener('input', () => {
        if (d.brushRadiusVal) d.brushRadiusVal.textContent = d.brushRadius.value;
        app.setBrush({ radius: Number(d.brushRadius.value) });
      });
    }
    if (d.brushStrength) {
      d.brushStrength.addEventListener('input', () => {
        if (d.brushStrengthVal) d.brushStrengthVal.textContent = d.brushStrength.value;
        app.setBrush({ strength: Number(d.brushStrength.value) });
      });
    }

    /* ---------- assets ---------- */

    if (d.btnImport && d.fileImport) {
      d.btnImport.addEventListener('click', () => d.fileImport.click());
      d.fileImport.addEventListener('change', () => {
        if (d.fileImport.files && d.fileImport.files.length) app.importFiles(d.fileImport.files);
        d.fileImport.value = '';
      });
    }
    if (d.dropZone) {
      d.dropZone.addEventListener('dragover', (event) => {
        event.preventDefault();
        d.dropZone.classList.add('is-over');
      });
      d.dropZone.addEventListener('dragleave', () => d.dropZone.classList.remove('is-over'));
      d.dropZone.addEventListener('drop', (event) => {
        event.preventDefault();
        d.dropZone.classList.remove('is-over');
        if (event.dataTransfer && event.dataTransfer.files.length) app.importFiles(event.dataTransfer.files);
      });
    }
    if (d.assetList) {
      d.assetList.addEventListener('click', (event) => {
        const place = event.target.closest('[data-asset]');
        if (place) {
          app.placeAsset(place.dataset.asset);
          return;
        }
        const view = event.target.closest('[data-asset-view]');
        if (view) app.placeAsset(view.dataset.assetView);
      });
    }

    /* ---------- environment ---------- */

    const envBind = (input, key, label, digits) => {
      if (!input) return;
      input.addEventListener('input', () => {
        if (label) label.textContent = input.value;
        app.setEnvironment({ [key]: input.type === 'color' ? input.value : Number(input.value) });
      });
    };
    envBind(d.envSky, 'sky', null, 0);
    envBind(d.envAmbient, 'ambient', d.envAmbientVal, 2);
    envBind(d.envFog, 'fog', d.envFogVal, 2);

    if (d.envTime) {
      d.envTime.addEventListener('input', () => {
        const value = Number(d.envTime.value);
        if (d.envTimeVal) d.envTimeVal.textContent = formatClock(value);
        app.setEnvironment({ time: value });
        this.syncTime(value);
      });
    }
    if (d.envCycle) {
      d.envCycle.addEventListener('change', () => app.setEnvironment({ autoCycle: d.envCycle.checked }));
    }
    if (d.envCycleSpeed) {
      d.envCycleSpeed.addEventListener('input', () => {
        const value = Number(d.envCycleSpeed.value);
        if (d.envCycleSpeedVal) d.envCycleSpeedVal.textContent = `${value.toFixed(2)} h/s`;
        app.setEnvironment({ cycleSpeed: value });
      });
    }

    if (d.envGrid) d.envGrid.addEventListener('change', () => app.setEnvironment({ grid: d.envGrid.checked }));
    if (d.envShadows) d.envShadows.addEventListener('change', () => app.setEnvironment({ shadows: d.envShadows.checked }));

    /* ---------- outliner ---------- */

    if (d.outliner) {
      d.outliner.addEventListener('click', (event) => {
        const row = event.target.closest('[data-id]');
        if (row) app.selectById(row.dataset.id);
      });
    }

    /* ---------- inspector ---------- */

    if (d.inspector) {
      d.inspector.addEventListener('input', (event) => {
        const field = event.target.dataset.field;
        if (!field || !this.selectedId) return;
        const value = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
        this.app.setField(this.selectedId, field, value);
      });

      d.inspector.addEventListener('change', (event) => {
        const field = event.target.dataset.field;
        if (!field || !field.startsWith('spawn.')) return;
        const object = this.app.findById(this.selectedId);
        if (object) this.renderInspector(object);
      });

      d.inspector.addEventListener('click', (event) => {
        const action = event.target.closest('[data-action]');
        if (!action || !this.selectedId) return;
        const kind = action.dataset.action;
        if (kind === 'duplicate') app.duplicate(this.selectedId);
        else if (kind === 'delete') app.remove(this.selectedId);
        else if (kind === 'focus') app.focus(this.selectedId);
      });
    }

    /* ---------- drag & drop onto the viewport ---------- */

    const viewport = document.getElementById('viewport');
    if (viewport) {
      let depth = 0;
      viewport.addEventListener('dragenter', (event) => {
        event.preventDefault();
        depth += 1;
        if (d.dropVeil) d.dropVeil.classList.remove('hidden');
      });
      viewport.addEventListener('dragover', (event) => event.preventDefault());
      viewport.addEventListener('dragleave', () => {
        depth = Math.max(0, depth - 1);
        if (depth === 0 && d.dropVeil) d.dropVeil.classList.add('hidden');
      });
      viewport.addEventListener('drop', (event) => {
        event.preventDefault();
        depth = 0;
        if (d.dropVeil) d.dropVeil.classList.add('hidden');
        if (event.dataTransfer && event.dataTransfer.files.length) app.importFiles(event.dataTransfer.files);
      });
    }
  }

  setProjectName(name) {
    if (this.dom.projectName) this.dom.projectName.value = name;
    if (this.dom.pName) this.dom.pName.value = name;
  }

  /* ---------------- status + toasts ---------------- */

  setStatus(mode, hint) {
    if (this.dom.statMode && mode !== undefined) this.dom.statMode.textContent = mode;
    if (this.dom.statHint && hint !== undefined) this.dom.statHint.textContent = hint;
  }

  setFps(fps) {
    if (this.dom.statFps) this.dom.statFps.textContent = `${fps} fps`;
  }

  setPlaying(playing) {
    if (this.dom.hud) this.dom.hud.classList.toggle('hidden', !playing);
    if (this.dom.btnPlay) {
      this.dom.btnPlay.textContent = playing ? 'Stop' : 'Play';
      this.dom.btnPlay.classList.toggle('primary', !playing);
      this.dom.btnPlay.classList.toggle('danger', playing);
    }
    document.body.classList.remove('panel-left-open', 'panel-right-open');
    this.setStatus(playing ? 'Playing' : 'Editing', playing
      ? 'Esc to return to the editor'
      : 'Left-drag orbit · Scroll zoom · Right-drag pan');
  }

  setPlayStats({ hits, speed, npcs }) {
    if (this.dom.hudHits) this.dom.hudHits.textContent = String(hits ?? 0);
    if (this.dom.hudSpeed) this.dom.hudSpeed.textContent = String(Math.round(speed ?? 0));
    if (this.dom.hudNpcs) this.dom.hudNpcs.textContent = String(npcs ?? 0);
  }

  toast(message, kind = '') {
    if (!this.dom.toasts) return;
    const node = document.createElement('div');
    node.className = `toast ${kind}`.trim();
    node.textContent = message;
    this.dom.toasts.appendChild(node);
    setTimeout(() => {
      node.style.transition = 'opacity .3s, transform .3s';
      node.style.opacity = '0';
      node.style.transform = 'translateY(6px)';
      setTimeout(() => node.remove(), 320);
    }, 2600);
  }

  /* ---------------- state sync ---------------- */

  syncTool(tool) {
    document.querySelectorAll('[data-tool]').forEach((button) => {
      button.classList.toggle('is-active', button.dataset.tool === tool);
    });
  }

  syncPlacement(kind) {
    if (!this.dom.palette) return;
    this.dom.palette.querySelectorAll('[data-kind]').forEach((button) => {
      button.classList.toggle('is-active', button.dataset.kind === kind);
    });
  }

  syncSculpt(active, mode) {
    if (this.dom.sculptModes) {
      this.dom.sculptModes.querySelectorAll('[data-sculpt]').forEach((button) => {
        button.classList.toggle('is-active', button.dataset.sculpt === mode);
      });
    }
    if (this.dom.sculptToggle) {
      this.dom.sculptToggle.textContent = active ? 'Stop sculpting' : 'Start sculpting';
      this.dom.sculptToggle.classList.toggle('primary', active);
    }
  }

  syncTerrain(terrain) {
    if (this.dom.terrainSize) this.dom.terrainSize.value = String(terrain.size);
    if (this.dom.terrainSegments) this.dom.terrainSegments.value = String(terrain.segments);
    if (this.dom.terrainAmplitude) this.dom.terrainAmplitude.value = String(terrain.amplitude);
    if (this.dom.terrainSeed) this.dom.terrainSeed.value = String(terrain.seed);
  }

  syncEnvironment(env) {
    const set = (input, value) => {
      if (!input) return;
      // never rewrite the control the user is currently dragging
      if (document.activeElement === input) return;
      if (input.type === 'checkbox') input.checked = !!value;
      else input.value = String(value);
    };
    set(this.dom.envSky, env.sky);
    set(this.dom.envTime, env.time);
    set(this.dom.envCycle, env.autoCycle);
    set(this.dom.envCycleSpeed, env.cycleSpeed);
    set(this.dom.envAmbient, env.ambient);
    set(this.dom.envFog, env.fog);
    set(this.dom.envGrid, env.grid);
    set(this.dom.envShadows, env.shadows);

    this.syncTime(env.time);
    if (this.dom.envCycleSpeedVal) {
      this.dom.envCycleSpeedVal.textContent = `${(Number(env.cycleSpeed) || 0).toFixed(2)} h/s`;
    }
    if (this.dom.envAmbientVal) this.dom.envAmbientVal.textContent = fmt(env.ambient, 2);
    if (this.dom.envFogVal) this.dom.envFogVal.textContent = fmt(env.fog, 2);
  }

  /** Clock label + slider, cheap enough to call every frame while the cycle runs. */
  syncTime(time) {
    const text = formatClock(time);
    if (text === this.lastClockText) return;
    this.lastClockText = text;

    if (this.dom.envTimeVal) this.dom.envTimeVal.textContent = text;
    if (this.dom.statTime) this.dom.statTime.textContent = text;
    const slider = this.dom.envTime;
    if (slider && document.activeElement !== slider) {
      slider.value = String(Number(time).toFixed(2));
    }
  }

  /* ---------------- outliner ---------------- */

  refreshOutliner(objects, selectedId) {
    this.selectedId = selectedId || null;
    if (!this.dom.outliner) return;

    if (!objects.length) {
      this.dom.outliner.innerHTML = '<p class="empty">Nothing in the world yet. Pick a shape on the left and click the ground.</p>';
    } else {
      this.dom.outliner.innerHTML = objects
        .map((object) => {
          const meta = object.userData.buzala;
          const active = meta.id === this.selectedId ? ' is-active' : '';
          const type = meta.type === 'asset' ? 'GLB' : meta.type === 'spawner' ? 'SPAWN' : meta.kind;
          return `<button class="row${active}" data-id="${escapeHtml(meta.id)}">
            <span class="row-dot kind-${escapeHtml(meta.kind)}"></span>
            <span class="row-name">${escapeHtml(meta.name)}</span>
            <span class="row-type">${escapeHtml(type)}</span>
          </button>`;
        })
        .join('');
    }

    if (this.dom.outlinerCount) this.dom.outlinerCount.textContent = String(objects.length);
    if (this.dom.statObjects) {
      this.dom.statObjects.textContent = `${objects.length} object${objects.length === 1 ? '' : 's'}`;
    }
  }

  /* ---------------- inspector ---------------- */

  renderInspector(object) {
    const el = this.dom.inspector;
    if (!el) return;

    if (!object || !object.userData.buzala) {
      el.innerHTML = '<p class="empty">Select an object in the viewport or the outliner.</p>';
      return;
    }

    const meta = object.userData.buzala;
    const p = object.position;
    const r = object.rotation;
    const s = object.scale;
    const clips = getClips(object);
    const degrees = (rad) => fmt(THREE.MathUtils.radToDeg(rad), 1);

    const vec = (label, key, values, step) => `
      <div class="vec">
        <span class="vec-label">${label}</span>
        ${['x', 'y', 'z']
          .map(
            (axis) => `<label><i>${axis.toUpperCase()}</i>
              <input type="number" step="${step}" data-field="${key}.${axis}" value="${values[axis]}" /></label>`
          )
          .join('')}
      </div>`;

    let html = `
      <label class="field"><span>Name</span><input type="text" data-field="name" value="${escapeHtml(meta.name)}" /></label>
      ${vec('Position', 'position', { x: fmt(p.x), y: fmt(p.y), z: fmt(p.z) }, '0.1')}
      ${vec('Rotation', 'rotation', { x: degrees(r.x), y: degrees(r.y), z: degrees(r.z) }, '1')}
      ${vec('Scale', 'scale', { x: fmt(s.x), y: fmt(s.y), z: fmt(s.z) }, '0.05')}
    `;

    if (meta.type === 'primitive') {
      html += `<label class="field"><span>Color</span><input type="color" data-field="color" value="${escapeHtml(meta.color || '#9aa7bb')}" /></label>`;
    }

    html += `<label class="check"><input type="checkbox" data-field="collider" ${meta.collider !== false ? 'checked' : ''} /><span>Solid — blocks the player</span></label>`;

    if (meta.type === 'spawner') {
      const cfg = normalizeSpawn(meta.spawn);
      const templateOptions = [
        { id: 'capsule', name: 'Built-in walker' },
        ...Array.from(assets.values()).map((asset) => ({ id: asset.id, name: asset.name })),
      ];

      html += `
        <label class="field"><span>Type</span><select data-field="spawn.mode">
          <option value="npc"${cfg.mode === 'npc' ? ' selected' : ''}>NPC crowd</option>
          <option value="prop"${cfg.mode === 'prop' ? ' selected' : ''}>Prop scatter</option>
        </select></label>
        <label class="field"><span>Character</span><select data-field="spawn.template">${templateOptions
          .map((option) => `<option value="${escapeHtml(option.id)}"${option.id === cfg.template ? ' selected' : ''}>${escapeHtml(option.name)}</option>`)
          .join('')}</select></label>
        <label class="field"><span>Prop shape</span><select data-field="spawn.propKind">${PRIMITIVE_KINDS
          .map((kind) => `<option value="${kind}"${kind === cfg.propKind ? ' selected' : ''}>${kind}</option>`)
          .join('')}</select></label>
        <label class="field"><span>Count</span><input type="number" step="1" min="0" max="40" data-field="spawn.count" value="${cfg.count}" /></label>
        <label class="field"><span>Area</span><input type="number" step="1" min="2" max="120" data-field="spawn.radius" value="${cfg.radius}" /></label>
        <label class="field"><span>Speed</span><input type="number" step="0.1" min="0" max="10" data-field="spawn.speed" value="${cfg.speed}" /></label>
      `;
    }

    if (clips.length) {
      html += `<label class="field"><span>Animation</span><select data-field="anim">${clips
        .map((clip) => `<option value="${escapeHtml(clip.name)}"${clip.name === meta.anim ? ' selected' : ''}>${escapeHtml(clip.name)}</option>`)
        .join('')}</select></label>
        <label class="field"><span>Clip speed</span><input type="number" step="0.1" min="0" max="4" data-field="animSpeed" value="${fmt(meta.animSpeed ?? 1, 2)}" /></label>`;
    }

    html += `<div class="inspector-actions">
        <button class="btn ghost tiny" data-action="duplicate">Copy</button>
        <button class="btn ghost tiny" data-action="focus">Focus</button>
        <button class="btn danger tiny" data-action="delete">Delete</button>
      </div>`;

    el.innerHTML = html;
    this.selectedId = meta.id;
  }

  /** Refresh numeric inputs after the gizmo moved something, without stealing focus. */
  updateInspectorValues(object) {
    const el = this.dom.inspector;
    if (!el || !object) return;

    const values = {
      'position.x': fmt(object.position.x),
      'position.y': fmt(object.position.y),
      'position.z': fmt(object.position.z),
      'rotation.x': fmt(THREE.MathUtils.radToDeg(object.rotation.x), 1),
      'rotation.y': fmt(THREE.MathUtils.radToDeg(object.rotation.y), 1),
      'rotation.z': fmt(THREE.MathUtils.radToDeg(object.rotation.z), 1),
      'scale.x': fmt(object.scale.x),
      'scale.y': fmt(object.scale.y),
      'scale.z': fmt(object.scale.z),
    };

    el.querySelectorAll('input[data-field]').forEach((input) => {
      const key = input.dataset.field;
      if (!(key in values)) return;
      if (document.activeElement === input) return;
      input.value = values[key];
    });
  }

  confirmSelection(id) {
    this.selectedId = id;
    if (!this.dom.outliner) return;
    this.dom.outliner.querySelectorAll('.row').forEach((row) => {
      row.classList.toggle('is-active', row.dataset.id === id);
    });
  }

  /* ---------------- assets ---------------- */

  refreshAssets() {
    const list = Array.from(assets.values());
    if (this.dom.assetCount) this.dom.assetCount.textContent = String(list.length);
    if (!this.dom.assetList) return;

    if (!list.length) {
      this.dom.assetList.innerHTML = '<p class="empty">No assets yet — drop a .glb anywhere on the viewport.</p>';
      return;
    }

    this.dom.assetList.innerHTML = list
      .map((asset) => {
        const sub = asset.clipNames && asset.clipNames.length
          ? `${asset.clipNames.length} clip${asset.clipNames.length === 1 ? '' : 's'} · ${fmtSize(asset.byteLength)}`
          : `static · ${fmtSize(asset.byteLength)}`;
        return `<div class="asset-row">
          <div class="asset-meta">
            <span class="asset-name">${escapeHtml(asset.name)}</span>
            <span class="asset-sub">${escapeHtml(sub)}</span>
          </div>
          <button class="btn tiny" data-asset="${escapeHtml(asset.id)}">Place</button>
        </div>`;
      })
      .join('');
  }
}
