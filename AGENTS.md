# Rama Studio: guidance for future agents

Read `DESIGN.md` before changing Rama. Current code is authoritative if
the documentation differs. The TypeScript studio/server is the active app.
The root JavaScript renderer modules are active inputs to the Vite adapter.

## Scope and working agreements

- This directory is Rama Studio. Audio and deterministic FFT caches belong to
  projects on disk. Keep `projects/` intact and ignored by Git. Installed dependencies
  and generated `dist/` output are also ignored. Sibling projects are not dependencies;
  modify them only when requested.
- Run `npm run dev` for the Vite/TypeScript/React UI and local Fastify API.
  `npm run build` emits frontend/server builds; `npm start` serves the build.
  Start with `src/client/session.ts`, `src/shared/project.ts`, and `src/server/`.
  Scene renderers/shaders/camera logic are strict TS under `src/plugins/`; shared
  compositor/transport/export code remains JS behind `src/engine/bridge.js`.
- Preserve the spectrum disc/cylinder design, compact dock, and established defaults
  unless the user asks to change them. Slowness's offline 60 FPS exporter, seven landscapes, text renderer and terrain
  caches are ported here. Death Process's main app modes are under `src/plugins/death-process/`.
- Rendering modes are Spectrum tunnel, Outside Rama and Inside Rama. Keep each
  mode's controls/settings independent; switching retains values and Reset applies
  only to the active mode. Player and export controls are shared.
- The sidebar has Scenes, Audio and Export tabs. Scene/export/player controls are
  separate persistent DOM roots registered by `src/engine/bridge.js`; include all
  roots in change notifications and export lock/restore. The transport stays at
  the bottom of the viewer, including fullscreen. Preview Standard/16:9/fullscreen
  changes affect CSS/projection dimensions only, never export size or project state.
  Scrubber zoom/scroll are display-only. Preserve absolute seeking/export times,
  hidden offscreen handles, beat/waveform alignment, and export-time view freezing.
  Beat markers derive from cached spectrum onsets; retain gaps through silence and
  do not modify the renderer's independent bass-attack effects.
- Keep animation a function of the playback/render timestamp. History and beat
  effects must remain reproducible after seeking without warming an accumulated queue.
- User requests authorize routine reversible implementation and validation; follow
  the active session's permissions and tool policies for actual actions.

## Implementation contracts

- Vite imports typed plugin services and assembles visualizer → video muxer →
  exports → bridge in one function scope (`virtual:rama-engine`). Preserve this
  shared binding contract until extraction. Project persistence is owned by the
  studio and local API. Export code still uses `window.DerelictMp4` and
  `window.derelict*` hooks. Keep new studio/server/shared code strict TypeScript.
- SceneFrame.writesMask defaults false for color-only plugins. Cylinder and
  Spectrum Tunnel opt in to attachment 1 occupancy; preserve per-scene draw-buffer
  selection and clearing both attachments before drawing. WebGL rejects color-only
  shaders when both scene attachments are active.
- New mode changes must cover selector/metadata, visibility/reset, scene dispatch,
  and compositing. Cylinder's direct scene/bloom branch bypasses spectrum distortions,
  rim, echoes, beat effects, and raster. Its shader module exports
  `cylinderSources` from `src/plugins/shared/cylinder-shaders.ts`.
- Cylinder rotates about its own center before world translation. Preserve anchored
  timeline rotation: speed/axis edits keep the current orientation and zero holds it.
  Do not accumulate frame deltas. X is right, Y up, Z toward the initial camera.
- Starscape uses one finite-distance spherical catalogue for background and material
  reflections. Keep ray/sphere intersections in world space and star identities
  stable. Composite background points after bloom through the cylinder solid mask
  (texture unit 2). Star glow is optional analytic bloom, zero by default; preserve
  point cores and keep it independent of cylinder Glow/reflection filtering.
- Camera Orbit is a signed Y-axis speed in degrees/second, independent of cylinder
  rotation. Preserve its timeline anchor, held zero-speed angle, project state,
  and shared camera basis across projection, background rays, and material shading.
