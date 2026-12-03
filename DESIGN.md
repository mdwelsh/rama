# Rama Studio design

Rama is a local video studio, evolved from the Derelict visualizer. This document
describes the current implementation. Code is authoritative.

## Runtime and development

`npm run dev` starts one loopback-only Node/Fastify server, with Vite mounted as
frontend middleware on the same port. Vite builds the React UI and analysis worker;
`tsc --noEmit` separately enforces strict types. `npm run build` emits frontend
assets in `dist/client` and server modules in `dist/server`. `npm start` serves the
built application without the Vite development server.

Node owns files and project persistence. The browser owns playback, WebGL preview,
audio decoding, worker FFT analysis, and WebCodecs encoding. Projects have no hosted storage or telemetry. The Text font picker loads selected
web fonts from Google Fonts; other assets are served locally. The server rejects non-loopback Host
headers, cross-origin API requests, and mutations lacking the client header.
Audio streaming supports byte ranges for seeking.

## File map

| Location | Responsibility |
| --- | --- |
| `src/client/main.tsx`, `studio.css`, `ProjectCard.tsx` | Project library/dialogs, inline rename, duplication actions, studio layout |
| `src/client/RamaLogo.tsx`, `public/rama-icon.svg`, `public/fonts/` | Shared logo/favicon and self-hosted Science Gothic Bold |
| `src/client/session.ts` | In-memory project, independent scene instances, serialized autosave, command lifecycle |
| `src/client/repository.ts` | Local HTTP transport behind the project repository interface |
| `src/client/audio.ts`, `analysis.worker.ts` | Browser decoding, mono downmix, worker analysis/progress |
| `src/shared/project.ts` | Zod documents, inferred TS types, stable plugin IDs and version checks |
| `src/shared/analysis.ts` | Deterministic timestamp-indexed spectrum generation |
| `src/shared/waveform.ts`, `src/client/Waveform.tsx` | Validated PCM peak envelope and scrubber SVG |
| `src/shared/beats.ts` | Signal-derived onset/tempo tracking for scrubber beat markers |
| `src/shared/automation.ts`, `parameters.ts` | Parameter bounds, validated lanes, interpolation and exact speed integrals |
| `src/client/AutomationButtons.tsx`, `AutomationLane.tsx` | Hover actions and the automation editor |
| `src/shared/cuts.ts`, `src/client/SceneCuts.tsx`, `TransitionPane.tsx` | Scene/transition resolution, colored flags and transition editing |
| `src/shared/timeline.ts`, `src/client/Timeline.tsx` | Viewport math, zoom/scroll/follow UI and timeline portals |
| `src/server/projects.ts` | Filesystem repository, atomic replacement, previous revision, asset/cache storage |
| `src/server/api.ts`, `app.ts`, `main.ts` | API, static/dev asset serving, local launcher |
| `src/client/Designer.tsx`, `src/server/designer/`, `src/shared/designer.ts` | Local Codex chat, isolated staged plugin editing, review and validated apply |
| `src/plugins/*.plugin.ts`, `registry.ts`, `types.ts` | Discovered scene entries, metadata, controls and renderer factories |
| `src/plugins/shared/`, `src/plugins/spectrum/` | Strict TypeScript camera/controllers, scene rendering and GLSL source strings |
| `src/engine/bridge.js`, `types.d.ts` | Typed boundary around the retained renderer/controller |
| `src/engine/controls.html`, `controls.css` | Retained renderer dock, player, canvas, export controls |
| `vite.config.ts` | Vite configuration and virtual renderer assembly |
| Root renderer/shader/export JS files | Active WebGL engine and offline video exporter |
| `tests/helpers/engine.cjs`, `renderer-controls.test.cjs` | Shared DOM harness and controller checks using the project adapter |

## Studio layout and navigation

Home shows the project library directly, with last-updated times, a New project
button and the absolute project-library directory path (selectable text). Each
row has an overlapping-squares duplicate button and an explicit open arrow;
clicking the date/background also opens it. Double-clicking the project name
(or Enter/F2 while focused) opens an inline editor. Enter/blur saves the trimmed
name; Escape cancels and blank names retain the old name. Failed renames retain
the draft for retry. Mutations show progress, refresh the library, and stay on
Home without loading audio or rendering that project. The project view has no top navigation
bar: RAMA and Home share the top row of the left sidebar. The project name is small,
read-only text below RAMA, followed immediately by the save-status indicator.
Changes autosave, with Retry shown if saving fails; there is no manual Save button.
Both headers include a GitHub icon linking to `https://github.com/mdwelsh/rama`,
upper-right on Home and immediately left of Home in the sidebar. A sidebar trash
button opens a native modal warning naming the project, with Cancel focused.
Cancel/Escape leaves files intact. Confirm permanently removes the project folder
(audio, cache, manifest and backup) and returns Home. The session locks commands,
cancels pending autosave and waits for in-flight saves before the revision-checked,
per-project-serialized DELETE request. Errors leave the project open.
Both headers use the shared RamaLogo: Science Gothic Bold, served from a local
font file with its OFL notice, and a cap-height-aligned SVG mark. The same mark is
the favicon: an unfilled radius-12 circle and three radius-length radial legs at
0° (up), 120° and 240°. Stroke width is 5 (twice the original 2.5), with expanded
bounds preventing clipping. Branding requires no network access at runtime.
The sidebar has Scenes, Audio, Export and Designer tabs. Scenes contains the compact scene
list, a color chip, duplicate icon and × delete button on each card, add actions, selected-scene
settings, Cut, FPS and Reset. Cut includes the absolute scrubber time in M:SS,
updated during seeking/playback through the existing timeline events; export
frames leave the disabled button's source-time label frozen. Double-clicking a scene name (or F2 on its card
button) opens an inline editor. Enter/blur commits a trimmed name up to 120
characters; Escape cancels and blank names retain the previous name. Renames
autosave without changing scene identity, cuts, colors or automation. Duplicate inserts and selects a copy immediately
after its source, with a fresh UUID, unused chip color and unique copy name. Saved
base parameters, camera pose and motion settings are deep-copied; automation and
cut points are not copied, and the starting scene remains unchanged. Duplication
captures pending edits, pauses playback, autosaves and respects export/loading
locks and the 100-scene limit. Deleting an inactive scene preserves the current selection;
deleting the selected scene selects its next neighbor (or previous if last).
Deleting the final scene leaves an empty viewer and disables image/video exports;
audio transport remains available. Deleting a scene also removes its cuts; deleting
the starting scene chooses the first remaining scene as the new start. Adding a
scene enables preview again. Audio contains
track import/replace. Export contains both PNG sizes, silent MP4 export, output
precision, range readout and progress/cancel UI. Header and tabs remain visible
while panel content scrolls. Starting an export selects its tab so cancellation
remains accessible.

