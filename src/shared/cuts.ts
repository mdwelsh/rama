import { z } from 'zod';
export const transitionTypes = ['none', 'crossfade', 'swipe-up', 'swipe-left', 'swipe-down', 'swipe-right', 'bloom'] as const;
export const transitionSchema = z.object({ type: z.enum(transitionTypes), duration: z.number().finite().min(.01).max(86400), strength: z.number().finite().min(.25).max(4).optional() });
export type CutTransition = z.infer<typeof transitionSchema>;
export type SceneCut = { time: number; sceneId: string; transition?: CutTransition };
export type TransitionPlan = { baseSceneId: string | null; layers: { sceneId: string; type: CutTransition['type']; progress: number; strength?: number }[] };

// Compose overlapping windows in cut order. A later completed or immediate cut
// replaces earlier blends. Source timestamps make seeking/export reproducible.
export function transitionPlanAt(time: number, initialSceneId: string | null, cuts: readonly SceneCut[]): TransitionPlan {
  let baseSceneId = initialSceneId;
  let layers: TransitionPlan['layers'] = [];
  for (const cut of cuts) {
    const effect = cut.transition;
    if (!effect || effect.type === 'none') {
      if (time >= cut.time) { baseSceneId = cut.sceneId; layers = []; }
      continue;
    }
    const progress = (time - cut.time) / effect.duration + .5;
    if (progress >= 1) { baseSceneId = cut.sceneId; layers = []; }
    else if (progress > 0 && (layers.length || baseSceneId !== cut.sceneId)) layers.push({ sceneId: cut.sceneId, type: effect.type, progress, ...(effect.strength===undefined?{}:{strength:effect.strength}) });
  }
  return { baseSceneId, layers };
}
export const MAX_SCENE_CUTS = 10000;

// Cuts take effect at their exact source timestamp, independent of seek history.
export function sceneAt(time: number, initialSceneId: string | null, cuts: readonly SceneCut[]): string | null {
  let low = 0, high = cuts.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (cuts[middle].time <= time) low = middle + 1;
    else high = middle;
  }
  return low ? cuts[low - 1].sceneId : initialSceneId;
}
export function putCut(cuts: readonly SceneCut[], cut: SceneCut): SceneCut[] {
  return [...cuts.filter(existing => Math.abs(existing.time - cut.time) > 1e-6), cut].sort((a, b) => a.time - b.time);
}
export function visibleCuts(cuts: readonly SceneCut[], start: number, end: number) {
  return end > start ? cuts.filter(cut => cut.time >= start && cut.time <= end)
    .map(cut => ({ ...cut, position: (cut.time - start) / (end - start) * 100 })) : [];
}

// Moving onto another cut replaces it, matching insertion at an existing time.
export function moveCut(cuts: readonly SceneCut[], from: number, to: number): SceneCut[] | readonly SceneCut[] {
  const cut = cuts.find(candidate => candidate.time === from);
  if (!cut || !Number.isFinite(to) || to < 0 || to > 86400 || from === to) return cuts;
  return putCut(cuts.filter(candidate => candidate !== cut), { ...cut, time: to });
}
export function dragCutTime(time: number, deltaX: number, width: number, start: number, end: number, duration: number): number {
  if (width <= 0 || end <= start || duration <= 0) return time;
  return Math.max(start, Math.min(end, duration, time + deltaX / width * (end - start)));
}
