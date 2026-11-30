import { useEffect, useState } from 'react';
import type { SceneCut, CutTransition } from '../shared/cuts';
import { formatTimelineTime } from '../shared/timeline';

const options: [CutTransition['type'],string][] = [['none','None (immediate cut)'],['crossfade','Crossfade'],['bloom','Bloom'],['swipe-up','Swipe up'],['swipe-left','Swipe left'],['swipe-down','Swipe down'],['swipe-right','Swipe right']];
export function TransitionPane({cut,sceneName,disabled,onChange,onClose}: {
  cut:SceneCut;sceneName:string;disabled:boolean;onChange(transition:CutTransition):void;onClose():void;
}) {
  const transition:CutTransition=cut.transition??{type:'none',duration:1};
  const [durationText,setDurationText]=useState(String(transition.duration));
  useEffect(()=>setDurationText(String(transition.duration)),[cut.time,cut.sceneId,transition.duration]);
  function commitDuration(){
    const duration=Number(durationText);
    if(Number.isFinite(duration)&&duration>=.01&&duration<=86400)onChange({...transition,duration});
    else setDurationText(String(transition.duration));
  }
  return <section className="transition-pane" aria-label="Cut transition" data-timeline-view>
    <div className="automation-header"><strong>Transition <span>· {sceneName} · {formatTimelineTime(cut.time,1)}</span></strong><button aria-label="Close transition pane" onClick={onClose} disabled={disabled}>×</button></div>
    <div className="transition-fields">
      <label>Effect <select aria-label="Transition effect" value={transition.type} disabled={disabled} onChange={event=>onChange({...transition,type:event.target.value as CutTransition['type']})}>{options.map(([value,label])=><option value={value} key={value}>{label}</option>)}</select></label>
      <label>Transition time <input aria-label="Transition time in seconds" type="number" min="0.01" max="86400" step="0.1" value={durationText} disabled={disabled||transition.type==='none'} onChange={event=>setDurationText(event.target.value)} onBlur={commitDuration} onKeyDown={event=>{if(event.key==='Enter')event.currentTarget.blur();}} /> s</label>
      {transition.type==='bloom'&&<label className="bloom-strength">Bloom strength <input aria-label="Bloom transition strength" type="range" min="0.25" max="4" step="0.05" value={transition.strength??1} disabled={disabled} onChange={event=>onChange({...transition,strength:Number(event.target.value)})}/><output>{(transition.strength??1).toFixed(2)}×</output></label>}
      <span className="transition-timing">{transition.type==='none'?'Switches at the cut':`${(cut.time-transition.duration/2).toFixed(2)} s → ${(cut.time+transition.duration/2).toFixed(2)} s`}</span>
    </div>
  </section>;
}
