import { useRef, useState } from 'react';
import type { ProjectSummary } from '../shared/project';

export function ProjectCard({ project, disabled, onOpen, onDuplicate, onRename }: {
  project: ProjectSummary; disabled: boolean; onOpen(): void; onDuplicate(): void; onRename(name: string): Promise<boolean>;
}) {
  const [editing,setEditing]=useState(false),[draft,setDraft]=useState(project.name);
  const input=useRef<HTMLInputElement>(null),finishing=useRef(false);
  function begin() { if(!disabled){finishing.current=false;setDraft(project.name);setEditing(true);} }
  async function finish(save: boolean) {
    if(finishing.current)return;
    finishing.current=true;
    if(!save){setEditing(false);return;}
    const success=await onRename(draft);
    if(success)setEditing(false);
    else{finishing.current=false;input.current?.focus();}
  }
  return <div className="project-card" onClick={event=>{if(event.target instanceof Element&&!event.target.closest('button,input'))onOpen();}}>
    <div className="project-info">
      {editing?<input ref={input} className="project-name-input" aria-label="Project name" value={draft} maxLength={120} autoFocus disabled={disabled}
        onFocus={event=>event.currentTarget.select()} onChange={event=>setDraft(event.target.value)} onBlur={()=>{void finish(true);}}
        onKeyDown={event=>{event.stopPropagation();if(event.key==='Enter'||event.key==='Escape'){event.preventDefault();void finish(event.key==='Enter');}}}/>
        :<button className="project-name" aria-label={`Rename project ${project.name}`} title="Double-click to rename" disabled={disabled}
          onClick={event=>{event.stopPropagation();if(event.detail===0)begin();}} onDoubleClick={event=>{event.stopPropagation();begin();}}
          onKeyDown={event=>{if(event.key==='F2'||event.key==='Enter'){event.preventDefault();event.stopPropagation();begin();}}}>{project.name}</button>}
      <small>Updated {new Date(project.updatedAt).toLocaleString()}</small>
    </div>
    <button className="project-duplicate" aria-label={`Duplicate project ${project.name}`} title="Duplicate project" disabled={disabled} onClick={onDuplicate}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3V1.5h9.5V11H13"/><rect x="1.5" y="5" width="9.5" height="9.5" rx="1"/></svg></button>
    <button className="project-open" aria-label={`Open project ${project.name}`} title="Open project" disabled={disabled} onClick={onOpen}>→</button>
  </div>;
}