The audio transport is a persistent bottom bar in the video pane, outside all
sidebar tabs. Play/pause, playhead, export in/out handles, and current/total time
remain visible in standard/letterboxed view. In fullscreen the transport (including
an open automation/transition pane) auto-hides and overlays the video when revealed
from the bottom 24 px. It stays visible while hovered, during a pointer drag even
outside the controls, or during keyboard interaction. Tab reveals it before focus
navigation; a pointer click away releases keyboard visibility. Leaving fullscreen
restores normal layout. Reveal/hide uses a 180 ms slide/fade, disabled for reduced
motion, and never changes fullscreen canvas dimensions. The controller in
`src/client/fullscreen-transport.ts` is temporary UI state, with no project changes.
Space toggles playback globally, including when a
button has focus; it ignores held-key repeats, editable fields, modifiers, home/dialog
state and offline exports. The scrubber includes the track's PCM waveform,
with the played portion brighter and a vertical playhead above it. Its SVG ignores
pointer events so normal seeking and export handles keep their existing hit areas.
Faint vertical lines behind the envelope mark estimated beats from actual audio
attacks. Below it, −/+ zoom around the playhead (1–64×, with a 100 ms minimum visible
span), Fit shows the whole track, Scroll pans, and the crosshair recenters and
resumes playback following. Playback recenters when it leaves the visible window;
manual scrolling suspends following until zoom/Fit/recenter is used. Zoom and scroll
are temporary editor state and never change the source playhead or saved parameters.
The Scenes tab's Cut button saves a switch to the selected scene at the exact
source playhead. Selecting a card pauses playback and auditions that scene until
the playhead moves or playback resumes. With cuts present, seeks and playback
select the scene active at that timestamp, including backward seeks. Before the
first cut, the saved starting scene plays; without cuts the selected scene remains
the preview/export source. The first scene receives a cut at zero automatically,
including the first scene added after emptying the project. A cut at zero can change the opening scene. Cutting at
the same timestamp (within 1 µs) replaces that switch. Cut flags use the scene's
color, sit at the top of full-height vertical lines, and crop/reposition with zoom
and pan. Clicking a flag selects it and pauses playback without seeking. A
selected flag exposes × and a separate ↔ drag handle, plus a time readout. Clicking
elsewhere in the scrubber clears that selection while preserving normal seeking. The
flag lane sits above the waveform/export handles; only its buttons accept pointer
input. The transport ignores cut-control pointer events before React bubbling, so
selecting, dragging and deleting never seek the underlying track. Dragging uses
the current zoom/pan span, clamps to visible track bounds, previews locally and
commits on release. Escape, pointer cancellation, blur, viewport changes or export
locking cancel an unfinished drag. Window pointer listeners cover capture loss.
Moving onto an existing cut replaces it. Arrow keys move the focused handle by
10 ms (Shift: 100 ms); Delete/Backspace removes it. Selection/drafts are temporary
UI state. The opening cut can also be moved or deleted.
All numeric scene sliders expose a small Automate button while their label is
hovered or focused. A persistent red curve icon beside the name marks parameters
with automation in the selected scene, including flat lanes; it disappears when
automation is removed and updates when scenes switch. The Automate button opens
one parameter editor above the audio transport; other
saved lanes continue running. The editor is keyed to the scene instance, even if
playback crosses a cut. Its initial red horizontal line uses the current physical
parameter value; top/bottom are the slider's maximum/minimum. Clicking the line
adds a stable-ID anchor at the interpolated value. Red filled circles drag in time
and value, with a local draft until release. Escape, blur or pointer cancellation
discard a drag. The editor shares the scrubber's zoom/scroll/time axis and playhead;
anchors clamp to the visible source window and parameter range. Adjacent anchors
interpolate linearly; before/after the outer anchors the endpoint value holds.
Dragging cannot reorder or replace neighboring anchors: time clamps one
1 µs epsilon after the previous point or before the next, with floating-point
headroom for validation. Vertical movement remains independent at those bounds.
Anchor radii are 4.5 px. Inserting at an existing time still replaces it.
Delete anchor (or Delete/Backspace
on a focused point) removes it. Close hides the editor while automation remains
active; Remove automation restores the saved base value. Reset clears automation
only for the active scene. Manual edits to an automated slider change a flat lane's
base, or write an anchor at the current source playhead when anchors already exist.
Small translucent buttons at the top right of
the pane select fullscreen, standard, or 16:9 letterboxed preview. Standard fills
the space above the transport; letterbox fits a centered 16:9 canvas with black
bars, using the video-stage container dimensions. Fullscreen requests the viewer
including transport, hides the sidebar, and fills the screen; its transport overlays
the image only when revealed.
Standard/letterbox leave fullscreen; Escape returns to standard. These are display
choices only, not project parameters or output-size changes. Canvas CSS dimensions
drive preview projection; exports continue rendering their explicit dimensions.

