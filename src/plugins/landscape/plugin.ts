import type {ScenePlugin,RenderServices} from '../types.js';
import {rendererPool} from '../shared/renderer-pool.js';
import {sceneFrame} from '../types.js';
import {editLandscapeMotion,restoreLandscapeMotion,captureLandscapeMotion} from './motion.js';
import {controls} from './controls.js';
import {prepareLandscape} from './resources.js';
import {createLandscapeRenderer} from './renderer.js';
const acquire=rendererPool(services=>createLandscapeRenderer(services,'concrete'));
export function landscapePlugin(id:string,name:string,order:number):ScenePlugin {
  return {
    id,name,description:`Slowness ${name.toLowerCase()} with laser or glass tesseract.`,settingsVersion:1,needsAudioAnalysis:false,
    family:'landscape',panelId:'landscape-controls',order,...controls,
    parameters:controls.parameters.map(parameter=>({...parameter,pluginId:id})),
    prepare:prepareLandscape,
    captureState:captureLandscapeMotion,restoreState:restoreLandscapeMotion,
    updateControls(context) {
      const {$}=context;editLandscapeMotion(context);
      $('sl-camera-distance').max=id==='sphere'?240:30;
      const show=(keys:string[],visible:boolean)=>{for(const key of keys)$('sl-'+key).closest('label')!.hidden=!visible;};
      show(['mountain-height','mountain-distance'],['barren','snowscape','alien'].includes(id));
      show(['crack-scale','sky-ochre'],id==='barren');
      show(['aurora-glow','aurora-speed','ice-sheen'],id==='snowscape');
      show(['wave-speed'],id==='oceanic');
      show(['neon-glow','grid-spacing','skyline-height','skyline-distance'],id==='synthwave');
      show(['alien-motion','alien-surface-glow','gas-density','star-brightness','star-glow','ring-brightness','ring-density','ring-coloration','ring-opacity-variation','ring-tilt','ring-inner-altitude','alien-reflectance','observer-latitude','ring-outer-altitude'],id==='alien');
      show(['sphere-radius','sphere-offset','sphere-reflectance','sphere-transparency','sphere-grid','sphere-grid-glow','sphere-grid-angle'],id==='sphere');
      show(['haze'],id!=='sphere');
      show(['day-brightness','time-of-day','day-speed'],!['alien','synthwave','sphere'].includes(id));
      show(['cloud-sparsity','cloud-speed','cloud-height','cloud-fluffiness'],['concrete','barren','oceanic'].includes(id));
      const glass=$('sl-render-mode').value==='glass'&&id!=='sphere';
      show(['laser-speed','laser-brightness','laser-glow','laser-width','laser-trail'],!glass);
      show(['glass-opacity','glass-reflection'],glass);
      $('sl-render-mode').closest('label')!.hidden=id==='sphere';
      $('sl-rotation-speed').disabled=!$('sl-cube-rotation').checked;
      for(const key of ['sphere-grid-glow','sphere-grid-angle'])$('sl-'+key).disabled=!$('sl-sphere-grid').checked;
    },
    createRenderer(services:RenderServices) {
      const renderer=acquire(services);
      return {frame:()=>sceneFrame(),draw:(time,width,height)=>renderer.value.draw(time,width,height,id),dispose:renderer.release};
    },
  };
}
