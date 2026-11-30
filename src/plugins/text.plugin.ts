import type {ScenePlugin} from './types.js';
import {rendererPool} from './shared/renderer-pool.js';
import {sceneFrame} from './types.js';
import {TEXT_STYLES,textColorHex} from './text/colors.js';
import {controls} from './text/controls.js';
import {prepareGoogleText} from './shared/google-fonts.js';
import {createTextDraw} from './text/renderer.js';
const acquire=rendererPool(({gl})=>createTextDraw(gl));
export default {
  id:'text',name:'Text',description:'Laser trace, flat, neon and outline text with Google Fonts and signal effects.',
  family:'text',panelId:'text-controls',order:30,settingsVersion:1,needsAudioAnalysis:false,...controls,
  prepareState:state=>prepareGoogleText(String(state.controls['text-font']??'Geo'),String(state.controls['text-content']??'-dmg')),
  updateControls({$}){
    void prepareGoogleText(String($('text-font').value||'Geo'),String($('text-content').value)).catch(()=>{});
    const text=$('text-content') as unknown as HTMLTextAreaElement;
    text.maxLength=10000;
    const lines=String(text.value).split('\n');
    if(lines.length>5){
      const start=text.selectionStart,end=text.selectionEnd;
      text.value=[...lines.slice(0,4),lines.slice(4).join(' ')].join('\n');
      text.setSelectionRange?.(start,end);
    }
    for(const key of ['text-speed','text-jitter'])$(key).closest('label')!.hidden=$('text-style').value!=='laser';
    $('text-glow').closest('label')!.hidden=!['laser','neon'].includes(String($('text-style').value));
    // Keep old palette fields as a lossless fallback for existing projects.
    $('text-color').closest('label')!.hidden=true;
    $('text-custom-color').closest('label')!.hidden=true;
    const legacy=textColorHex(String($('text-color').value),String($('text-custom-color').value));
    for(const style of TEXT_STYLES){
      const picker=$(`text-${style}-color`),enabled=$(`text-${style}-color-enabled`);
      picker.oninput=()=>{enabled.checked=true;};
      if(!enabled.checked)picker.value=legacy;
      picker.closest('label')!.hidden=$('text-style').value!==style;
    }
    for(const key of ['text-effect-amount','text-effect-speed'])$(key).closest('label')!.hidden=$('text-effect').value==='none';
  },
  createRenderer(services){
    const {settings,$,integrateControl}=services;
    const renderer=acquire(services),draw=renderer.value;
    return {frame:()=>sceneFrame(),draw(time,width,height){
      const style=String($('text-style').value);
      draw(width,height,time,{style,color:$(`text-${style}-color-enabled`).checked?'custom':String($('text-color').value),customColor:String($(`text-${style}-color`).value),font:String($('text-font').value),text:String($('text-content').value),size:settings['text-size'],scan:integrateControl('text-speed',0,time),speed:settings['text-speed'],jitter:settings['text-jitter'],brightness:settings['text-brightness'],glow:settings['text-glow'],effect:String($('text-effect').value),effectAmount:settings['text-effect-amount'],effectSpeed:settings['text-effect-speed']});
    },dispose:renderer.release};
  },
} satisfies ScenePlugin;