Preview sits beside the 320 px sidebar (300 px at narrower window widths).
Home captures and saves edits and refreshes the library before clearing the project
and stopping audio. Save failures keep the project and its edits open. Home is
disabled during export. Project creation uses a dialog; project selection is inline on Home.

## Projects and persistence

A project is a UUID-named folder in `RAMA_PROJECTS_DIR` (default `projects/`). Its
`project.rama.json` contains schemaVersion 1, identity/name/revision/timestamps,
an optional copied audio reference, scene instances, active instance ID, output
precision, and editor playhead/export range. Each instance has its own UUID,
plugin ID, settingsVersion, physical parameter values, scene state, and a stable
hex `color` drawn from a muted rainbow palette. Colors are unique within a project
(up to 100 instances), survive deletion/reordering, and freed swatches can be reused.
Legacy missing colors receive deterministic unused swatches on parsing; reads do
not rewrite files, and the next save persists them. This is an additive version 1
extension. `cuts` is a sorted array of `{time, sceneId, transition?}` (at most 10,000);
`initialSceneId` supplies the scene before the first cut. Legacy projects retain
their previously active scene as the starting fallback. `cutsVersion: 1` marks
the one-time opening-cut migration: older projects without a zero-time cut gain
one for their first scene, except a library document already at the 10,000-cut
limit. Reads do not rewrite the source file. The next save persists the marker;
a moved/deleted opening cut is never recreated on later loads. Scene references
and unique increasing timestamps are validated on both sides of the API. Empty
projects have `plugins: []`, `cuts: []`, and both scene IDs null. Audio replacement
retains absolute cut times; cuts beyond a shorter replacement track are hidden. Cylinder
state includes camera pose and rotation/orbit anchors. Each instance additionally
has an `automation` record keyed by parameter ID, defaulting to `{}` for old files.
A lane stores a physical `base` value and sorted `{id,time,value}` points (at most
4096 per lane). Parameter ownership/ranges, finite values, UUIDs and distinct
increasing anchor times are validated by the shared project schema on both sides
of the API. Spectrum and cylinder settings/automation, including separate
instances of the same mode, remain independent. Editor visibility, point selection
and drag drafts are not persisted. Restart the dev server to load the new fields.

Home renames use `PATCH /api/projects/:id` with name/revision; the current manifest
is loaded on the server and saved through the existing revision/backup path.
Project duplication uses `POST /api/projects/:id/duplicate` with the listed revision.
It serializes against source saves, creates a new UUID/name/timestamps/revision 0,
and retains the complete scene, cut, automation, output and editor data. Internal
scene/anchor IDs remain project-scoped and their references stay intact. The
current audio is copied as independent bytes and current caches are copied when
available; old assets/backups are omitted. Work happens in an unlisted staging
folder and is published by directory rename only after audio/manifest are ready.
Failures remove staging data and never alter the source. Missing caches regenerate;
stale requests return 409. Restart the dev server to enable these new API routes.

The manifest references audio under `assets/<SHA-256>.<extension>`. Server paths
are derived from validated UUIDs and hash filenames, never arbitrary client paths.
Caches are separate binary data and metadata named by hash and analysis version.
They are disposable; original assets are not. Replaced audio assets are retained
for the previous manifest backup. Copy/move the whole UUID directory to transfer
a project into another library. Open currently lists that library rather than
browsing arbitrary external files.

UI edits update memory immediately and autosave after 600 ms. Continuous camera
input also triggers periodic snapshots. A save queue retains edits made during
an in-flight write and advances their revision on the next request. Project
switching flushes current edits first. Server-side per-project serialization plus
optimistic revisions rejects stale windows with HTTP 409. Writes flush a unique
temporary file, update `project.rama.json.bak`, then atomically replace the main
manifest. This is a single-server design; concurrent independent server processes
using the same library are not supported.

Malformed or unsupported files are reported and left untouched. Failed saves keep
edits in memory, stop automatic retry, and offer explicit retry. Closing with
pending work invokes the browser's unsaved-work prompt; asynchronous unload saves
are not relied upon. Temporary export state never becomes project state. There
are no active localStorage reads/writes and no automatic import of legacy saves.

## Plugin and renderer boundary

The built-ins are `cylinder` (Outside Rama), `inside-rama` (Inside Rama), and
`spectrum` (Spectrum tunnel). The exterior retains the `cylinder` storage ID.
Inside Rama is a distinct scene type with independent settings, camera and
parameter automation. New interior scenes default to Rama shading (ID 9), while
new exterior scenes retain neon wireframe. Existing shading choices are preserved.
The inside/outside checkbox is hidden and its value is fixed by the scene type.
Interior camera controls appear only inside; exterior Orbit appears only outside.
Rama habitat controls are hidden outside. Reset restores the selected mode's
own defaults and keeps Interior scenes inside.

The shared schema migrates old `cylinder` scenes with `cyl-inside: true` to
`inside-rama`. Legacy default Floating cylinder names (including copy suffixes)
become Inside/Outside Rama names; custom names, instance IDs, colors, cut references,
camera poses, motion anchors and automation remain intact. Reads do not rewrite
files; the next save writes the normalized scene.
The project format supports multiple independently configured instances, with one
selected for editing. A source-timestamp cut timeline chooses one scene for each
video frame; optional cut transitions composite complete scene frames.

