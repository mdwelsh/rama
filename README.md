# Rama Video Studio

![Rama Studio screenshot](docs/images/rama-studio.png)

Rama lets you build videos synced to music (or anything else) using WebGL shaders.
It is designed to be run completely locally, all project files saved to your computer. The Text plugin downloads selected
fonts from Google Fonts; the rest of the app runs locally.

## Run locally

Requires Node.js 20+ and npm. Use a recent Chrome for WebGL 2 preview and
WebCodecs H.264 video export.

```sh
npm ci
npm run dev
```

Open **http://localhost:3000**. The development command starts the local API and
Vite together. You do not need a separate frontend process. After server or
project-schema code changes, stop and restart this command; frontend changes
reload automatically.

For a built application:

```sh
npm run build
npm start
```

The home page lists available projects, the project directory path, and a **New
project** button. Double-click a project name to rename it (Enter/click away saves;
Escape cancels). Use the overlapping-squares icon to duplicate the entire project,
including its audio, scenes, cuts and automation, into an independent folder.
Use the arrow to open a project, then use the **Audio** sidebar tab to import a track. The **Scenes** tab
contains the scene list and the selected scene’s settings below it. Each scene
has a unique muted color chip saved with the project and an **×** button to delete
it. You can remove all scenes; add a scene to restore preview and exports.
Screenshot/video controls are in the **Export** tab. The audio scrubber sits at the bottom of the viewer. In fullscreen it auto-hides;
move the pointer to the bottom edge to reveal it. It stays visible while you use it. Its waveform shows
the track’s amplitude, with the played section highlighted and faint estimated
beat lines behind it. Use **−/+** to zoom, **Fit** to show the whole track,
**Scroll** to pan, and **⌖** to recenter on the playhead. Zoom reaches 64×; source
and export times remain unchanged. Manual scrolling suspends playback following
until you zoom, Fit, or recenter. The small buttons
at the top right switch between fullscreen, standard, and 16:9 letterboxed preview.
Choose **Outside Rama** or **Inside Rama** from the scene plugin menu for exterior
or interior views. Each is a separate scene type; there is no inside-view checkbox.
New Inside Rama scenes start with the Rama interior and its free camera controls.
Existing inside scenes migrate automatically with their settings and custom names
preserved.

Each scene instance retains its own settings, including separate instances of the same plugin. Select a scene
to preview or export it. Use the overlapping-squares icon on a scene card to
duplicate its parameters with a fresh color; cuts and automation are not copied.
The copy appears next to the source and is selected for editing. Double-click a
scene name to rename it; Enter or clicking away saves, and Escape cancels. Reset affects
the selected scene only.

To switch scenes during a video, seek to the desired audio time, select a scene,
and click **Cut** in the Scenes tab. Its colored flag and vertical line appear in
the scrubber. Cuts autosave with the project, follow zoom/pan, and apply during
playback, seeking and exports. Selecting a scene pauses playback so you can preview
it before cutting; play or seek to follow the timeline again. Before the first
cut the starting scene plays. The first scene automatically gets a cut at 0:00;
older projects receive this opening cut once as well.
Click a cut flag to select it. Drag its **↔** handle to move it, or click the
small **×** next to the selected flag to remove it. Moves respect the current
zoom and scroll window and save on release; Escape cancels a drag. Moving onto
another cut replaces it. You can also move or delete the opening cut.
Cutting again at the same time replaces that cut. Deleting a scene removes its
cuts. With no cuts, preview and export continue to use the selected scene.

Clicking a cut flag also opens its transition pane. Choose **None**, **Crossfade**,
**Bloom**, or a directional **Swipe**, and set its duration. The transition is centered
on the cut, and both scenes continue animating. Bloom has a **0.25×–4×** strength
slider. A **T** marks flags with transitions. Press **Space** to play/pause when you
are not editing an input.

Hover a numeric scene parameter or its slider and click **Automate** to open its
lane above the scrubber. A red curve icon beside a parameter name indicates
automation is applied. Click the red line to add anchors, then drag a red point
horizontally to change its time or vertically to change its value. Dragged points
stay between their neighbors, separated by at least a one-microsecond gap. Straight lines
between anchors control the parameter during playback, seeking and exports. The
editor follows the scrubber's zoom/scroll. **Delete anchor** removes a selected
point, **×** hides the editor while keeping automation active, and **Remove
automation** returns to the original value. Each scene instance keeps independent
curves.

