import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { initializeEngine, type Engine } from 'virtual:rama-engine';
import controls from '../engine/controls.html?raw';
import '../engine/controls.css';
import './studio.css';
import { plugins, pluginFor } from '../plugins/registry';
import type { PluginId } from '../shared/project';
import { StudioSession } from './session';
import {GoogleFontPickers} from './GoogleFontPickers';
import { AutomationButtons } from './AutomationButtons';
import { DeleteProjectDialog } from './DeleteProjectDialog';
import { GitHubLink } from './GitHubLink';
import { RamaLogo } from './RamaLogo';
import { ProjectCard } from './ProjectCard';
import { SceneCard } from './SceneCard';
import { Timeline } from './Timeline';
import {Designer} from './Designer';
import {CutButton} from './CutButton';
import {ApplicationState} from './application-state';
import {connectDesignerBrowser} from './designer-browser';
import { installFullscreenTransport } from './fullscreen-transport';

const session = new StudioSession();
function Studio() {
  const state = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const [dialog, setDialog] = useState(false);
  const [designerBrowserId,setDesignerBrowserId]=useState<string|null>(null);
  const [deleteDialog,setDeleteDialog]=useState(false);
  const [name, setName] = useState('Untitled project');
  const [sidebarTab, setSidebarTab] = useState<'scenes' | 'audio' | 'export' | 'designer'>('scenes');
  const [viewMode, setViewMode] = useState<'standard' | 'letterbox'>('standard');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [waveformHost, setWaveformHost] = useState<HTMLElement | null>(null);
  const [timelineTools, setTimelineTools] = useState<HTMLElement | null>(null);
  const [automationHost,setAutomationHost]=useState<HTMLElement|null>(null);
  const automationHostRef=useRef<HTMLDivElement>(null);
  const [engine, setEngine] = useState<Engine | null>(null);
  const [pluginToAdd, setPluginToAdd] = useState<PluginId>(plugins[0]?.id??'');
  const engineHost = useRef<HTMLDivElement>(null), sceneControlsHost = useRef<HTMLDivElement>(null), audioInput = useRef<HTMLInputElement>(null);
  const viewer = useRef<HTMLElement>(null), exportControlsHost = useRef<HTMLDivElement>(null);
  const playerHost = useRef<HTMLDivElement>(null), fullscreenHost = useRef<HTMLSpanElement>(null);
  const transportHost = useRef<HTMLDivElement>(null);
  const initialized = useRef(false);
  useEffect(()=>{
    if(!engine)return;
    const application=new ApplicationState(session,engine);
    const disconnect=connectDesignerBrowser(application,setDesignerBrowserId);
    const seekChanged=(event:Event)=>{if((event.target as HTMLElement)?.id==='music-seek')application.invalidate();};
    document.addEventListener('input',seekChanged);
    return ()=>{document.removeEventListener('input',seekChanged);disconnect();};
  },[engine]);
  useEffect(() => installFullscreenTransport(viewer.current!, transportHost.current!), []);
  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    engineHost.current!.innerHTML = controls;
    const dock = document.getElementById('dock')!;
    const mountedControls=new Set<string>();
    for(const plugin of plugins)if(plugin.controlsHtml){
      const key=plugin.panelId+'\0'+plugin.controlsHtml;
      if(mountedControls.has(key))continue;
      mountedControls.add(key);
      let panel=document.getElementById(plugin.panelId);
      if(!panel){panel=document.createElement('div');panel.id=plugin.panelId;dock.append(panel);}
      // Built-in modes already have their base controls in controls.html.
      // Plugin contributions extend those panels rather than being skipped.
      const contribution=document.createElement('div');
      contribution.innerHTML=plugin.controlsHtml;panel.append(contribution);
    }
    dock.dataset.sidebar = 'true';
    sceneControlsHost.current!.appendChild(dock);
    exportControlsHost.current!.appendChild(document.getElementById('export-controls')!);
    playerHost.current!.appendChild(document.getElementById('player-controls')!);
    const fullscreenButton = document.getElementById('fullscreen')!;
    fullscreenButton.textContent = '⛶';
    fullscreenButton.setAttribute('aria-label', 'Fullscreen view');
    fullscreenButton.title = 'Fullscreen view';
    fullscreenHost.current!.appendChild(fullscreenButton);
    async function boot() {
      const prepared=await Promise.allSettled(plugins.map(plugin=>plugin.prepare?.()));
      const failed=prepared.find(result=>result.status==='rejected');
      if(failed?.status==='rejected')session.report(failed.reason);
      const engine = initializeEngine(session.capture);
      setWaveformHost(document.getElementById('timeline'));
      setTimelineTools(document.getElementById('timeline-tools'));
      setAutomationHost(automationHostRef.current);
      setEngine(engine);
      session.attach(engine);
      if (!engine.ready) session.report(new Error('WebGL 2 could not initialize. Project management remains available.'));
      void (async()=>{
        await session.refresh();
        const returnToDesigner=/^#designer=([a-f0-9-]{36})$/.exec(location.hash);
        if(returnToDesigner){await session.open(returnToDesigner[1]);setSidebarTab('designer');history.replaceState(null,'',location.pathname+location.search);}
      })().catch(error=>session.report(error));
      window.addEventListener('rama-export', event => {
        const exporting = (event as CustomEvent<boolean>).detail;
        if (exporting) setSidebarTab('export');
        session.setExporting(exporting);
      });
      document.addEventListener('fullscreenchange', () => {
        const active = document.fullscreenElement === viewer.current;
        setIsFullscreen(active);
        if (active) setViewMode('standard');
      });
    }
    void boot().catch(error=>session.report(error));
    window.addEventListener('beforeunload', event => {
      if (session.getSnapshot().dirty || session.getSnapshot().busy) { event.preventDefault(); event.returnValue = ''; }
    });
    window.addEventListener('keydown', event => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') { event.preventDefault(); void session.save().catch(() => {}); }
    });
  }, []);
  useEffect(() => {
    for (const host of [engineHost.current, sceneControlsHost.current, exportControlsHost.current, playerHost.current]) {
      if (!state.project || state.busy || dialog || deleteDialog) host?.setAttribute('inert', '');
      else host?.removeAttribute('inert');
    }
  }, [state.project, state.busy, dialog, deleteDialog]);
  const project = state.project, locked = state.busy || state.exporting || !engine;
  useEffect(() => {
    const button = document.getElementById('fullscreen') as HTMLButtonElement | null;
    if (button) { button.disabled = locked; button.setAttribute('aria-pressed', String(isFullscreen)); }
  }, [locked, isFullscreen]);
  const changeView = async (mode: 'standard' | 'letterbox') => {
    if (document.fullscreenElement) await document.exitFullscreen();
    setViewMode(mode);
  };
  const run = (action: () => Promise<void>) => { void session.run(action); };
  return <>
    {engine&&<GoogleFontPickers disabled={locked||!project} panelId={project&&sidebarTab==='scenes'?pluginFor(project.plugins.find(scene=>scene.id===project.activePluginId)?.pluginId??'')?.panelId:undefined}/>}
    {engine&&<AutomationButtons disabled={locked||!project} automatedIds={Object.keys(project?.plugins.find(scene=>scene.id===project.activePluginId)?.automation??{})} onOpen={id=>session.openAutomation(id)}/>}
    {waveformHost && timelineTools && engine && <Timeline selectedCutTime={state.selectedCutTime} onSelectCut={time=>session.selectCut(time)} onTransitionChange={(time,transition)=>session.setCutTransition(time,transition)} engine={engine} automationEditor={state.automationEditor} automationHost={automationHost} onAutomationChange={(sceneId,id,points)=>session.setAutomationPoints(sceneId,id,points)} onAutomationClose={()=>session.closeAutomation()} onAutomationRemove={(sceneId,id)=>session.removeAutomation(sceneId,id)} onMoveCut={(from, to) => session.moveCut(from, to)} onDeleteCut={time => session.removeCut(time)} cuts={project?.cuts ?? []} plugins={project?.plugins ?? []} waveform={state.waveform} beats={state.beats} timelineHost={waveformHost} toolsHost={timelineTools} sourceKey={`${project?.id}/${project?.audio?.hash}`} disabled={locked} />}
    <section ref={viewer} className="viewer" data-rama-viewer data-view={viewMode} aria-label="Video viewer" hidden={!project}>
      <div className="video-stage">
        <div className="video-surface"><div ref={engineHost} className="engine-host" />{project && (!project.activePluginId || !pluginFor(project.plugins.find(scene=>scene.id===project.activePluginId)?.pluginId??'')) && <p className="viewer-empty">{project.activePluginId?'This scene plugin is unavailable. Reinstall it to preview.':'Add a scene to preview.'}</p>}</div>
        <div className="view-buttons" role="group" aria-label="Viewer mode">
          <span ref={fullscreenHost} />
          <button aria-label="Standard view" title="Standard view" aria-pressed={!isFullscreen && viewMode === 'standard'} disabled={locked} onClick={() => { void changeView('standard').catch(error => session.report(error)); }}><svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3" y="3" width="14" height="14" rx="1" /></svg></button>
          <button aria-label="16:9 letterboxed view" title="16:9 letterboxed view" aria-pressed={!isFullscreen && viewMode === 'letterbox'} disabled={locked} onClick={() => { void changeView('letterbox').catch(error => session.report(error)); }}><svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2" y="6" width="16" height="9" rx="1" /><path d="M2 3h16M2 18h16" /></svg></button>
        </div>
      </div>
      <div ref={transportHost} className="viewer-transport">
        <div ref={automationHostRef} className="automation-host" />
        <div ref={playerHost} className="player-host" />
      </div>
    </section>
    {state.error && <div className="studio-error" role="alert"><span>{state.error}</span><button onClick={() => run(async () => { if (state.dirty) await session.save(); else await session.refresh(); })}>Retry</button></div>}
    <aside className="project-panel" aria-label="Project sidebar" hidden={!project}>
      <div className="sidebar-header">
        <div className="sidebar-identity">
          <RamaLogo/>
          <p className="sidebar-project-name">{project?.name}</p>
          <div className="project-save"><span className={`save-dot ${state.dirty ? 'pending' : ''}`} /><span role="status" aria-live="polite">{state.status}</span></div>
        </div>
        <div className="sidebar-actions"><button className="project-delete" aria-label="Delete project" title="Delete project" disabled={locked} onClick={()=>setDeleteDialog(true)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 10v7M14 10v7"/></svg></button><GitHubLink/><button className="home-button" aria-label="Home" disabled={locked} onClick={() => run(() => session.goHome())}>← Home</button></div>
      </div>
      <div className="sidebar-tabs" role="tablist" aria-label="Project sections" onKeyDown={event => {
        const tabs = ['scenes', 'audio', 'export', 'designer'] as const;
        let next = tabs.indexOf(sidebarTab);
        if (event.key === 'ArrowRight') next = (next + 1) % tabs.length;
        else if (event.key === 'ArrowLeft') next = (next + tabs.length - 1) % tabs.length;
        else if (event.key === 'Home') next = 0;
        else if (event.key === 'End') next = tabs.length - 1;
        else return;
        if (locked) return;
        event.preventDefault(); event.stopPropagation(); setSidebarTab(tabs[next]);
        event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next].focus();
      }}>
        <button id="sidebar-tab-scenes" role="tab" aria-selected={sidebarTab === 'scenes'} aria-controls="sidebar-scenes" tabIndex={sidebarTab === 'scenes' ? 0 : -1} disabled={locked} onClick={() => setSidebarTab('scenes')}>Scenes</button>
        <button id="sidebar-tab-audio" role="tab" aria-selected={sidebarTab === 'audio'} aria-controls="sidebar-audio" tabIndex={sidebarTab === 'audio' ? 0 : -1} disabled={locked} onClick={() => setSidebarTab('audio')}>Audio</button>
        <button id="sidebar-tab-export" role="tab" aria-selected={sidebarTab === 'export'} aria-controls="sidebar-export" tabIndex={sidebarTab === 'export' ? 0 : -1} disabled={locked} onClick={() => setSidebarTab('export')}>Export</button>
        <button id="sidebar-tab-designer" role="tab" aria-selected={sidebarTab==='designer'} aria-controls="sidebar-designer" tabIndex={sidebarTab==='designer'?0:-1} disabled={locked} onClick={()=>setSidebarTab('designer')}>Designer</button>
      </div>
      <div className="sidebar-body">
        <section id="sidebar-scenes" role="tabpanel" aria-labelledby="sidebar-tab-scenes" hidden={sidebarTab !== 'scenes'}>
          <div className="scene-list">{project?.plugins.map((plugin,index)=><SceneCard key={plugin.id} scene={plugin} index={index} active={project.activePluginId===plugin.id} disabled={locked} atLimit={project.plugins.length>=100}
            onSelect={()=>session.selectPlugin(plugin.id)} onRename={name=>session.renamePlugin(plugin.id,name)} onDuplicate={()=>session.duplicatePlugin(plugin.id)} onDelete={()=>session.removePlugin(plugin.id)}/>)}{project&&!project.plugins.length&&<p className="muted empty-scenes">No scenes yet.</p>}</div>
          <div className="add-scene"><select aria-label="Plugin to add" value={pluginToAdd} disabled={locked} onChange={event => setPluginToAdd(event.target.value as PluginId)}>{plugins.map(plugin => <option key={plugin.id} value={plugin.id}>{plugin.name}</option>)}</select><button disabled={locked || !project || !plugins.length || project.plugins.length >= 100} onClick={() => session.addPlugin(pluginToAdd)}>+ Add</button></div>
          <CutButton engine={engine} timelineHost={waveformHost} disabled={locked || !project?.activePluginId || !project?.audio} onCut={()=>session.cut()}/>
          <h2 className="inspector-heading" hidden={!project?.activePluginId}>Scene settings</h2>
          <div ref={sceneControlsHost} className="scene-controls" hidden={!project?.activePluginId || !pluginFor(project.plugins.find(scene=>scene.id===project.activePluginId)?.pluginId??'')} />
        </section>
        <section id="sidebar-audio" role="tabpanel" aria-labelledby="sidebar-tab-audio" hidden={sidebarTab !== 'audio'}>
          <div className="audio-card"><span className="eyebrow">SOUNDTRACK</span><strong>{project?.audio?.name ?? 'No audio track yet'}</strong><p className="muted">{project?.audio ? `${Math.floor(project.audio.duration / 60)}:${String(Math.floor(project.audio.duration % 60)).padStart(2, '0')} · Copied into this project` : 'Choose an audio track for this project.'}</p><button disabled={locked} onClick={() => audioInput.current!.click()}>{project?.audio ? 'Replace audio' : 'Import audio'}</button><input ref={audioInput} type="file" accept=".mp3,.wav,.flac,.ogg,.m4a,.aac,.opus,.webm" hidden onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) run(() => session.importAudio(file)); }} /></div>
        </section>
        <section id="sidebar-export" role="tabpanel" aria-labelledby="sidebar-tab-export" hidden={sidebarTab !== 'export'}>
          <p className="muted" hidden={!!project?.activePluginId}>Add a scene to enable exports.</p>
          <div ref={exportControlsHost} className="export-controls-host" />
        </section>
        <section id="sidebar-designer" role="tabpanel" aria-labelledby="sidebar-tab-designer" hidden={sidebarTab!=='designer'}>
          <Designer disabled={locked} browserId={designerBrowserId} beforeApply={async()=>{
            await session.save();
            if(project)history.replaceState(null,'',location.pathname+location.search+'#designer='+project.id);
          }} onReload={()=>location.reload()}/>
        </section>
      </div>
    </aside>
    {!project && <main className="home-page">
      <div className="home-content">
        <div className="home-brand-row"><RamaLogo subtitle/><GitHubLink/></div>
        <div className="home-heading"><h1>Projects</h1><button className="primary" disabled={locked} onClick={() => { setSidebarTab('scenes'); setName('Untitled project'); setDialog(true); }}>New project</button></div>
        {state.directory&&<p className="library-directory">Project directory <code>{state.directory}</code></p>}
        <div className="library-status" role="status" aria-live="polite">{!engine?'Preparing scene plugins…':state.busy?state.status:''}</div>
        <div className="project-library" aria-label="Available projects" aria-busy={locked}>{state.projects.map(item=><ProjectCard key={item.id} project={item} disabled={locked} onOpen={()=>{setSidebarTab('scenes');run(()=>session.open(item.id));}} onDuplicate={()=>{void session.duplicateProject(item.id);}} onRename={name=>session.renameLibraryProject(item.id,name)}/>)}{!state.projects.length&&<p className="muted">No projects yet.</p>}</div>
      </div>
    </main>}
    {deleteDialog&&project&&<DeleteProjectDialog name={project.name} busy={locked} error={state.error} onCancel={()=>setDeleteDialog(false)} onConfirm={()=>{void session.deleteProject().then(deleted=>{if(deleted)setDeleteDialog(false);});}}/>}
    {dialog && <div className="dialog-backdrop" onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape' && !locked) setDialog(false); }}><section className="project-dialog" role="dialog" aria-modal="true" aria-label="Create project"><div className="dialog-heading"><h2>New project</h2><button aria-label="Close dialog" disabled={locked} onClick={() => setDialog(false)}>×</button></div><form onSubmit={event => { event.preventDefault(); run(async () => { await session.create(name); setDialog(false); }); }}><label>Project name<input autoFocus value={name} maxLength={120} disabled={locked} onChange={event => setName(event.target.value)} /></label><button className="primary" disabled={locked || !name.trim()}>{locked ? 'Creating…' : 'Create project'}</button></form></section></div>}

  </>;
}
createRoot(document.getElementById('root')!).render(<Studio />);