Scene entry points are independent strict TypeScript modules:
`outside-rama.plugin.ts`, `inside-rama.plugin.ts`, and `spectrum.plugin.ts`.
Each exports a `ScenePlugin` with its stable ID, metadata, parameter bounds,
defaults, control panel and renderer factory. The two Rama entries share cylinder
geometry/shaders and camera utilities; neither imports the other. Spectrum owns
its renderer/shaders in `src/plugins/spectrum/`. Common timestamp-indexed audio
analysis and compositor helpers live in `src/plugins/shared/`.

`scripts/discover-plugins.mjs` generates the ignored `installed.ts` registry from
`*.plugin.ts` files before dev, typecheck, test and build. Add/remove an entry and
restart dev; no schema, selector, or other scene module edits are required. Shared
utilities must remain while consumers use them. IDs absent from the installation
retain their saved state/automation/cuts, show an unavailable message and render
black. Reinstalling the entry restores availability. No installed plugins produces
an empty new project. Installed plugins enforce their declared automation bounds;
unavailable plugins retain structurally validated finite lanes.

`SceneRenderer` supplies per-timestamp frame/compositing configuration, draw,
optional environment/laser passes and resource disposal. The host dispatches through
the registry and isolates renderer initialization failures. This is a trusted,
build-time module API, not a runtime package installer or sandbox. New panels can
supply `controlsHtml`, `numericDefaults` and `defaults`; numeric input/output IDs
must match parameter IDs. See `src/plugins/README.md` for the contract.

Vite's `virtual:rama-engine` imports typed services and assembles visualizer →
video-muxer → exports → bridge into one function scope for the remaining shared
transport, compatibility controls, framebuffer compositor and exporter. The old
root cylinder/star shader scripts have been removed. Shader strings now live in TS;
the GLSL language and rendering algorithms are retained.

Scene controls, export controls, transport and fullscreen button are mounted once
into their persistent React hosts before engine initialization. Panels stay mounted
when switching tabs or going Home, preserving native handlers and renderer references.
Both Rama plugins map explicitly to the retained cylinder render/composite branch;
the bridge tracks scene type separately from the hidden legacy renderer selector.
It forces and captures the correct inside flag, supplies separate default states,
and wraps Reset to preserve Interior mode. Cylinder parameter IDs are shared by
both scene types for schema/automation compatibility. Existing shaders, masks,
geometry, interior movement and timestamp-based export dispatch remain unchanged.
The engine, scene, export and transport hosts become inert during loading/dialogs.
The bridge listens for changes across all three control roots and exposes their
combined control list to export cleanup. Thus moved sliders/precision still save,
and export jobs disable/restore scene, transport and output controls together.
Spectrum sub-tabs are scoped to `#spectrum-tabs` so they cannot capture the project's Scenes/Audio/Export tabs.
The legacy dock toggle is hidden and its H shortcut is ignored for sidebar controls.

The bridge captures/restores physical values, validates numeric/control bounds,
rebuilds dependencies/readouts, restores motion anchors after handlers, and applies
explicit defaults to new instances. It emits project-change notifications while
suppressing notifications during restore/export. The remaining JS bridge is the compatibility
boundary; scene rendering, shaders, FFT runtime and cylinder camera logic are TS. The session installs a
synchronous scene resolver before preview camera movement and every render call,
including every offline frame. It uses binary search on cut times and applies
settings only when the scene changes. Preview switching captures outgoing scene
edits; export switching never captures temporary state into the project. Scene
animations retain absolute source time across cuts. Every frame samples all lanes
for its resolved scene, including offline frames and backward seeks. Runtime
settings/readouts use the sampled physical values; capture restores lane bases and
original motion anchors before saving, so preview samples never become settings.
Whole-unit/stepped geometry controls quantize to their declared step. Rotation and
orbit speed lanes use exact piecewise-linear integrals from the saved anchor, not
accumulated frame deltas. Roughness remains physical 0–1 in lane values, with only
the slider thumb using its nonlinear mapping. Export cleanup reapplies the
source preview/audition and restores dependency/disabled state. GPU resources, bloom,
masking, transitions and final compositing remain shared host services.

Detailed unchanged cylinder/material/geometry contracts remain documented in the
[AGENTS.md](AGENTS.md). The unused standalone snapshot, fixed MP3/FFT inputs and
localStorage implementation have been removed; no renderer shaders changed in the
repository cleanup.

## Imported Slowness and Death Process modes

Twelve independent entries join the original three plugins:

| Source | Rama entries | Retained choices |
| --- | --- | --- |
| Slowness | Concrete, Barren, Snowscape, Oceanic, Synthwave, Alien planet, Reflective sphere | Laser/glass tesseract, landscape-specific sky/ground/camera/motion controls; sphere uses laser |
| Death Process / Ember Mandala | Ember Mandala, Hypercube, Spectrum lines, Spectrum terrain | Mandala folding/arms/wire/shading; 4D projection/morph/echoes; mirrored spectrum; terrain mesh/skyscrapers/city lights, flight direction and smoothing |
| Both text modes | Text | Google Fonts, five lines, laser/flat/neon/outline, palettes/custom color, brightness/glow and seven signal-effect choices |

Slowness's seven scenes share typed implementations in `src/plugins/landscape/`;
Death Process scenes share `death-process/`; Text lives in `text/`. Each entry owns
its metadata/parameter identity and can be removed without editing the others.
The standalone exploratory HTML/TouchDesigner projects and old soundtrack/cache
files are not runtime inputs. Source applications remain untouched.

