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
audio decoding, worker FFT analysis, and WebCodecs encoding. There are no hosted
services, telemetry, or runtime CDN assets. The server rejects non-loopback Host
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
| `src/plugins/registry.ts` | Built-in plugin metadata and audio-analysis requirements |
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
Both headers use the shared RamaLogo: Science Gothic Bold, served from a local
font file with its OFL notice, and a cap-height-aligned SVG mark. The same mark is
the favicon: an unfilled radius-12 circle and three radius-length radial legs at
0° (up), 120° and 240°. Stroke width is 5 (twice the original 2.5), with expanded
bounds preventing clipping. Branding requires no network access at runtime.
The sidebar has Scenes, Audio, and Export tabs. Scenes contains the compact scene
list, a color chip, duplicate icon and × delete button on each card, add actions, selected-scene
settings, Cut, FPS and Reset. Double-clicking a scene name (or F2 on its card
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
All 54 numeric scene sliders expose a small Automate button while their label is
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
files; the next save writes the normalized scene. Restart the dev server to load
the expanded scene enum before saving Inside Rama scenes.
The project format supports multiple independently configured instances, with one
selected for editing. A source-timestamp cut timeline chooses one scene for each
video frame; optional cut transitions composite complete scene frames.

Vite's `virtual:rama-engine` assembles cylinder-stars → floating-cylinder →
visualizer → video-muxer → exports → bridge into one function scope. This preserves
the renderer's shared lexical bindings without eval, script injection, or wholesale
shader changes. The fixed Derelict spectrum script and localStorage script are
excluded. The function is initialized once for the application lifetime.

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
suppressing notifications during restore/export. Its TS interface is the migration
boundary; renderer implementation is still JavaScript. The session installs a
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
masking, and cylinder/spectrum compositing remain shared legacy engine internals.
The registry is an initial built-in adapter, not a dynamic third-party plugin API.
New plugin IDs currently require schema, registry, UI/dock, dispatch and compositing
integration. Later extraction can give each plugin its own renderer lifecycle.

Detailed unchanged cylinder/material/geometry contracts remain documented in the
[AGENTS.md](AGENTS.md). The unused standalone snapshot, fixed MP3/FFT inputs and
localStorage implementation have been removed; no renderer shaders changed in the
repository cleanup.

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

Future work includes optional audio muxing, a general renderer plugin lifecycle
and desktop packaging. None is required for the current disk project format.
