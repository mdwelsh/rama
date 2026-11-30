import type { PluginId } from '../shared/project';

export interface PluginDefinition {
  id: PluginId;
  name: string;
  description: string;
  needsAudioAnalysis: boolean;
  settingsVersion: 1;
}
export const plugins: readonly PluginDefinition[] = [
  { id: 'cylinder', name: 'Outside Rama', description: 'A procedural world of metal, light, and atmosphere.', needsAudioAnalysis: false, settingsVersion: 1 },
  { id: 'inside-rama', name: 'Inside Rama', description: 'Explore the Rama interior with a free camera.', needsAudioAnalysis: false, settingsVersion: 1 },
  { id: 'spectrum', name: 'Spectrum tunnel', description: 'A frequency-driven tunnel that follows your soundtrack.', needsAudioAnalysis: true, settingsVersion: 1 },
];
export const pluginFor = (id: PluginId) => plugins.find(plugin => plugin.id === id)!;