The original GLSL and geometry algorithms are retained. Slowness preserves its
world-space sky atlas and separately keyed terrestrial/alien horizon cache, 3D
noise, material textures, tesseract Euler trace, glass panes and reflective sphere.
All texture units, vertex arrays and destination framebuffers are restored on
entry/passes so scenes can interleave during transitions. Related entries pool
programs/caches per WebGL context and release resources after their last disposal.
Landscape textures are prepared before renderer creation. Text no longer fetches
compressed outline datasets: Google Fonts load on demand, and the browser rasterizes
and traces their glyph masks into closed contours with opposite winding for holes.
The existing laser trace, fill, outline and effect shaders consume these contours.
Glyphs cache per font family/character at 512 px raster size (font coordinates use
1000 units); changing family/readiness invalidates the text mask. This supports the
picker's full catalogue and retains old saved font aliases such as `geo`/`pressstart`.
Landscape assets remain under `public/plugin-assets/`; notices are retained.

Imported clocks use explicit playback/export timestamps, with fixed glitch seeds
and no pointer-history or accumulated animation loop. Death Process reads the
project's FFT, applies its original display calibration, tempo fit and kick envelope,
and supports explicit manual tempo when audio sync is off. Existing Rama bass
attacks are unchanged. Hypercube/mandala spin, terrain travel and text scan integrate
speed automation through the shared analytic lane integrals. Terrain flight inverts
its monotone distance curve to sample past source timestamps. Static manual speed
values define the scene timeline; use automation for speed changes at specific times. Slowness cube-spin
edits retain their angle when stopped/reversed; its saved `rotation` anchor uses
component 0 in degrees, independently of cylinder-mode rotation conventions.

The adapter now captures/restores textareas and color inputs, locks them during
exports and preserves them through transition scopes. Control strings permit
10,000 characters; the Text UI limits input to five lines and 10,000 characters.
Each scene retains its own parameters, text/color/style, cuts and automation.
Numeric imported controls join the existing automation UI (132 unique parameters
in the complete installation). New optional plugin hooks handle asset preparation,
dependent control visibility and motion capture/restore. The remaining transport,
compositor and export host stays shared.

### Text style colors

Laser, Flat, Neon and Outline each have a native color picker, with only the active
style's picker visible. `text-<style>-color` and its hidden boolean override flag
persist per scene through the existing control record. Input sets that style's
flag and updates its core/glow color; switching styles retains the other swatches.
Reset restores all four to the original red. Duplication and transitions carry
all four values independently. Existing shared preset/custom color fields remain
hidden compatibility inputs: until a style is edited, its picker displays that
legacy color and rendering retains the original preset's exact core/halo values.
Old files remain intact on read; their next normal save captures the new controls.

### Text font loading

`src/client/GoogleFontPickers.tsx` mounts `react-fontpicker-ts` in a plugin-provided
font host. The native hidden input remains the persisted control; user selections
emit normal change events. Initial picker callbacks never change a saved family.
The picker mounts only for visible scene controls. `src/plugins/shared/google-fonts.ts`
owns demand loading, bounded waits, concurrent-request caching, explicit retries,
legacy aliases, Unicode subset readiness and raster-contour generation. Startup does not fetch any Text fonts.
Preview temporarily uses a sans-serif fallback and reports loading/failure in the
font field, without making the Text renderer or other plugins unavailable.

The original failure was double decompression: Vite serves literal `.gz` files
with `Content-Encoding: gzip`, which browsers already decode. The former loader
then decompressed those decoded JSON bytes a second time. The gzip datasets and
that loader have been removed from the active app.

An optional plugin `prepareState(state)` hook loads per-scene resources. The session
collects contributing scenes across the export range, including centered transition
windows, and the exporter waits before drawing. Cancellation interrupts that wait
and restores controls/playback promptly; failed font loads abort export with a
message rather than silently encoding fallback text. Completed downloads are
retained after cancellation. Screenshot/video export shares this preparation path.

The new npm dependency is pinned in package.json/lock. Registry DNS is unavailable
in the agent environment, so installation and the real searchable picker remain
unverified here. Vite substitutes a plain family-name field when the package is
absent, with a build warning; `npm install` and restarting dev enables the real
component and its packaged preview CSS. No imitation dependency is installed.

### Scene framebuffer output contract

The host's scene framebuffer has color at attachment 0 and occupancy at attachment
1. `SceneFrame.writesMask` defaults to false: ordinary imported/color-only shaders
must render with only attachment 0 enabled. Cylinder and Spectrum Tunnel explicitly
opt in to both outputs, matching their fragment shader declarations. The host enables
and clears both attachments first, then chooses draw buffers for the current scene.
This resets stale masks and restores two-output rendering after a color-only scene,
including during transitions, screenshots and offline video frames.

Previously all scenes inherited both enabled attachments. Imported Slowness, Death
Process and Text shaders only declare color, so WebGL rejected those draws with
"Active draw buffers with missing fragment shader outputs", leaving blank scenes.
No shader edits or saved-project migrations are needed for the output selection fix.

## Audio, time, and exports

Browser decoding resamples imported audio to 22050 Hz and downmixes channels to
mono. A worker evaluates centered 2048-sample Hann windows at 32 frames/second,
with 96 logarithmic bands from 32 Hz to 10 kHz. Cache bytes encode -67 to -9 dB,
matching the retained renderer's input scale. The algorithm/version is explicit;
changing analysis semantics requires a new cache version. Silence stays exact
zero. The original bundled FFT generator was absent, so new analysis is not
claimed to reproduce that cache. Decode and imports are memory-buffered, with a
512 MB upload limit; processing very long tracks is not optimized.

