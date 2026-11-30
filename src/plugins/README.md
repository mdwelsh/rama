# Scene modules

The installed scenes are `outside-rama.plugin.ts` (storage ID `cylinder`),
`inside-rama.plugin.ts`, and `spectrum.plugin.ts`. Both Rama entries reuse the
camera, geometry and shader helpers in `shared/`; they do not depend on one another.
Spectrum's renderer and shaders are in `spectrum/`.

Slowness landscape entries (`concrete`, `barren`, `snowscape`, `oceanic`,
`synthwave`, `alien`, `sphere`) share helpers in `landscape/`, with laser/glass
selected per scene. Death Process entries (`ember-mandala`, `hypercube`,
`spectrum-lines`, `spectrum-terrain`) share helpers in `death-process/`.
`text.plugin.ts` and `text/` provide one text renderer covering both source apps.
Each entry can be removed independently; keep its shared helpers while other
entries use them. `shared/renderer-pool.ts` owns reference-counted GPU resources.

Add a direct child named `your-mode.plugin.ts` exporting a default object that
`satisfies ScenePlugin` from `types.ts`. Run `npm run dev` again. Discovery also
runs before typecheck, tests and builds; do not edit generated `installed.ts`.
Remove the entry to uninstall a scene type. Remove private helper files only when
no remaining module imports them. Saved instances of unavailable types retain
parameters, automation and cuts, and preview as black until reinstalled.

An entry supplies:

- A unique stable lowercase/hyphen `id`, name, description, settingsVersion `1`,
  display order, and whether it requires audio analysis.
- `family` and `panelId`. Use your own family/panel IDs for new scenes. Built-in
  Rama entries share the cylinder compatibility panel.
- `parameters` with unique control IDs, names, physical min/max/step and pluginId.
  These declare automation bounds. IDs shared across plugins must have equal bounds.
- Optional `controlsHtml` for a panel, `numericDefaults` for numeric controls and
  `defaults` for selectors/checkboxes. Numeric controls need matching range inputs
  and `output[for="control-id"]`; selectors need valid options. Declare numeric
  defaults for every numeric control. Use globally unique IDs for private controls.
- Optional `prepare()` for local asynchronous assets. The studio awaits preparation
  before renderer construction; failed preparation is reported without preventing
  other plugins from initializing. `updateControls(context)` updates dependent UI.
  Optional `prepareState(state)` loads scene-specific resources before export.
  Optional `captureState()`/`restoreState(state,context)` preserve plugin motion
  anchors using the validated scene state fields.
- `createRenderer(services)`, returning `frame(time)`, `draw(time,width,height,frame)`
  and `dispose()`, with optional environment/laser passes. The service settings
  contain the selected instance's physical values; `$` resolves mounted controls.
  `sceneFrame()` supplies neutral compositor defaults. Color-only shaders leave
  `writesMask` false. Only shaders that also declare/write occupancy at location 1
  set `writesMask: true`; the host clears both targets and selects matching draw
  buffers per scene. `integrateControl(id,from,to)`
  integrates the selected instance's automation lane (or its constant setting).
  `isExporting()` selects export-quality cache sizes. The host owns framebuffers,
  output size, transitions, bloom and export timing; draw into the current target.

Keep modules free of top-level DOM/WebGL work: the local Node server also imports
metadata to validate projects. Allocate resources inside the factory. Scene
animation must be a function of the supplied source timestamp, including after
backward seeks and during exports. Release owned GPU resources in `dispose()`.
The host currently initializes installed factories once for the application lifetime.

Designer stages this directory beneath `.designer/` (excluded from discovery,
TypeScript and Vite watching). Edit only plugin source/assets in that staged copy;
do not edit `installed.ts`, configuration, dot directories or dependencies. The
host generates discovery and checks TypeScript when the user applies changes.
Use safe entry filenames containing only letters, digits, dots, hyphens or
underscores. Helpers should be local relative imports; no new npm dependencies.

This is a trusted source-module extension point. There is no runtime installer,
module sandbox or arbitrary state/version migration API. The compatibility control
adapter and shared framebuffer/export host remain JavaScript; scene implementations
are strictly checked TypeScript, including their GLSL source strings.