Edits autosave after approximately 600 ms; save status appears under the project name.
**Cmd/Ctrl+S** can also flush pending edits immediately. The project sidebar
contains the RAMA header, project name, GitHub link, trash button, and **Home**.
The trash button asks for confirmation before permanently deleting the project and
its audio/settings/backups. Cancel or Escape keeps it. Confirm returns to the library.
Both Home and project headers link to the GitHub repository. Home saves the current project, stops its audio, and returns to the
project list. A failed save keeps the project and its edits open and reports the
error; use Retry before closing.

## Designer

The **Designer** sidebar tab chats with local Codex to create or modify scene
plugins. Install dependencies with `npm install`, install Codex CLI **0.172.0+**,
then sign in with file-backed credentials:

```sh
codex -c 'cli_auth_credentials_store="file"' login
```

Alternatively start Rama with `OPENAI_API_KEY` set. Restart `npm run dev` after
installing the SDK/CLI. `RAMA_CODEX_PATH` can specify a Codex executable outside
your PATH. Designer currently supports macOS and Linux where Codex's filesystem
sandbox is available; it refuses to start if its isolation check fails.

Describe a change, use **Stop** to interrupt, and inspect **Plugin changes**.
**Apply plugin changes** checks TypeScript and publishes the reviewed files to
`src/plugins/`. In development the app reloads and reopens the project; a built
app needs `npm run build` and a restart. A failed validation preserves staged
edits so you can ask Codex to fix them. **New chat** discards that staged workspace.
Chat and staged work are shared by tabs connected to the same Rama process and
are cleared when the server shuts down normally.

Designer also has private local tools for the live app. Once **Live app connected**
appears, try “What settings does this scene have?”, “Select my Spectrum scene and
set Gain to 1.5”, or “Seek to 20 seconds and pause.” Codex can inspect scene
parameters/automation, select scenes, set existing controls, seek and play/pause.
Application actions update the sending browser tab immediately and use normal
autosave; **Apply plugin changes** is only for source edits. A control must belong
to the selected scene and pass its bounds/type/option checks. Export/loading locks
and revision checks prevent conflicting edits. Playback may require an initial
click in the browser. Closing/reloading the sending tab disconnects that turn's
tools; a later message can bind to the newly connected tab.

Codex shell tools receive read/write access only to a staged copy of `src/plugins/`,
plus essential OS runtime reads. They have no shell network, parent-directory,
project-file or credential-file access, and no approval escalation. The only MCP
server enabled is Rama's private, authenticated application-tool broker; other
apps/MCP integrations remain disabled. No global Codex configuration is modified.
The trusted Rama server performs validation and applies reviewed plugin files;
it never grants Codex access to the rest of the repository. Applied plugins run
as trusted Rama source code. The editing sandbox does not sandbox plugin runtime.

## Project files

By default, projects are stored in `projects/` next to this README:

```text
projects/<project UUID>/
  project.rama.json
  project.rama.json.bak
  assets/<audio SHA-256>.mp3
  cache/<audio SHA-256>-<analysis version>.bin
  cache/<audio SHA-256>-<analysis version>.json
  cache/<audio SHA-256>-pcm-minmax-8192-v1.json
```

The manifest is readable JSON. The backup contains the previous saved revision.
Audio is copied into the project; keep the entire project folder together when
moving or backing it up. Caches can be deleted and will regenerate when opened. Existing projects generate
the waveform on first open.
Audio replacements retain previous assets, so backups remain usable.

The home page lists project folders in this local library. To bring an existing
Rama project into the library, copy its UUID folder into `projects/`. This first
version does not offer arbitrary filesystem browsing or a single-file archive.

To use another project library or port:

```sh
RAMA_PROJECTS_DIR=/absolute/path/to/my-projects PORT=3001 npm run dev
```

Equivalent environment variables work with `npm start`. The server binds only to
`127.0.0.1`. The browser accesses project files through the local API.

