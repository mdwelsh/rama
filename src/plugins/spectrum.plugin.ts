import type { ScenePlugin } from './types.js';
import { parameters } from './spectrum/parameters.js';
import { createSpectrumRenderer } from './spectrum/renderer.js';
export default {id:'spectrum',name:'Spectrum tunnel',description:'A frequency-driven tunnel that follows your soundtrack.',needsAudioAnalysis:true,settingsVersion:1,family:'spectrum',panelId:'spectrum-controls',order:2,parameters,
    defaults:{'spectrum-invert-palette':false},
    controlsHtml:'<div class="plugin-controls"><label><input id="spectrum-invert-palette" type="checkbox"> Invert palette</label></div>',
    createRenderer:createSpectrumRenderer
} satisfies ScenePlugin;
