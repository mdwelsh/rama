import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { automationAt, moveAutomationPoint, putAutomationPoint, type AutomationLane as Lane, type AutomationPoint } from '../shared/automation';
import type { Parameter } from '../shared/parameters';
import { formatTimelineTime } from '../shared/timeline';

type Drag = { point: AutomationPoint; x: number; y: number; width: number; start: number; end: number; pointerId: number; points: AutomationPoint[] };
export function AutomationLane({ sceneName, parameter, lane, start, end, time, duration, timelineHost, disabled, onChange, onClose, onRemove, onEditStart }: {
  sceneName: string; parameter: Parameter; lane: Lane; start: number; end: number; time: number; duration: number; timelineHost: HTMLElement;
  disabled: boolean; onChange(points: AutomationPoint[]): void; onClose(): void; onRemove(): void; onEditStart(): void;
}) {
  const root=useRef<HTMLDivElement>(null),drag=useRef<Drag|null>(null);
  const [geometry,setGeometry]=useState({left:0,width:1000}),[draft,setDraft]=useState<AutomationPoint[]|null>(null),[selected,setSelected]=useState<string|null>(null);
  const height=140,padding=8,span=end-start,range=parameter.max-parameter.min;
  useLayoutEffect(()=>{
    const measure=()=>{if(!root.current)return;const a=timelineHost.getBoundingClientRect(),b=root.current!.getBoundingClientRect();setGeometry({left:a.left-b.left+5,width:Math.max(1,a.width-10)});};
    measure();const observer=new ResizeObserver(measure);observer.observe(timelineHost);window.addEventListener('resize',measure);
    return ()=>{observer.disconnect();window.removeEventListener('resize',measure);};
  },[timelineHost]);
  const points=draft??lane.points,curve={...lane,points},width=geometry.width;
  const x=(t:number)=>span?(t-start)/span*width:0;
  const y=(value:number)=>padding+(parameter.max-value)/range*(height-padding*2);
  const vertices=[{time:start,value:automationAt(curve,start)},...points.filter(point=>point.time>start&&point.time<end),{time:end,value:automationAt(curve,end)}];
  const path=`M0,${y(vertices[0].value)} `+vertices.slice(1,-1).map(point=>`L${x(point.time)},${y(point.value)}`).join(' ')+` L${width},${y(vertices[vertices.length-1].value)}`;
  function cancel(){drag.current=null;setDraft(null);}
  function update(event: globalThis.PointerEvent){
    const current=drag.current;if(!current||current.pointerId!==event.pointerId)return;
    event.preventDefault();event.stopPropagation();
    const moved={...current.point,time:Math.max(current.start,Math.min(current.end,duration,current.point.time+(event.clientX-current.x)/current.width*(current.end-current.start))),
      value:Math.max(parameter.min,Math.min(parameter.max,current.point.value-(event.clientY-current.y)/(height-padding*2)*range))};
    current.points=moveAutomationPoint(lane.points,moved);setDraft(current.points);
  }
  function finish(event: globalThis.PointerEvent){const current=drag.current;if(!current||current.pointerId!==event.pointerId)return;update(event);drag.current=null;setDraft(null);if(!disabled)onChange(current.points);}
  const handlers=useRef({update,finish,cancel});handlers.current={update,finish,cancel};
  useEffect(()=>{
    const move=(event:globalThis.PointerEvent)=>handlers.current.update(event),up=(event:globalThis.PointerEvent)=>handlers.current.finish(event);
    const abort=()=>handlers.current.cancel();
    const key=(event:KeyboardEvent)=>{if(drag.current&&event.key==='Escape'){event.preventDefault();event.stopPropagation();abort();}};
    window.addEventListener('pointermove',move,true);window.addEventListener('pointerup',up,true);window.addEventListener('pointercancel',abort);window.addEventListener('blur',abort);window.addEventListener('keydown',key,true);
    return()=>{window.removeEventListener('pointermove',move,true);window.removeEventListener('pointerup',up,true);window.removeEventListener('pointercancel',abort);window.removeEventListener('blur',abort);window.removeEventListener('keydown',key,true);};
  },[]);
  useEffect(()=>{cancel();},[disabled,start,end]);
  function add(event: ReactPointerEvent<SVGPathElement>){
    if(disabled||duration<=0||span<=0||event.button!==0)return;
    event.preventDefault();event.stopPropagation();onEditStart();
    const rect=event.currentTarget.ownerSVGElement!.getBoundingClientRect(),t=Math.max(start,Math.min(end,duration,start+(event.clientX-rect.left)/rect.width*span));
    const point={id:crypto.randomUUID(),time:t,value:automationAt(curve,t)};
    if(points.length>=4096)return;
    onChange(putAutomationPoint(points,point));setSelected(point.id);
  }
  const active=points.find(point=>point.id===selected);
  function deleteSelected(){if(selected)onChange(points.filter(point=>point.id!==selected));setSelected(null);}
  return <div ref={root} className="automation-lane" aria-label={`Automation: ${sceneName} · ${parameter.name}`} data-timeline-view>
    <div className="automation-header"><strong>{sceneName} <span> / {parameter.name}</span></strong><span className="automation-hint">Click the red line to add an anchor · drag to move</span>
      {active&&<><span>{formatTimelineTime(active.time,1)} · {Number(active.value.toFixed(3))}</span><button disabled={disabled} aria-label="Delete automation anchor" onClick={deleteSelected}>Delete anchor</button></>}
      <button disabled={disabled} onClick={onRemove}>Remove automation</button><button disabled={disabled} aria-label="Close automation lane" onClick={onClose}>×</button></div>
    <div className="automation-plot" style={{marginLeft:geometry.left,width}}>
      <span className="automation-max">{parameter.max}</span><span className="automation-min">{parameter.min}</span>
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-label={`${parameter.name} automation timeline`}>
        <path className="automation-grid" d={`M0 ${padding}H${width}M0 ${height/2}H${width}M0 ${height-padding}H${width}`}/>
        <path className="automation-line" d={path}/><path className="automation-hit" d={path} onPointerDown={add}/>
        {time>=start&&time<=end&&<path className="automation-playhead" d={`M${x(time)} 0V${height}`}/>}
        {points.filter(point=>point.time>=start&&point.time<=end).map(point=><circle key={point.id} className={`automation-anchor${selected===point.id?' selected':''}`} cx={x(point.time)} cy={y(point.value)} r="4.5" role="button" tabIndex={disabled?-1:0} aria-label={`Anchor ${formatTimelineTime(point.time,1)}, value ${Number(point.value.toFixed(3))}`} aria-disabled={disabled}
          onPointerDown={event=>{if(disabled||event.button!==0)return;event.preventDefault();event.stopPropagation();onEditStart();setSelected(point.id);drag.current={point,x:event.clientX,y:event.clientY,width,start,end,pointerId:event.pointerId,points:lane.points};}}
          onKeyDown={event=>{if(disabled)return;if(event.key==='Delete'||event.key==='Backspace'){event.preventDefault();onChange(points.filter(candidate=>candidate.id!==point.id));setSelected(null);}else if(event.key==='Enter'||event.key===' '){event.preventDefault();setSelected(point.id);}}}/>) }
      </svg>
    </div>
  </div>;
}