The RAMA logo uses a locally bundled Science Gothic Bold font. Its three-legged
circle mark appears in both headers and as the favicon; no remote font requests
are required. Attribution and font licensing are in `THIRD_PARTY_NOTICES.md`.

The Text plugin uses `react-fontpicker-ts` to browse Google Fonts. Run `npm install`
after updating to install the picker dependency, then restart `npm run dev`. Without
the package installed, a plain font-family field keeps the editor usable. The
selected family is saved with each scene. Fonts load on demand; preview uses a
fallback during loading and shows Retry if downloading fails. PNG/video export
waits for fonts used in its range and can be cancelled while waiting. First use of
a font requires access to Google Fonts. The RAMA logo remains bundled locally.

## Current scope

- **Outside Rama**, **Inside Rama**, and **Spectrum tunnel**.
- Slowness landscapes: **Concrete**, **Barren**, **Snowscape**, **Oceanic**,
  **Synthwave**, **Alien planet**, and **Reflective sphere**, with laser/glass tesseracts.
- Death Process modes: **Ember Mandala**, **Hypercube**, **Spectrum lines**, and
  **Spectrum terrain** (wiremesh, skyscrapers or city lights).
- One **Text** plugin with a searchable Google Fonts picker; laser, flat, neon and outline styles; custom
  text/colors and signal effects. Each scene keeps independent text and parameters.
- Multiple independent scene instances with timestamp cuts for preview/export sequencing.
- Audio import: MP3, WAV, FLAC, OGG, M4A, AAC, Opus, and WebM, subject to browser decoding support.
- Track-wide spectrum analysis in a worker, cached on disk by audio hash and algorithm version.
- Existing square/1080p PNG snapshots and silent 1080p60 H.264 MP4 exports.
- Project state includes parameters, camera pose, motion anchors, output precision,
  playhead, export range, starting scene, colors, cuts, and parameter automation. It does not use browser localStorage.

There is no general layer editor, third-party plugin installer, audio muxing,
Save As, or desktop packaging yet. Tracks are decoded into memory; imports are
limited to 512 MB. The new FFT implementation is deterministic but does not claim
to reproduce the old bundled Derelict spectrum generator.

Scene renderers, shaders and camera logic use strict TypeScript in `src/plugins/`.
Shared transport/compositing/export compatibility code remains JavaScript behind
a Vite adapter. See [the plugin guide](src/plugins/README.md) for adding/removing modes.

## Repository layout

- `src/client/`: React studio UI, audio decoding and session state.
- `src/server/`: local API and filesystem project storage.
- `src/shared/`: validated project format, timeline and analysis logic.
- `src/engine/`: renderer controls and studio adapter.
- `src/plugins/`: independent scene entries, renderer factories, shaders and shared utilities.
- Root `visualizer.js`, `video-muxer.js` and `exports.js`: shared compositor/transport/export host assembled by Vite.
- `public/`: logo and locally served font, including its license.
- `tests/`: project/API, renderer/controller and browser checks.

`projects/` is local user data and is preserved but excluded from Git. `node_modules/`
and `dist/` are generated, ignored directories; `npm ci` installs dependencies and
`npm run build` recreates production output. No bundled soundtrack, fixed FFT cache,
standalone Derelict snapshot or browser-localStorage implementation is required.

## Validation

```sh
npm run typecheck
npm test
npm run build
npm run test:browser
npm run test:plugins:browser
```

The browser smoke test requires installed Google Chrome and `ffprobe` on PATH.
It creates a separate browser profile and temporary project library; it exercises
New/autosave/Open, independent instances, WAV import/analysis, WebGL initialization,
PNG export, and MP4/cancellation when the encoder is available. Set
`RAMA_KEEP_TEST_FILES=1` to retain its artifacts.

The imported-mode browser suite checks every plugin, text fonts/styles/effects,
seeking and compositing with embedded local assets and generated analysis.

Current validation: typecheck, production build and Node tests pass, including
plugin-removal builds and project deletion checks.
Renderer checks use the active project adapter; API tests use temporary project
libraries. The full browser suite requires permission to bind a loopback port and
launch its isolated Chrome instance; these operations are restricted in the current
agent environment. See DESIGN.md for the recorded browser and export checks.

See [DESIGN.md](DESIGN.md) for architecture and extension points, and
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for retained rendering attributions.
