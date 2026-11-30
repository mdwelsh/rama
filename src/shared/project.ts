import { z } from 'zod';
import { plugins as installedPlugins, pluginFor } from '../plugins/registry.js';
import { automationLaneSchema } from './automation.js';
import { parameterById, parameterBelongsToPlugin } from './parameters.js';
import { MAX_SCENE_CUTS, putCut, transitionSchema } from './cuts.js';
import { assignSceneColors, SCENE_COLORS } from './scene-colors.js';

export const pluginIds: readonly string[] = installedPlugins.map(plugin => plugin.id);
export type PluginId = string;
const vector = z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]);
const anchor = z.object({ time: z.number().min(0).max(86400), angle: z.number().finite() });
export const pluginStateSchema = z.object({
  controls: z.record(z.union([z.number().finite(), z.string().max(10000), z.boolean()])),
  camera: z.object({ position: vector, forward: vector, up: vector }).optional(),
  rotation: z.object({ time: z.number().min(0).max(86400), angles: vector }).optional(),
  orbit: anchor.optional(),
  insideOrbit: anchor.optional(),
});
export type PluginState = z.infer<typeof pluginStateSchema>;
export const audioSchema = z.object({
  name: z.string().min(1).max(255),
  hash: z.string().regex(/^[a-f0-9]{64}$/),
  file: z.string().regex(/^assets\/[a-f0-9]{64}\.(mp3|wav|flac|ogg|m4a|aac|opus|webm)$/),
  duration: z.number().positive().max(86400),
}).refine(audio => audio.file.startsWith(`assets/${audio.hash}.`), 'Audio hash and filename disagree');
export const projectSchema = z.object({
  schemaVersion: z.literal(1),
  id: z.string().uuid(),
  name: z.string().trim().min(1).max(120),
  revision: z.number().int().nonnegative(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  audio: audioSchema.nullable(),
  plugins: z.array(z.object({
    id: z.string().uuid(),
    pluginId: z.string().regex(/^[a-z][a-z0-9-]*$/).max(100),
    name: z.string().trim().min(1).max(120),
    color: z.string().regex(/^#[a-f0-9]{6}$/i).transform(value => value.toLowerCase()).optional(),
    settingsVersion: z.literal(1),
    state: pluginStateSchema,
    automation: z.record(automationLaneSchema).default({}),
  }).transform(plugin => {
    if (!['cylinder','inside-rama'].includes(plugin.pluginId)) return plugin;
    const inside = plugin.pluginId === 'inside-rama' || plugin.state.controls['cyl-inside'] === true;
    const pluginId = inside ? 'inside-rama' as const : 'cylinder' as const;
    const legacyName = /^Floating cylinder( copy(?: \d+)?)?$/i.exec(plugin.name);
    return { ...plugin, pluginId, name: legacyName ? `${inside ? 'Inside Rama' : 'Outside Rama'}${legacyName[1] ?? ''}` : plugin.name,
      state: { ...plugin.state, controls: { ...plugin.state.controls, 'cyl-inside': inside } } };
  })).max(100),
  activePluginId: z.string().uuid().nullable(),
  initialSceneId: z.string().uuid().nullable().optional(),
  cutsVersion: z.literal(1).optional(),
  cuts: z.array(z.object({ time: z.number().finite().min(0).max(86400), sceneId: z.string().uuid(), transition: transitionSchema.optional() })).max(MAX_SCENE_CUTS).default([]),
  output: z.object({ highPrecision: z.boolean() }),
  editor: z.object({
    playbackTime: z.number().min(0).max(86400),
    clipRange: z.object({ start: z.number().min(0).max(86400), end: z.number().min(0).max(86400).nullable() }),
  }),
}).superRefine((project, ctx) => {
  if (new Set(project.plugins.map(p => p.id)).size !== project.plugins.length)
    ctx.addIssue({ code: 'custom', message: 'Plugin instance IDs must be unique' });
  if (project.plugins.length ? !project.plugins.some(p => p.id === project.activePluginId) : project.activePluginId !== null)
    ctx.addIssue({ code: 'custom', message: 'Active plugin must belong to the project' });
  for (const plugin of project.plugins) for (const [id, lane] of Object.entries(plugin.automation)) {
    if (!pluginFor(plugin.pluginId)) continue; // Preserve unavailable plugins for later reinstallation.
    const parameter = parameterById.get(id);
    if (!parameter || !parameterBelongsToPlugin(parameter, plugin.pluginId) || [lane.base, ...lane.points.map(point => point.value)].some(value => value < parameter.min || value > parameter.max))
      ctx.addIssue({ code: 'custom', message: 'Invalid automated scene parameter or value' });
  }
  const ids = new Set(project.plugins.map(plugin => plugin.id));
  const initial = project.initialSceneId === undefined ? project.activePluginId : project.initialSceneId;
  if (project.plugins.length ? !initial || !ids.has(initial) : initial !== null)
    ctx.addIssue({ code: 'custom', message: 'Starting scene must belong to the project' });
  for (let index = 0; index < project.cuts.length; index++) {
    const cut = project.cuts[index];
    if (!ids.has(cut.sceneId)) ctx.addIssue({ code: 'custom', message: 'Cut scene must belong to the project' });
    if (index && cut.time <= project.cuts[index - 1].time + 1e-6)
      ctx.addIssue({ code: 'custom', message: 'Cuts must have distinct, increasing times' });
  }
  const colors = project.plugins.flatMap(plugin => plugin.color ? [plugin.color] : []);
  if (new Set(colors).size !== colors.length)
    ctx.addIssue({ code: 'custom', message: 'Scene colors must be unique within a project' });
  const { start, end } = project.editor.clipRange;
  if (end !== null && end < start + .1 - 1e-7)
    ctx.addIssue({ code: 'custom', message: 'Export range must be at least 0.1 seconds' });
}).transform(project => {
  const plugins = assignSceneColors(project.plugins);
  const cuts = project.cutsVersion === undefined && plugins.length && project.cuts.length < MAX_SCENE_CUTS && !project.cuts.some(cut => cut.time <= 1e-6)
    ? putCut(project.cuts, { time: 0, sceneId: plugins[0].id }) : project.cuts;
  return { ...project, plugins, cuts, cutsVersion: 1 as const,
    initialSceneId: project.initialSceneId === undefined ? project.activePluginId : project.initialSceneId };
});
export type Project = z.infer<typeof projectSchema>;
export type AudioAsset = z.infer<typeof audioSchema>;
export type ProjectSummary = Pick<Project, 'id' | 'name' | 'updatedAt' | 'revision'>;
export const ANALYSIS_VERSION = 'fft-hann-2048-log96-32hz-v1';
export const analysisSchema = z.object({
  version: z.literal(ANALYSIS_VERSION),
  bands: z.literal(96), fps: z.literal(32),
  frames: z.number().int().positive().max(86400 * 32 + 1),
});
export type AnalysisMetadata = z.infer<typeof analysisSchema>;
export type AudioAnalysis = AnalysisMetadata & { samples: Uint8Array };

export function createProject(name: string): Project {
  const now = new Date().toISOString(), instanceId = crypto.randomUUID(), first=installedPlugins[0];
  return projectSchema.parse({
    schemaVersion: 1, id: crypto.randomUUID(), name, revision: 0, createdAt: now, updatedAt: now,
    audio: null, plugins: first ? [{ id: instanceId, pluginId: first.id, name: first.name, color: SCENE_COLORS[0], settingsVersion: 1, state: { controls: {} } }] : [],
    activePluginId: first ? instanceId : null, cutsVersion: 1, cuts: first ? [{ time: 0, sceneId: instanceId }] : [], output: { highPrecision: false },
    editor: { playbackTime: 0, clipRange: { start: 0, end: null } },
  });
}
