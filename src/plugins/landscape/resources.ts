export const images = {} as Record<'concrete'|'mud'|'snow', HTMLImageElement>;
let pending: Promise<void> | undefined;
export function prepareLandscape(): Promise<void> {
  return pending ??= Promise.all(([
    ['concrete','concrete.png'], ['mud','cracked-mud.png'], ['snow','windswept-snow.png'],
  ] as const).map(async ([key,file]) => {
    const image = new Image();
    image.src = `/plugin-assets/landscape/${file}`;
    await image.decode();
    images[key] = image;
  })).then(() => {});
}
