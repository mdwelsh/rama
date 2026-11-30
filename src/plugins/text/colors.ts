export const TEXT_STYLES=['laser','flat','neon','outline'] as const;
export const TEXT_PALETTES:Record<string,[number[],number[]]>={
  red:[[1,.136,.108],[1,.008,.012]],crimson:[[.65,.025,.08],[.8,.002,.025]],
  white:[[1,1,1],[.75,.85,1]],gray:[[.52,.56,.62],[.34,.42,.55]],
  amber:[[1,.58,.08],[1,.22,.005]],green:[[.2,1,.35],[.01,.8,.12]],
  cyan:[[.1,.9,1],[.005,.55,1]],blue:[[.15,.35,1],[.01,.08,1]],
  purple:[[.65,.25,1],[.3,.015,1]],pink:[[1,.15,.6],[1,.005,.28]],
};
export function textColorHex(palette:string,custom:string):string{
  if(palette==='custom'&&/^#[\da-f]{6}$/i.test(custom))return custom;
  const rgb=(TEXT_PALETTES[palette]??TEXT_PALETTES.red)[0];
  return '#'+rgb.map(channel=>Math.round(channel*255).toString(16).padStart(2,'0')).join('');
}