Waveforms are computed from the decoded 22050 Hz PCM before the spectrum's mono
downmix. Up to 8192 evenly spaced bins retain min/max amplitudes across every audio
channel, preventing opposing stereo channels from cancelling visually. Display
reduction to at most 2048 SVG columns also retains extrema, so short attacks are
not averaged away. Silence remains empty, and amplitude is linear with full scale
at ±1. Waveform geometry is memoized and remains separate from the WebGL canvas,
so it never appears in screenshots or encoded video. CSS clips a second SVG for
played-progress highlighting using the same source/export clock as the scrubber.

A separate versioned `cache/<hash>-pcm-minmax-8192-v1.json` envelope is validated and
served by `/api/projects/:id/waveform/:hash`. It is derived data, not part of the
project manifest. New imports generate spectrum and waveform from one decode;
older projects with an FFT cache only decode for waveform generation without
rerunning the FFT. Missing/corrupt envelopes regenerate. Cache writes are best
effort: a failed write, or an older still-running dev server without the endpoint,
keeps the graph usable and allows regeneration on the next open. Restart the dev
server once to load the new endpoint and enable persistent waveform caching.

Beat analysis reuses the cached 96-band/32 Hz spectrum, without another audio decode
or a separate cache. Positive spectral flux and a local adaptive threshold find
onsets. Autocorrelation over 60–200 BPM plus short-window phase coherence chooses
a tempo; observed intervals refine it, and marker times snap to actual onsets.
There are no fabricated markers through silence or a free-running BPM oscillator.
This is an estimated beat guide, with approximately 31 ms source resolution,
half/double-time ambiguity, and limited handling of large tempo changes; it does
not identify meter/downbeats or change existing renderer bass-attack effects.
A 316-second cached track took approximately 13 ms to analyze in the Node check.

`timelineBounds` is authoritative for visible absolute seconds in the controller,
player, export handle placement, waveform crop and beat SVG. Seeking maps into
that interval; global export endpoints retain their exact source times. Handles
outside the view hide rather than move to a false endpoint, and selection shading
is intersected with the visible interval. Fit reveals both endpoints again. The
bridge exposes a small timeline API and emits `rama-time` updates. UI view controls
are excluded from project-change notifications. Export freezes the viewport and
restores its prior window on cleanup; view cropping never changes exported frames.

Each FFT frame is independent of playback history. Calibration, bass attacks,
history, motion and waves are sampled by source timestamp. Seeking and offline
exports do not warm a queue or accumulate animation deltas. Playhead restoration
waits for audio metadata and opens paused. Missing caches regenerate on open.

PNG remains 3000² or 1920×1080. MP4 remains silent 1920×1080 H.264 at 60 FPS, with
explicit frame timestamps and encoder backpressure. Each PNG/video frame resolves
the saved cut timeline at its source timestamp (or the selected scene if there
are no cuts), independent of the audition selection. Export start captures source state, pauses playback and disables both
studio mutations and dock controls. Success/error/cancel restores source state.
Exports still download through the browser rather than writing into project
folders. Export names now use Rama. Adding soundtrack muxing is future work.

## Cut transitions

Selecting a cut flag opens the transition pane above the scrubber, in the automation
editor's slot. Selecting an automation parameter closes the transition pane and
clears flag selection. Clicking the scrubber elsewhere or closing the pane clears
selection. Existing move/delete controls remain available. Flags display a small T
when their transition type is not None.

Each cut optionally saves `transition: {type, duration, strength?}`. Types are `none`,
`crossfade`, `bloom`, `swipe-up`, `swipe-left`, `swipe-down`, `swipe-right`; legacy cuts
without this field remain immediate cuts. Duration is seconds, positive (0.01–86400),
defaulting to 1 when first enabled. The window runs from cut time − duration/2 to
cut time + duration/2, with linear progress; audio boundaries clip playback without
rescaling progress. Swipe directions describe the incoming image's reveal direction.
They reveal the incoming scene in place while both scenes keep animating. Moving a cut carries its transition;
replacing a cut's scene at the same timestamp retains its transition. Settings autosave,
round-trip through disk, and survive project duplication.

Bloom expands highlight glow on the outgoing scene, blends to the incoming scene
around the cut (42–58% of the window), and recedes on the incoming scene. Its radius
and intensity follow `sin(π × progress)²`, with maximum glow at the cut and no extra
glow at either endpoint. A bright-pass extracts actual image highlights rather than
adding a uniform flash. A lazy half-resolution RGBA8 highlight target with filtered
mipmaps supplies the expanding Gaussian glow; only Bloom frames update it. Black
input stays black. Scene/material Glow values, atmospheric lighting and saved
parameters are untouched. This postprocess includes bright reflections as well as
emissive lights. Bloom exposes a per-cut strength slider (0.25–4×, step 0.05),
with a live readout. Omitted strength means 1× and exactly retains the original
output. Strength multiplies added bloom intensity; radius, timing and scene settings
stay unchanged. It persists with the cut and is retained when changing effects,
but the slider appears only for Bloom. Export/loading locks also disable it.

`transitionPlanAt` resolves solely from source time. Overlapping windows composite
in chronological cut order; later completed transitions or immediate cuts replace
prior blends. Transitions to the current scene require no additional pass. Each
contributing scene evaluates its automation/motion at the same timestamp, including
exports and backward seeks. Preview still supports explicit paused scene auditions.

The renderer composites final, postprocessed images through three lazily allocated,
full-resolution RGBA8 targets, reused until dimensions change. Existing precision,
mask/depth and bloom targets retain their formats. Frames outside transition windows
use the original single-scene path. Temporary scene applications restore the editor's
camera, held camera keys, fractional automation values and disabled controls even
on failure, without persisting render samples. Every scene composite explicitly
rebinds its mask on texture unit 2, including Spectrum: transition passes also use
that unit, and retaining an outgoing transition image there can create framebuffer
feedback and freeze the outgoing Spectrum image. Bloom's separate highlight texture
previously concealed this failure. Transition windows cost multiple
scene draws, especially with overlapping transitions or expensive interior clouds.

