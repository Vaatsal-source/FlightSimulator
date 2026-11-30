# Prompt for GPT: a detailed, game-ready fighter cockpit (GLB)

Attach the reference photo (the F-16 cockpit) with this prompt. It is a *style and layout* reference only: do not trace it, copy
its textures, or reproduce any real logo.

---

You are a senior technical artist and Python developer. Write ONE self-contained Python script (Python 3.10+, libraries: numpy,
trimesh, Pillow only) that procedurally builds a **game-ready fighter cockpit interior** and exports it as
`fighter_cockpit.glb` (binary glTF 2.0). It must look like the attached photo (a modern single-seat fighter flight deck: dark
grey-green composite tub, black instrument panel with a centre ICP keypad panel, two square MFD bezels with button rows, a standby
gauge cluster, side consoles with switches, a centre side-stick, a throttle on the left console, heavy canopy rails) while obeying
the technical contract below, because it will be loaded into a real-time three.js flight simulator running in a web browser on
integrated graphics.

## 1. Coordinate frame and scale (exact)
- Units: **metres**. glTF convention: **+Y up, +X to the pilot's right, the pilot faces -Z**.
- **Origin = the pilot's design eye point** (the middle of the eyes). Everything is positioned relative to it.
- Realistic size (match a real F-16 cockpit within about 10%): HUD glass centre about 0.85 m ahead of the eye (0, -0.04, -0.85);
  top of the glare shield about 0.20 m below the eye line; main instrument panel face about 0.65 m ahead of the eye and 0.30-0.55 m
  below it, about 0.62 m wide; each MFD screen 0.10 x 0.10 m (bezel about 0.17 x 0.17 m); standby gauges 0.075 m diameter;
  stick grip about 0.30 m ahead of the eye line plane and 0.55 m below it, centred; throttle on the left console 0.30 m left of centre.
- Total bounding box at most about 1.6 m wide x 1.4 m high x 2.4 m long. No geometry may sit in front of the eye closer than 0.45 m.

## 2. Performance budget (hard limits)
- **At most 22,000 triangles in total**, at most **6 materials**, **one 2048 x 2048 texture atlas** (base colour, with ambient
  occlusion and wear **baked into it**) and optionally one 1024 x 1024 metallic-roughness atlas. No other textures.
- Merge everything static into as few meshes as possible (one mesh per material). No per-bolt, per-switch or per-rivet geometry:
  switch rows, bolts, knurling, stencilled labels, warning stripes and panel lines are **painted into the atlas** (generate it in the
  script with Pillow: panel lines, labels in a clean sans font, hazard stripes, worn edges, subtle grime). Use small boxes only
  for the chunky things you can see in silhouette (toggle guards, handles, the ejection handle, rails).
- No animations, skins, morph targets, lights, cameras, or glTF extensions. Smooth normals on curved parts, flat on panels.
  Every normal faces the pilot (backface culling is on). No double-sided materials except the canopy glass.

## 3. What must NOT be in the model (the game draws it live)
The game overlays **live, animated** displays, so nothing that moves or changes may be baked in. Do NOT paint or model:
- any display symbology, text, radar rings, waypoints, numbers, or colours on the three screens and the HUD glass;
- gauge needles, gauge numbers, the artificial-horizon ball, the clock hands;
- the stick and throttle as part of the tub (they are separate nodes, see below);
- baked reflections of an outdoor scene, baked directional shadows or baked highlights from one light direction (ambient occlusion
  only, soft and subtle), or any text/readouts that would look wrong when the aircraft is in a dive or at night.
Static printed panel labels (e.g. "MASTER ARM", "FUEL", "LIGHTS") ARE fine and wanted; they sit on the panels, not on screens.

## 4. Separate, named nodes the game needs (exact names)
Each one is its own node, **not merged** into the tub, with its **local origin at the stated pivot**:
- `SCREEN_MFD_LEFT`, `SCREEN_MFD_RIGHT`, `SCREEN_DED`: a **flat quad** each (2 triangles), exactly the glass size, UV (0,0)-(1,1) with
  the image upright, normal toward the pilot, recessed about 4 mm behind its bezel, dark satin black material `screen_glass` (no
  emissive, no texture). `SCREEN_DED` is the small wide readout (about 0.20 x 0.10 m) above the centre panel.
- `GAUGE_AIRSPEED`, `GAUGE_ATTITUDE`, `GAUGE_ALTIMETER`, `GAUGE_VSI`: a flat disc quad each (0.075 m, UV 0..1 square covering the
  disc), dark bezel around it in the main mesh, face left blank dark grey (the game draws the dial and needles).
- `HUD_GLASS`: the combiner, a 0.16 x 0.14 m quad, tilted about 10 degrees back, one transparent material (alpha 0.12, faint cool
  tint), with its metal frame and the HUD projector unit (the eyebrow box above the glare shield) in the main mesh.
- `STICK`: the centre side-stick (grip, buttons, hat switch as geometry), **origin at the pivot** (the bottom of the stick, in the
  floor) so the game can rotate it to follow the pilot's inputs.
- `THROTTLE_L`, `THROTTLE_R`: two throttle levers (a single-engine jet may make `THROTTLE_R` an empty node), **origin at the hinge**.
- `CANOPY_FRAME`: the rails and the windscreen arch only, as thin tubes. **Keep the forward view clear: no bow or strut within
  about 40 degrees of straight ahead at eye level** (a thin windscreen arch well above the HUD is fine). Put the rear arch behind the
  seat. `CANOPY_GLASS` is optional (a single curved transparent shell, alpha 0.06).
- `SEAT`: ejection seat with a headrest and a harness painted on, **low enough that its top is at least 0.35 m below the eye
  line**, so the pilot can look back over his shoulder at the airframe.
Everything else is `COCKPIT_STATIC` (the tub, sidewalls, instrument panel, glare shield, consoles, pedals, floor, switches painted
on), one mesh per material.

## 5. Look
Muted, believable military palette: dark grey-green composite tub, near-black panels, anodised dark metal, a few small warning
accents (yellow/black hazard stripe, red ejection handle, red master-warning cap, amber caution caps). Soft PBR (roughness 0.6-0.9,
metallic only on metal parts). Worn edges and light grime painted into the atlas, never photographic noise or fake lighting. It must
read as a real, used cockpit at a glance, not as a toy: crisp panel breaks, believable fillets and chamfers on the glare shield and
console edges (use bevels in the geometry, 2-4 segments), correct proportions, and no floating or intersecting parts.

## 6. Deliverables
1. The Python script, runnable as `python make_cockpit.py`, writing `fighter_cockpit.glb` next to it, with the atlas generated in code.
2. At the end of the script, print a **manifest** (JSON): every named node above with its world-space centre (x, y, z in metres,
   relative to the eye), its size (w x h) for screens/gauges, total triangle count, material count and the atlas sizes.
3. Self-checks in the script that fail loudly if: triangle count > 22,000; any node name is missing; any geometry is closer than
   0.45 m to the origin; any triangle normal of a screen quad faces away from +Z; the bounding box is outside the limits.
4. A short README comment block at the top explaining how to tweak dimensions.

Do not ask me questions: choose sensible values, build it, and explain any assumption in the script header.
