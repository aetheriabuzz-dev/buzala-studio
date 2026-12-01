# Buzala — Open World Studio (V2)

A browser-based open world builder. Sculpt a landscape, drop props, import rigged GLB
characters, seed crowds with spawners, run a day-night cycle, play-test it in third person,
then export the whole thing as a single `.glb`.

Everything runs client side with [three.js](https://threejs.org). No build step, no server,
no dependencies to install — `index.html` is the app.

**Live:** <https://aetheriabuzz-dev.github.io/buzala-studio/> — served from the `gh-pages`
branch, which `.github/workflows/pages.yml` rewrites on every commit to `main`.

Pages has to be switched on once for the repository: **Settings → Pages → Source:
Deploy from a branch → Branch: `gh-pages` / (root) → Save**. A workflow token cannot do
that step itself; only the repository's owner can.

## What V2 does

| Area | What you get |
| --- | --- |
| **Terrain** | Procedural FBM + ridged noise landscape, 32–256 resolution, regenerate from a seed |
| **Sculpting** | Raise / lower / smooth / flatten brushes with adjustable radius and strength |
| **Props** | Seven primitives (block, platform, wall, column, spire, sphere, ring) with click-to-place |
| **Assets** | Drag-and-drop `.glb` / `.gltf`, auto-rescaled to human size, animation clips playable |
| **Spawners** | NPC crowds and prop scatter, each with count, area, speed and an optional GLB character template |
| **Crowds** | Wanderers path around props, keep their distance from each other, and scatter from gunfire |
| **Day-night** | Clock scrubber plus an optional cycle: sun arc, warm horizon at dawn and dusk, night sky with stars |
| **Scene** | Outliner, inspector (transform, colour, collider flag, animation, spawner settings), gizmo tools |
| **Play mode** | Third-person controller: WASD + sprint + jump, terrain and prop collision, click to fire |
| **Export** | `.buzala` project file, binary `.glb` of the whole world, grayscale heightmap PNG |
| **Autosave** | Last session is kept in `localStorage` and restored on reload |

## Spawners in practice

Drop an **NPC Spawner** on the ground, open the inspector, and set:

- **Type** — `NPC crowd` for wanderers, `Prop scatter` for a field of boxes
- **Character** — the built-in walker, or any rigged character you have imported
- **Count / Area** — how many, and how wide they spread from the marker
- **Speed** — walking pace (fleeing is about twice that)

Nothing is simulated in the editor, so a big crowd costs you nothing until you press Play.
Up to 60 NPCs are created across all spawners. Shooting near one makes everyone within
about 20 units run.

## Keyboard

`Q` select · `W` move · `E` rotate · `R` scale · `F` frame selection ·
`Ctrl/Cmd + D` duplicate · `Del` delete · `Esc` cancel brush · `Space` play/stop

## Files

```
index.html        app shell, panels, import map for three.js
styles.css        the whole editor theme
src/main.js       wiring: app state, picking, gizmo, keyboard, day-night, boot
src/viewport.js   renderer, camera, lights, sun arc, stars, grid, render loop
src/terrain.js    noise, heightfield, geometry, sculpting, sampling
src/world.js      primitives, GLB assets, spawners, mixers, (de)serialization
src/npc.js        crowd simulation: wander, avoidance, flee
src/play.js       third-person play-test controller
src/io.js         project save/load, GLB export, heightmap export
src/ui.js         DOM layer: panels, outliner, inspector, toasts
```

## Getting the source

- **Download ZIP** — the green *Code* button on this repository's GitHub page.
- **`pack.html`** — a small page that fetches this repo's own files and packs them into a
  zip in the browser, for when GitHub is not at hand. It is a utility, not part of the app.

## Getting a world into an engine

1. **Export GLB** — one binary glTF holding the terrain and every prop. Drag it into
   Unreal (Interchange), Unity, Godot or Blender. Spawner markers are editor-only and are
   left out of the bake; the `.buzala` file is what keeps them.
2. **Export heightmap PNG** — grayscale, normalised to the tallest point. Use it in
   Unreal's Landscape tool or Unity's terrain import.
3. **Save** — a `.buzala` file (JSON + base64 assets) that reopens in Buzala exactly as you left it.

## Notes and limits

- Physics is intentionally simple: terrain height sampling plus axis-aligned boxes. There is
  no rigid body simulation, navmesh or streaming. NPCs steer around obstacles rather than
  pathfinding around them.
- NPCs exist only during Play. They are created from spawners each time you press Play.
- `.gltf` files that reference external `.bin` / texture files will not load — use a single
  self-contained `.glb`.
- A keyboard and mouse make the editor much nicer; touch works but the gizmo is fiddly.