## Repository hygiene

The source checkout contains the active app, renderer, public assets, tests, build
configuration and license/attribution documents. `.gitignore` excludes `projects/`,
`node_modules/`, `dist/`, local environment files, logs and macOS metadata. Project
folders remain local and are never removed by repository cleanup. Dependencies can
be reinstalled with `npm ci`; `npm run build` recreates production output.

The obsolete Derelict snapshot, root fixed soundtrack/FFT cache and unused
localStorage module were removed. Thirty-six inherited renderer/controller checks
now capture/restore through the active project adapter and share a DOM harness
with adapter tests. Five tests for removed or superseded browser-storage behavior
were retired; current project persistence remains covered by adapter, session and
filesystem/API tests. Rendering geometry, camera math, material bounds/readouts,
reset behavior and PNG export checks were retained. Root renderer JS files remain
required Vite inputs, despite the TypeScript UI/server.

## Validation

- Scene-output fix: typecheck, 170 Node tests (81 TS + 89 JS), and production build
  pass. Stateful framebuffer tests exercise the host render function against the
  WebGL missing-output contract, cover both scene-output layouts, mask clearing,
  repeated switching and transition targets. The separate real-WebGL smoke still
  cannot launch Chrome here; native Safari inspection also failed with a screen
  capture error. Pixel verification of this fix remains pending.

- Font-loading changes pass typecheck, production build and Node tests with the
  missing-package fallback. Unit checks cover Google stylesheet/font readiness,
  deduplication/failure/retry, contour winding/diagonal islands, legacy names,
  persisted names/text/colors, range-aware font preparation and cancellation.
  Actual Google Fonts downloading and the installed react-fontpicker-ts component
  still need browser verification; npm registry DNS and browser restrictions block
  those checks here.

- Imported-mode changes: strict typecheck, all 164 Node tests (78 TS + 86 JS),
  and production build pass.
  The adapter's full-control round trip now covers all installed modes, including
  hidden controls, text/color, resets and export locks. Tests cover font layouts,
  save all imported scenes/automation to temporary project folders, verify original
  tempo/kick behavior, phase restoration, rotation holds and resource-pool cleanup.
  Plugin-isolation builds remove each of all fifteen entries, then build no-plugin
  and custom-plugin installations in temporary copies.
- Real WebGL validation of the new modes remains pending: isolated Chrome exits
  on launch in this environment, native browser operations time out, and the
  server-backed suite cannot bind loopback. `npm run test:plugins:browser` provides
  a self-contained temporary fixture with local assets, synthetic analysis,
  pixel/GL-error/seek checks, text styles/effects/fonts, glass, terrain geometry and
  cross-plugin compositing. It uses a fresh Chrome profile and no user projects.

- Current plugin/UI changes pass strict typecheck, production build and all 156 Node tests
  (73 TS + 83 JS).
  Isolated temporary copies build with each scene entry removed individually,
  without Spectrum's private directory, with no entries, and with an independently
  added example module. Disk tests retain unavailable plugin state/automation.
- Deletion tests use temporary libraries and cover client/revision validation,
  complete folder removal, preservation of other projects, autosave ordering,
  failure and export locks. Browser smoke includes modal Cancel/confirm and GitHub
  links. Its latest run cannot bind loopback (`EPERM`); native browser access was
  unavailable/interrupted by concurrent user activity. Current moved shader modules
  therefore still need a fresh real WebGL/browser smoke run.

- Repository cleanup: TypeScript check, all 150 Node tests (68 TS + 82 JS), and a
  production build from an absent `dist/` pass. Syntax checks pass for modified JS
  test helpers. No runtime or shader changes were needed. The installed dependency
  command symlinks had become copied files during the directory move; local npm
  executable links were repaired before validation. They remain Git-ignored.
- API/filesystem tests use temporary libraries; session tests cover autosave races,
  failures/retry, project switching, duplication and independent scene settings.
  Adapter/controller tests cover all scene parameters, motion/camera state, bounds,
  reset/dependency visibility and export restoration without localStorage.
- Transition pixel checks in a separate native Chrome fixture reproduced outgoing
  Spectrum feedback with copied settings/FFT data and verified the explicit mask
  binding fix for crossfade, all swipes and Bloom. Bloom strength GPU checks verified
  0.25× < 1× < 4× and identical legacy/explicit 1× output. Actual PNG and short MP4
  exports were inspected; ffprobe confirmed H.264, 1920×1080, 60/1 FPS, six frames in
  0.100 seconds and no audio. Cancellation restored the playhead and controls.
- Fullscreen transport event-harness checks cover reveal, hover, dragging outside,
  release, keyboard focus, pointer modality, exit and cleanup. Native Chrome showed
  it hidden in actual fullscreen; the complete interaction sequence was interrupted
  by browser-control conflicts/timeouts. Its dedicated test window was closed.
- `npm run test:browser` provides an isolated Chrome/temp-project flow with audio
  decoding/cache and PNG/MP4/ffprobe checks. Its latest run was blocked by loopback
  listen EPERM; full server-backed browser validation remains unavailable here.
- No user project files or configured playheads are used as mutable test fixtures.

Future work includes optional audio muxing and desktop packaging. None is required for the current disk project format.

## Designer: local plugin authoring

Plugin `controlsHtml` extends its panel even when the retained controls template
already contains that panel (for example Spectrum). Contributions mount before
controller setup so added inputs participate in capture/restore/reset/export.
Identical contributions to a shared panel mount once; base controls remain intact.
The Spectrum inversion regression covers checkbox capture/restore/reset; browser
coverage checks mounting and saving. After this fix, typecheck, all 178 tests,
build and changed-JavaScript syntax checks passed. Isolated browser execution
was blocked by the environment's loopback `listen EPERM` restriction.