- Inside camera is a free Cartesian pose in meters (`insideCamera.position`,
  forward/up vectors), attached to mesh rotation/translation. W/S moves along
  cylinder +Y/-Y regardless of heading; R/F increases/decreases radial distance
  at fixed Y/azimuth (+Z when starting on the axis). A/D turns about current
  camera up. Q/E changes cylinder-referenced Camera up (0° +Z, 90° +X), projecting
  that reference onto the viewing plane; looking along it uses projected cylinder
  +Y as fallback. Derive the rendered basis independently of saved roll history.
  Solve each movement limit at fixed other coordinate, including the bowls.
  Re-orthonormalize orientation,
  keep roll continuous, and let consumed camera keys bypass the F fullscreen
  handler (outside F retains fullscreen). Use preview wall time, accept
  input while paused, ignore focused forms/modifiers/outside/export, clear held
  keys on blur/hide, and freeze pose during offline rendering. Persist pose while
  moving (throttled) and at release/lifecycle events. Never auto-aim at center.
  Clamp hull/capsule clearance with a 10 m inset. Keep optional centerline orbit
  and camera roll applied to the complete pose before the mesh orientation.
  FOV is across the shorter image dimension; share projection/star ray basis.
  Shared Zoom (0.01–4×) multiplies focal scale both inside/outside; never move the
  eye or change stored FOV. Persist/reset it with cylinder numeric defaults.
- Inside Camera up is an angle in cylinder X/Z coordinates. Preserve eye/heading
  while editing; persist/reset through numeric defaults. The complete derived
  basis follows interior orbit and mesh rotation. Mesh/Starscape share this basis.
- Except Rama (ID 9), opaque interiors are completely unlit: return exact black before material lighting
  and force black compositing to prevent star/glow leaks. Disable the exterior red
  silhouette halo inside. Only emissive wireframe/hologram remain visible inside;
  persist the checkbox/camera pose and retain outside Orbit settings when switching.
