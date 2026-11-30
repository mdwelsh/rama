// A muted rainbow, spread around the hue wheel so adjacent additions contrast.
// There are enough distinct swatches for the project's 100-scene limit.
export const SCENE_COLORS: readonly string[] = Object.freeze(Array.from({ length: 100 }, (_, index) => {
  const hue = index * 137.507764 % 360, saturation = .3, lightness = .6 + Math.floor(index / 36) * .025;
  const amplitude = saturation * Math.min(lightness, 1 - lightness);
  const channel = (offset: number) => {
    const k = (offset + hue / 30) % 12;
    const value = lightness - amplitude * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(value * 255).toString(16).padStart(2, '0');
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}));

export function nextSceneColor(colors: Iterable<string>): string {
  const used = new Set(colors);
  const color = SCENE_COLORS.find(candidate => !used.has(candidate));
  if (!color) throw new Error('All scene colors are in use.');
  return color;
}
export function assignSceneColors<T extends { color?: string }>(scenes: readonly T[]): (T & { color: string })[] {
  const used = new Set(scenes.flatMap(scene => scene.color ? [scene.color] : []));
  return scenes.map(scene => {
    const color = scene.color ?? nextSceneColor(used);
    used.add(color);
    return { ...scene, color };
  });
}
