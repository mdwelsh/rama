import { installedPlugins } from './installed.js';
import type { ScenePlugin } from './types.js';
export type PluginDefinition = ScenePlugin;
export const plugins: readonly ScenePlugin[] = [...installedPlugins].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
const byId = new Map<string, ScenePlugin>();
for (const plugin of plugins) {
  if (!/^[a-z][a-z0-9-]*$/.test(plugin.id) || byId.has(plugin.id)) throw new Error(`Invalid or duplicate scene plugin: ${plugin.id}`);
  byId.set(plugin.id, plugin);
}
export const pluginFor = (id: string): ScenePlugin | undefined => byId.get(id);