- Rama is ID 9: pure mirror hull outside, real opaque raised blocks, three axial trench
  emitters at exact 120° spacing, and hemispherical end bowls inside. Keep block counts/alleys/reflectance/light independent of mesh
  and chrome settings. Append 36 vertices per tile, 18720 for the lights, 27648 for the island, a dynamic city range and 44352 for the south spikes
  to the 122880-vertex capsule shell only inside; outside uses the original
  74496-vertex flat-capped hull, never bowl geometry; preserve shell depth/occupancy and exempt Rama from black compositing.
  Material illumination/reflections come from the three trench sources, never stars/studio.
  Independent blue alley-floor and white building-edge emissions default to 0.15×;
  preserve their separate persisted brightness controls and exact zero-off behavior.
  Alley masks follow physical gaps and bowl grid spacing; building edges use quad
  coordinates, never triangle diagonals. Gate white edge emission with the flat
  buildingOccupied flag so unoccupied mainland/city tiles never glow. Both
  emissions pass through haze/clouds and bloom,
  without adding analytic illumination or affecting the exterior.
  Extend each light continuously across both bowls to shared pole centers; keep
  the 32/1/32 longitudinal segments and 16-segment cross-section count synchronized
  with `ramaLightVertexCount`. Shared `ramaLightCurveSource` drives tube geometry
  and sampled illumination; reflected highlights use the same inset capsule and
  meridians. Keep a minimum inset for lights over the faceted inner shell.
  Discard emitter backfaces when a camera enters a tube. Current reflections are
  analytic light reflections; no recursive interreflection or cast-shadow tracing.
  Rama inner-surface diffusion applies only to hull floor/bowls (parts 0/3),
  softening reflections/specular response toward diffuse metal.
  The optional green reference grid is skin-only emission (parts 0/3), using the
  same three-sector columns and ring spacing as blocks. Extend bowl rings by
  meridian arc length, preserve equator/seam continuity and pole antialiasing,
  leave blocks/lights/exterior unchanged, and persist/reset its checkbox.
  Rama atmosphere applies camera-to-surface extinction and trench-lit in-scattering
  to the interior radiance before bloom, including emitters/reference emission.
  Keep atmospheric haze/diffusion and Rayleigh strength separate from hull material diffusion;
  zero haze plus zero Rayleigh returns clear radiance, zero trench brightness adds no air light. Convert density
  per kilometer to render units and retain fixed, deterministic integration steps.
  Rayleigh uses RGB `(5.802,13.558,33.1)e-6` per meter scaled by its own persisted
  0–4× strength (default 1×). Convert via CYLINDER.metersPerUnit; use normalized
  Rayleigh phase and RGB extinction on view/light paths. Keep molecular phase
  independent of haze diffusion, share RGB attenuation with clouds, and preserve
  exact no-atmosphere behavior when both densities are zero. Exterior is vacuum.
  Clouds are one inset capsule shell (1.8–2.2 km above the floor), not flat planes
  or repeated sky layers. Intersect both boundaries, clip to visible geometry, and
  integrate the one/two crossing intervals in depth order. Keep sparse coverage and
  opacity independent, with opacity 0/sparsity 1 clearing clouds exactly. Bind the
  cached mipmapped 64³ R8 noise as TEXTURE_3D on unit 5, preserving 2D pass bindings.
  Use object-space seeded noise and fixed sample steps for deterministic exports.
  Never haze the exterior or other modes. Current volume lighting is unshadowed. Blocks keep their
  own reflectance and specular response; lamps/exterior mirror stay unaffected.
  `ramaHabitatMetrics` fits the fixed capsule within the outer hull.
  Camera movement must respect bowl clearance.
  Divide columns among three sectors, matching `ramaColumnLayout` in GLSL so all
  three lights stay in actual trenches for every column count.
  Rama's central sea occupies axial ±5 km; its pointed island is 3.6 km wide along
  the axis and 120° tip-to-tip, centered at 60° around the barrel. Keep shared
  `ramaSeaSource` shoreline math in both shaders. Retain the existing grid;
  omit all mainland tiles overlapping the sea band. Island half-width is
  `.18 * max(0, 1 - (x/L)^2)`, shared by shoreline/deck generation; keep pointed
  ends and matching wall normals. The raised deck (part 4) and walls (part 5) use
  Block height without variation; retain the 256×16 top and two 256-strip walls.
  Three circular cities centered at arc offsets -0.54r/0/+0.54r use independent
  candidate lattices from ramaCityMetrics, with mainland physical pitches, alley
  widths and full-size foundations (never an independent miniature grid). Four
  tier/spire volumes per cell retain seeded aspect variation. Share base height/
  variation/minimum with mainland blocks, capped at 75% deck radius and safe height.
  Candidate dimensions and dynamic draw counts must match ramaCityGrid/ramaCityTile
  uniforms. Preserve circular/shoreline full-footprint bounds, even if coarse
  settings leave no fitting buildings. Their occupied buildings use part 1 and
  the same reflectance/edge emission as mainland blocks, standing on the deck.
  South spikes use part 6: one 5 km central cone at the -Y pole, six 2 km cones
  at radius 5 km / 60° spacing, all pointing +Y. Fit every base perimeter to the
  bowl with 10 m embedding; preserve 64×16 side cells and 64 cap triangles each,
  44352 vertices total. Their fixed-diffusion satin cobalt material has independent
  persisted Spike blue glow (0–3×, default .3), with exact zero-emission behavior.
  Keep them out of exterior/non-Rama draws and independent of building settings;
  atmosphere/clouds/bloom apply, without new sampled lights or camera collision.
  Building coverage controls mainland occupancy only (100% default); every
  fitting city tile is occupied, independent of the slider.
  Unoccupied squares have 20% of base Block height, without height variation,
  with building reflectance but no edge emission. Zero base height uses a flush
  roof quad; city low bases draw tier 0 only. Keep safe height/axis limits.
  Water replaces the floor material and suppresses grid/alley emission there.
  Clip trench lights over water and exclude those sections from analytic lighting,
  reflections, air/cloud illumination. Water wave normals use render timestamps.
  Slowness/Seascape ocean octave/height functions retain CC BY-NC-SA 3.0 attribution
  in THIRD_PARTY_NOTICES.md. Keep three gentle filtered octaves, reduced noise warp,
  amplitude 0.10/persistence 0.12/choppiness 1/phase speed 0.25 and 120 m horizontal
  wave units with 30 m height units. Retain seamless Cartesian
  cylindrical sampling; waves affect shading without moving the hull or coastline.
  Building forms use a separate stable hash: ~30% slanted roofs, ~15% triangular
  half-tile prisms, remaining originals. Mirror cut directions deterministically.
  ramaShapeCorner uses the shared ramaTriangularBuilding mesh (closed, 36 slots);
  city variants use only tier 0. Slanted roofs retain physical 45° slope through
  tapered-wall intersections, with a 20% low-edge floor. Raise the high side as
  needed within safe height; try the other axis or fall back if neither fits.
  Keep buildingForm/buildingTriangleFace flat varyings, actual cut-face normals
  and barycentric third-edge glow on triangular caps. Empty tiles are unchanged.
  Rama side planes follow angular sectors with half-gap offsets so both alley
  directions have equal physical widths even at different heights. Preserve
  `ramaBlockMetrics` and the matching GLSL dimensions/normals. Heights are meters
  in physical units, with deterministic per-cell variation clamped to at least
  20% of base Block height before the safe roof-width/axis limit. City towers
  share the 20% lower bound after district weighting. Zero-height mainland blocks
  retain a slightly inset top quad to avoid coplanar artifacts.
