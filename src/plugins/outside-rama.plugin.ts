import type { ScenePlugin } from './types.js';
import { parameters } from './shared/cylinder-parameters.js';
import { createCylinderRenderer } from './shared/cylinder-renderer.js';
export default {
id:'cylinder',name:'Outside Rama',description:'A procedural world of metal, light, and atmosphere.',needsAudioAnalysis:false,settingsVersion:1,
family:'cylinder',panelId:'cylinder-controls',order:0,parameters,defaults:{'cyl-inside':false},
createRenderer:services=>createCylinderRenderer(services,false)
} satisfies ScenePlugin;
