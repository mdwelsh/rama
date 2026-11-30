import type { ScenePlugin } from './types.js';
import { parameters } from './shared/cylinder-parameters.js';
import { createCylinderRenderer } from './shared/cylinder-renderer.js';
export default {
id:'inside-rama',name:'Inside Rama',description:'Explore the Rama interior with a free camera.',needsAudioAnalysis:false,settingsVersion:1,
family:'cylinder',panelId:'cylinder-controls',order:1,parameters,defaults:{'cyl-inside':true,'cyl-style':'9'},
createRenderer:services=>createCylinderRenderer(services,true)
} satisfies ScenePlugin;