- Cylinder has no ripple or other mesh deformation. Surface flow changes shading
  only for the original styles; Rama appends raised geometry. Preserve the eight retained Shading IDs in `DESIGN.md`: wireframe and hologram are
  additive without depth testing; opaque materials clear/test depth with blending
  disabled. Toon/Molten bands (IDs 4/5) are removed; hologram retains ID 6.
  Style visibility/reset must keep irrelevant mesh/flow controls hidden.
- Rough chrome uses ID 7. Its object-space bump normals must rotate with the metal
  without deforming the mesh. Reflectivity applies to both chrome variants, including
  their studio/star reflections and highlights; zero roughness matches polished chrome.
- Roughness is physical 0–1 in settings/storage, but uses a fourth-power slider
  mapping for fine low-end control. Use `controlToSetting` / `settingToControl`
  for input, defaults/reset, and restoration; never save the slider coordinate as
  physical roughness. Whiteness independently blends both chrome styles toward
  bright shaded white, with zero preserving the existing metal appearance.
- Black silhouette is ID 8: emit exact black with solid depth/occupancy before
  lighting/reflections. Its red halo comes from blurring the silhouette mask and
  clipping to the exterior; never let normal bloom or outline glow tint the surface.
  Outline brightness/diffusion are independent, persisted controls. Hide ordinary
  Cylinder Glow and material controls in this style; preserve output-scaled diffusion.
- Cylinder ends are capped: opaque materials use solid discs; transparent styles
  use matching polar grids. Keep cap winding/normals outward and seams closed.
  Use the shader module's `vertexCount` for drawing the side mesh plus both caps.
- The cylinder is fixed at 50 km long × 20 km diameter. Do not restore dimension
  or Size sliders. `CYLINDER.metersPerUnit` is 10000; shader radius/height are 1/5,
  objectSize is 1, camera positions and Rama heights are saved in meters. Migrate
  old offsets/dimensions into the free pose and rescale old heights only once,
  keyed by the saved `worldScale`. Keep the exterior a flat-capped cylinder.
- New controls require synchronized HTML values/readouts, numeric `defaults` where
  applicable, handlers, reset behavior, dependent-control state, and any necessary
  GLSL declarations, uniform lookups, and uploads. The full-control persistence
  test must cover every parameter slider/selector/checkbox, including hidden or
  disabled controls; keep timeline handles in the exporter persistence path.
