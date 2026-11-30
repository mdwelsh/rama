import { plugins, pluginFor } from '../plugins/registry.js';
import type { Parameter } from '../plugins/types.js';
export type { Parameter };
// Shared parameter IDs must describe the same physical value in every owner.
export const parameterById = new Map<string, Parameter>();
for (const plugin of plugins) for (const parameter of plugin.parameters) {
  const previous = parameterById.get(parameter.id);
  if (previous && (previous.min !== parameter.min || previous.max !== parameter.max || previous.step !== parameter.step)) throw new Error(`Conflicting scene parameter: ${parameter.id}`);
  if (!previous) parameterById.set(parameter.id, parameter);
}
export const parameters: readonly Parameter[] = [...parameterById.values()].sort((a,b) => (a.pluginId === 'spectrum' ? 0 : 1) - (b.pluginId === 'spectrum' ? 0 : 1));
export function parameterBelongsToPlugin(parameter: Parameter, pluginId: string): boolean {
  return pluginFor(pluginId)?.parameters.some(candidate => candidate.id === parameter.id) ?? false;
}
