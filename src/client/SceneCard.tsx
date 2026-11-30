import { useRef, useState, type CSSProperties } from 'react';
import type { Project } from '../shared/project';

export function SceneCard({ scene, index, active, disabled, atLimit, onSelect, onRename, onDuplicate, onDelete }: {
  scene: Project['plugins'][number]; index: number; active: boolean; disabled: boolean; atLimit: boolean;
  onSelect(): void; onRename(name: string): void; onDuplicate(): void; onDelete(): void;
}) {
  const [editing,setEditing]=useState(false),[draft,setDraft]=useState(scene.name);
  const finished=useRef(false);
  function begin() {
    if(disabled)return;
    finished.current=false;setDraft(scene.name);setEditing(true);
  }
  function finish(save: boolean) {
    if(finished.current)return;
    finished.current=true;
    if(save)onRename(draft);
    setEditing(false);
  }
  const chip=<><span className="scene-chip" title={scene.color} aria-hidden="true"/><span className="scene-number">{String(index+1).padStart(2,'0')}</span></>;
  return <div className={`scene-card ${active?'selected':''}`} style={{'--scene-color':scene.color} as CSSProperties}>
    {editing?<div className="scene-select scene-renaming">{chip}<input className="scene-name-input" aria-label="Scene name" value={draft} maxLength={120} autoFocus disabled={disabled}
      onFocus={event=>event.currentTarget.select()} onChange={event=>setDraft(event.target.value)} onBlur={()=>finish(true)}
      onKeyDown={event=>{event.stopPropagation();if(event.key==='Enter'||event.key==='Escape'){event.preventDefault();finish(event.key==='Enter');}}}/></div>
      :<button className="scene-select" aria-label={`Select scene ${index+1}: ${scene.name}`} aria-pressed={active} disabled={disabled} onClick={onSelect}
        onKeyDown={event=>{if(event.key==='F2'){event.preventDefault();event.stopPropagation();begin();}}}>{chip}<strong title="Double-click to rename" onDoubleClick={event=>{event.stopPropagation();begin();}}>{scene.name}</strong></button>}
    <button className="scene-duplicate" aria-label={`Duplicate scene ${index+1}: ${scene.name}`} title="Duplicate scene" disabled={disabled||atLimit} onClick={onDuplicate}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3V1.5h9.5V11H13"/><rect x="1.5" y="5" width="9.5" height="9.5" rx="1"/></svg></button>
    <button className="scene-remove" aria-label={`Delete scene ${index+1}: ${scene.name}`} title="Delete scene" disabled={disabled} onClick={onDelete}>×</button>
  </div>;
}
