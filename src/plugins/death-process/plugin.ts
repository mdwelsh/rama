import type {ScenePlugin} from '../types.js';
import {rendererPool} from '../shared/renderer-pool.js';
import {sceneFrame} from '../types.js';
import {controls} from './controls.js';
import {createDeathRenderer} from './renderer.js';
const acquire=rendererPool(createDeathRenderer);
export function deathPlugin(id:string,name:string,mode:string,order:number):ScenePlugin {
  const owns=(key:string)=>key.startsWith('dp-'+mode+'-')||['dp-beat-pulse','dp-audio-sync','dp-beat-tempo'].includes(key)||(mode==='mandala'&&['dp-fold-control','dp-arm-control','dp-auto-arms'].includes(key));
  return {
    id,name,description:`Death Process ${name.toLowerCase()}, driven by the project soundtrack.`,family:'death-process',panelId:'death-controls',order,settingsVersion:1,needsAudioAnalysis:true,
    controlsHtml:controls.controlsHtml,
    numericDefaults:Object.fromEntries(Object.entries(controls.numericDefaults).filter(([key])=>owns(key))),
    defaults:Object.fromEntries(Object.entries(controls.defaults).filter(([key])=>owns(key))),
    parameters:controls.parameters.filter(parameter=>owns(parameter.id)).map(parameter=>({...parameter,pluginId:id})),
    updateControls({$}){
      for(const key of [...Object.keys(controls.numericDefaults),...Object.keys(controls.defaults)])$(''+key).closest('label')!.hidden=!owns(key);
      if(mode==='mandala')$('dp-arm-control').disabled=$('dp-auto-arms').checked;
      if(mode==='terrain')$('dp-terrain-windows').closest('label')!.hidden=$('dp-terrain-geometry').value!=='city';
      $('dp-beat-tempo').disabled=$('dp-audio-sync').checked;
    },
    createRenderer(services){
      const renderer=acquire(services);
      return {frame:()=>sceneFrame(),draw:(time,width,height)=>renderer.value.draw(mode,time,width,height),dispose:renderer.release};
    },
  };
}