Designer uses `@openai/codex-sdk` 0.172.0 and an installed Codex CLI 0.172.0+.
The server lazily creates one chat/staged workspace per process on the first
message. HTTP polling streams assistant messages and bounded activity to the
sidebar. Stop aborts the current SDK turn and retains edits; New chat removes
its private Codex home and staged files. Normal server shutdown does the same.
Chat is in memory, independent of project persistence, and shared by browser tabs.

The agent's working directory is `src/plugins/.designer/<uuid>/plugins`, copied
from live plugin files. An explicit named filesystem profile grants only
`:minimal` runtime reads and this exact directory's read/write access; it does
not extend workspace-write or allow root reads. Network and approval escalation
are disabled. Fresh private CODEX_HOME, ignored user config/rules, no inherited
shell environment, disabled apps/plugins/hooks/browser/other agents, and an
an explicit Rama-only MCP-server override prevent inherited user integrations. The runtime uses
copied local file-backed authentication (or OPENAI_API_KEY); sandboxed commands
cannot access that private home. Before any SDK thread is created, a disposable
`codex sandbox` probe must verify allowed internal IO and denied external reads
and writes. Unsupported platforms/probes fail closed. No sandbox fallback exists.

Only the trusted host reads real Rama source outside that copy. Review snapshots
reject symlinks, hard links, special files, control/dependency directories and
oversize files. Apply requires the exact reviewed digest, rejects external live
edits, validates an immutable source overlay with the trusted TypeScript config,
then replaces changed plugin files with rollback on publication failure and
regenerates installed.ts. Type errors leave the proposal editable. The staging
folder is ignored by git, TypeScript and Vite. Applying in dev reloads the UI and
reopens its project/Designer tab; production requires rebuild/restart. Applied
plugins are trusted application code, not sandboxed runtime extensions. TypeScript
validation cannot prove shader compilation or rendering correctness.

Designer validation: six tests cover staging/review digest, external-edit conflicts,
linked/control-file rejection, TypeScript failures, restrictive policy settings,
HTTP origin/client guards, continuing chat, Stop, reset and setup failure. They use
injected fake SDK runners and temporary plugin/project directories. Live SDK use
could not be verified in this execution environment: npm DNS is unavailable and
nested macOS sandbox activation returns `sandbox_apply: Operation not permitted`.
These conditions leave Designer disabled rather than granting broader permissions.
`npm run typecheck`, `npm test` (87 TypeScript and 90 controller/compatibility tests),
`npm run build`, the real plugin-overlay compiler check, and `node --check
tests/browser.mjs` passed. `npm run test:browser` built successfully but could not
start its isolated loopback server (`listen EPERM`); UI interaction remains
unverified in this environment.

### Live application tools

`src/shared/application-tools.ts` defines six strict, bounded tools:
get_application_state, get_scene, select_scene, set_scene_parameters, seek and
set_playback. `src/server/designer/application-routes.ts` serves a small Streamable
HTTP MCP endpoint on the existing loopback API (JSON responses, protocol
2025-06-18/2025-11-25; optional server SSE is declined with 405). Host/origin/client
checks still apply, plus a random per-process bearer token kept out of the browser
and shell environment. MCP sessions are bound to the current Designer turn epoch;
old sessions cannot target a later turn. Only Rama's explicit tool allowlist is
enabled; source filesystem permissions and disabled shell networking are unchanged.

Browser commands use an authenticated-by-origin/client registration and an
unguessable connection ID, SSE requests/cancellation and POST results, avoiding a
new WebSocket dependency. The Designer message includes its connection ID; the
broker binds the turn to that tab, never to whichever tab connected most recently.
Replies are correlated to browser/request IDs; disconnect, Stop and a 10-second
deadline reject pending calls. Expired/cancelled queued commands are skipped and
mutations are never replayed automatically. A dispatched action may already have
completed when cancellation/connection failure occurs; query state before retrying.
Connections and pending calls are bounded and closed before server shutdown.

`ApplicationState` reads live session/engine state, including unsaved controls,
selected instance, evaluated automation, playhead and playback. It does not expose
project paths/audio contents/caches. Mutations require project ID plus a current
browser-local revision; scene tools also require scene ID. Revisions exclude disk
metadata and natural playback progression, and include scene/parameter/automation
changes, selection, paused transport position and explicit transport actions.
The browser rejects mutations while loading/exporting. Parameter writes target
the selected scene only, validate the whole batch and dispatch normal DOM events
with physical numeric values, preserving controller motion anchors, nonlinear
roughness mapping, automation editing and autosave. Seek/play leave scene audition
and follow cuts normally. Native play rejection is returned to Codex.

Application changes happen immediately; source changes remain staged until Apply.
The UI shows live connection status, and SDK MCP completions appear in Activity.
Focused tests cover protocol/authentication, turn/tab isolation, reply correlation,
Stop/timeout/disconnect, strict arguments, browser delivery/expiry, source-policy
preservation, stale revisions, physical control validation, automation/autosave,
selection, seek/playback and export locks. No model API calls or user projects
are used by these tests. The browser smoke also waits for the live SSE connection.
Validation for this change: `npm run build` (including strict typecheck) and
`npm test` passed (97 TypeScript tests plus 92 controller/compatibility tests).
Focused protocol/browser/session/controller checks and JavaScript syntax checks
also passed after final cancellation/guard changes. The isolated browser smoke
could not start its server (`listen EPERM` on 127.0.0.1), so live browser/Codex
MCP integration remains unverified here. No rendering/shader/export paths changed.