- Settings persist in versioned `project.rama.json` files through the local API,
  never active localStorage. Preserve independent plugin instances, physical control
  values, camera/motion anchors, output precision, playhead and clip range. New
  fields need schema validation, capture/restore, defaults and round-trip tests.
  Save queue must preserve in-flight edits; server rejects stale revisions and
  atomically replaces files with a previous-revision backup. Export state is
  temporary. Reset affects only the selected scene instance.
- Sides 33 means Circle; 3–32 means polygon. Enforce EQ bands ≥ polygon sides.
  Keep shared shape math consistent across geometry, distortions, and lasers.
- Chip width closes cell gaps toward a fused surface at maximum. Keep silent cells
  empty and the center dark. Edge echoes copy edges; they must not fill the hole.
- Preserve fixed per-band calibration and signal-derived bass attacks. Do not
  replace beat detection with an unrelated free-running oscillator.
- Preserve occupancy masking and the separate laser bloom path. Maintain render
  target sizes, depth/blend state, texture bindings, and dimension-change allocation.
- The shared Higher precision checkbox defaults off and persists across scene
  resets/mode switches. Use RGBA16F/HALF_FLOAT for all six color targets when the
  float/half-float color-buffer extension is supported; retain RGBA8 masks/depth.
  Reallocate on effective precision/size changes only. On float FBO failure rebuild
  all byte targets, suppress float retries for the session and show unavailable
  status without clearing the saved request. Enabled composite applies a gentle
  highlight shoulder and deterministic half-LSB dither; exact black stays black.
  Disabled output must retain the prior appearance. Share this path with exports.
- The live FPS meter belongs in the top control-box header; preserve its single
  `fps` element and existing frame counter.
- Preview uses continuous requestAnimationFrame with DPR capped at 1.5. Video is
  silent 1920 × 1080 H.264 MP4 at 60 FPS using WebCodecs and the local MP4 muxer.
  Render every frame at `start + frame / 60`, with explicit timestamps/durations
  and encoder backpressure. Do not restore real-time capture or drop frames to
  match rendering speed. PNG options are 3000 × 3000 and 1920 × 1080, sharing exportPng lifecycle.
- Export must suspend preview drawing, preserve the source playhead, restore prior
  control/playback state on success/error/cancel, and keep the stream audio-free.
- Avoid logging project audio or FFT cache contents; inspect metadata and byte lengths.

## Validation and handoff

- Run `node --check` on changed JavaScript. GLSL inside strings still needs a real
  WebGL compile/render check when modified.
- Use a separate preview/browser profile and temporary RAMA_PROJECTS_DIR so
  validation never overwrites the user's project files or configured preview.
- Run `npm run typecheck`, `npm test`, and `npm run build`.
  `npm run test:browser` uses isolated Chrome/project data and requires ffprobe.
  `npm run test:plugins:browser` checks imported modes with a self-contained local
  fixture, separate Chrome profile and no project/API data.
- Run `node --test tests/*.test.cjs` for shoreline math and controller checks.
- Save/restore changes require adapter and session tests plus the inherited
  `tests/renderer-controls.test.cjs` controller/adapter harness. Filesystem/API tests
  use temporary project directories. Browser reload verification is still useful.
- Check changed control endpoints, reset, geometry/flow transitions, playback/seek,
  and performance. For export changes, inspect a PNG and a short silent video;
  verify dimensions, actual codec/container, and lack of audio with `ffprobe`.
- A 0.1-second clip should contain six frames at 60/1 FPS. Check cancellation and
  playback/control restoration when changing export lifecycle behavior.
- Report checks actually run and any verification limits. Do not cite historical
  Slowness checks as Rama validation.
- Update `DESIGN.md` after significant changes with final semantics, architecture,
  validation evidence, and limitations. Keep this file concise.
- Before importing Slowness shaders/fonts, read its `THIRD_PARTY_NOTICES.md` and
  `FONT_LICENSE.txt`, and preserve the applicable notices with reused assets.
