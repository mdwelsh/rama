import type { Engine, TransitionFrame } from 'virtual:rama-engine';
import type { Project, ProjectSummary, PluginId, PluginState } from '../shared/project';
import { pluginFor } from '../plugins/registry';
import { LocalProjectRepository } from './repository';
import { decodeAndAnalyze, decodeWaveform } from './audio';
import type { Waveform } from '../shared/waveform';
import { analyzeBeats, type BeatAnalysis } from '../shared/beats';
import { automationAt, automationIntegral, automationLaneSchema, putAutomationPoint, type AutomationPoint } from '../shared/automation';
import { parameterById, parameterBelongsToPlugin } from '../shared/parameters';
import { nextSceneColor } from '../shared/scene-colors';
import { MAX_SCENE_CUTS, putCut, sceneAt, moveCut, transitionPlanAt, transitionSchema, type CutTransition } from '../shared/cuts';

type Snapshot = {
  project: Project | null; projects: ProjectSummary[]; directory: string;
  status: string; error: string; busy: boolean; exporting: boolean; dirty: boolean;
  waveform: Waveform | null;
  beats: BeatAnalysis | null;
  selectedCutTime: number | null;
  automationEditor: { sceneId: string; parameterId: string } | null;
};
export class StudioSession {
  private listeners = new Set<() => void>();
  private value: Snapshot = { project: null, projects: [], directory: '', status: 'Ready', error: '', busy: false, exporting: false, dirty: false, waveform: null, beats: null, automationEditor: null, selectedCutTime: null };
  private engine: Engine | null = null;
  private generation = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private saving: Promise<void> | null = null;
  private applying = false;
  private displayedPluginId: string | null = null;
  private auditionTime: number | null = null;
  private renderingExport = false;
  constructor(readonly repository = new LocalProjectRepository()) {}
  getSnapshot = () => this.value;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private update(change: Partial<Snapshot>) { this.value = { ...this.value, ...change }; for (const listener of this.listeners) listener(); }
  attach(engine: Engine) { this.engine = engine; engine.setSceneResolver(this.prepareFrame);engine.setExportPreparation?.(this.prepareExport); }
  followApplicationTimeline(){
    if(!this.engine||this.value.busy||this.value.exporting||this.engine.exporting)return;
    this.auditionTime=null;
    this.prepareFrame(this.engine.timelineState().time,false);
    this.capture();
  }
  private prepareExport=async(start:number,end:number)=>{
    const project=this.value.project;if(!project)return;
    const used=new Set<string>();
    const collect=(time:number)=>{
      if(!project.cuts.length){if(project.activePluginId)used.add(project.activePluginId);return;}
      const plan=transitionPlanAt(time,project.initialSceneId,project.cuts);
      if(plan.baseSceneId)used.add(plan.baseSceneId);
      for(const layer of plan.layers)used.add(layer.sceneId);
    };
    collect(start);collect(end);
    for(const cut of project.cuts){
      const half=(cut.transition?.type!=='none'?cut.transition?.duration??0:0)/2;
      if(cut.time+half<start||cut.time-half>end)continue;
      collect(Math.max(start,cut.time-half));collect(Math.min(end,cut.time));collect(Math.min(end,cut.time+half));
    }
    await Promise.all(project.plugins.filter(scene=>used.has(scene.id)).map(scene=>pluginFor(scene.pluginId)?.prepareState?.(scene.state)));
  };
  private prepareFrame = (time: number, exporting: boolean): TransitionFrame | void => {
    if (this.applying || this.value.busy || !this.engine || !this.value.project) return;
    const project = this.value.project;
    const audition = !exporting && this.engine.timelineState().paused && this.auditionTime !== null && Math.abs(time - this.auditionTime) < 1e-6;
    const id = audition || !project.cuts.length ? project.activePluginId : sceneAt(time, project.initialSceneId, project.cuts);
    const restoring = this.renderingExport && !exporting;
    if (!exporting && !audition) this.auditionTime = null;
    if (id !== this.displayedPluginId || restoring) {
      if (!exporting && !this.renderingExport) this.capture();
      const latest = this.value.project!;
      const scene = latest.plugins.find(plugin => plugin.id === id);
      this.applying = true;
      try {
        this.engine.setSceneEnabled(!!scene&&!!pluginFor(scene.pluginId));
        if (scene) this.engine.applyPlugin(scene.pluginId, scene.state);
        this.displayedPluginId = id;
      } finally { this.applying = false; }
      // Exports never modify the editor selection or saved scene parameters.
      if (!exporting && latest.activePluginId !== id) this.changed({ ...latest, activePluginId: id });
    }
    const scene = this.value.project!.plugins.find(plugin => plugin.id === id);
    if(scene)this.applySceneAutomation(scene,time);
    this.renderingExport = exporting;
    if(audition)return;
    const plan=transitionPlanAt(time,this.value.project!.initialSceneId,this.value.project!.cuts);
    if(!plan.layers.length)return;
    const scope=this.engine.beginTransition(), displayed=this.displayedPluginId;
    const apply=(sceneId:string|null)=>{
      const target=this.value.project!.plugins.find(plugin=>plugin.id===sceneId);
      if(!target)return;
      scope.apply(target.pluginId,target.id===displayed?scope.state:target.state);
      this.applySceneAutomation(target,time);
    };
    return {base:()=>apply(plan.baseSceneId),layers:plan.layers.map(layer=>({...layer,apply:()=>apply(layer.sceneId)})),restore:()=>scope.restore()};
  };
  private applySceneAutomation(scene: Project['plugins'][number],time:number) {
    if(scene){
      const values: Record<string,number> = {}, motion: Pick<PluginState,'rotation'|'orbit'|'insideOrbit'> = {};
      for(const [parameterId,lane] of Object.entries(scene.automation)){
        const parameter=parameterById.get(parameterId);if(!parameter)continue;
        const value=automationAt(lane,time);
        // Discrete geometry parameters stay integer; continuous lanes stay smooth.
        values[parameterId]=parameter.step>=1 ? Math.max(parameter.min,Math.min(parameter.max,parameter.min+Math.round((value-parameter.min)/parameter.step)*parameter.step)) : value;
      }
      const rotation=scene.automation['cyl-speed'];
      if(rotation){
        const base=scene.state.rotation??{time:0,angles:[0,0,0]}, angle=automationIntegral(rotation,base.time,time)*Math.PI/180;
        motion.rotation={time,angles:base.angles.map((value,index)=>value+((scene.state.controls['cyl-axis-'+['x','y','z'][index]]??(index!==2))?angle:0)) as [number,number,number]};
      }
      for(const [key,field] of [['cyl-orbit','orbit'],['cyl-inside-orbit-speed','insideOrbit']] as const){
        const lane=scene.automation[key],base=scene.state[field]??{time:0,angle:0};
        if(lane)motion[field]={time,angle:base.angle+(field==='insideOrbit'&&!scene.state.controls['cyl-inside-orbit']?0:automationIntegral(lane,base.time,time)*Math.PI/180)};
      }
      if('sides' in values&&!('eq-bands' in values))values['eq-bands']=Number(scene.state.controls['eq-bands']??48);
      this.engine!.applyAutomation(values,motion,scene.automation);
    }
  }
  report(error: unknown) { this.update({ error: error instanceof Error ? error.message : String(error) }); }
  async refresh() {
    const { projects, errors, directory } = await this.repository.list();
    this.update({ projects, directory });
    if (errors.length) this.update({ error: errors.join('\n') });
  }
  private async libraryMutation(status: string, action: () => Promise<Project>): Promise<boolean> {
    if (this.value.project || this.value.busy || this.value.exporting) return false;
    this.update({ busy: true, error: '', status });
    try {
      const { id, name, revision, updatedAt } = await action();
      this.update({ projects: [...this.value.projects.filter(project => project.id !== id), { id, name, revision, updatedAt }]
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) });
      // The mutation has succeeded even if refreshing unrelated library entries fails.
      try { await this.refresh(); } catch (error) { this.report(error); }
      return true;
    } catch (error) { this.report(error); return false; }
    finally { this.update({ busy: false, status: 'Ready' }); }
  }
  async renameLibraryProject(id: string, name: string): Promise<boolean> {
    const project = this.value.projects.find(project => project.id === id), nextName = name.trim().slice(0, 120);
    if (!project) return false;
    if (!nextName || nextName === project.name) return true;
    return this.libraryMutation('Renaming project…', () => this.repository.renameProject(id, nextName, project.revision));
  }
  async duplicateProject(id: string): Promise<boolean> {
    const project = this.value.projects.find(project => project.id === id);
    if (!project) return false;
    return this.libraryMutation('Duplicating project…', () => this.repository.duplicate(id, project.revision));
  }
  private changed(project: Project) {
    this.generation++;
    this.update({ project, dirty: true, status: 'Unsaved changes' });
    // First-edit debounce also saves periodically during continuous camera input.
    if (!this.timer && !this.value.error) this.timer = setTimeout(() => { this.timer = null; void this.save().catch(() => {}); }, 600);
  }
  capture = (controlId?: string) => {
    if (this.applying || !this.engine || !this.value.project || this.engine.exporting || this.renderingExport || this.value.busy) return;
    const { state, playbackTime, clipRange, highPrecision } = this.engine.capture();
    const project = this.value.project;
    const scene = project.plugins.find(plugin => plugin.id === this.displayedPluginId);
    let automation = scene?.automation ?? {};
    if (controlId === 'reset') automation = {};
    else if (controlId && automation[controlId] && typeof state.controls[controlId] === 'number') {
      const lane=automation[controlId],value=state.controls[controlId] as number;
      automation={...automation,[controlId]:lane.points.length?{...lane,points:putAutomationPoint(lane.points,{id:crypto.randomUUID(),time:playbackTime,value})}:{...lane,base:value}};
    }
    for(const [id,lane] of Object.entries(automation))state.controls[id]=lane.base;
    if(automation['sides']&&!automation['eq-bands']&&scene&&controlId!=='eq-bands')state.controls['eq-bands']=scene.state.controls['eq-bands']??48;
    if(automation['sl-rotation-speed']&&scene)state.rotation=scene.state.rotation;
    if(automation['cyl-speed']&&scene&&!controlId?.startsWith('cyl-axis-'))state.rotation=scene.state.rotation;
    if(automation['cyl-orbit']&&scene)state.orbit=scene.state.orbit;
    if(automation['cyl-inside-orbit-speed']&&scene&&controlId!=='cyl-inside-orbit')state.insideOrbit=scene.state.insideOrbit;
    const next = { ...project, plugins: project.plugins.map(p => p.id === this.displayedPluginId ? { ...p, state, automation } : p),
      editor: { playbackTime, clipRange }, output: { highPrecision } };
    if (JSON.stringify(next) !== JSON.stringify(project)) this.changed(next);
  };
  private deleting = false;
  save(): Promise<void> {
    if (this.deleting) return this.saving ?? Promise.resolve();
    if (!this.value.exporting) this.capture();
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (this.saving) return this.saving;
    this.saving = this.flush().finally(() => { this.saving = null; });
    return this.saving;
  }
  private async flush() {
    try {
      while (this.value.dirty && this.value.project) {
        const generation = this.generation, submitted = this.value.project;
        this.update({ status: 'Saving…', error: '' });
        const saved = await this.repository.save(submitted);
        // Keep edits made while this request was in flight; adopt only file metadata.
        const latest = this.value.project!;
        this.update({ project: { ...latest, revision: saved.revision, createdAt: saved.createdAt, updatedAt: saved.updatedAt }, dirty: this.generation !== generation });
      }
      this.update({ status: 'Saved to disk' });
    } catch (error) {
      this.update({ status: 'Save failed · edits remain in this window' }); this.report(error); throw error;
    }
  }
  async run(action: () => Promise<void>) {
    if (this.value.busy || this.value.exporting) return;
    this.capture();
    this.update({ busy: true, error: '' });
    try { await action(); } catch (error) { this.report(error); }
    finally { this.update({ busy: false }); }
  }
  private async adopt(project: Project) {
    if (!this.engine) throw new Error('Renderer has not initialized.');
    this.applying = true;
    try {
      this.engine.setAnalysis(null);
      this.engine.setAudio(this.repository.audioUrl(project));
      this.renderingExport = false;
      this.auditionTime = null;
      this.displayedPluginId = project.activePluginId;
      const active = project.plugins.find(p => p.id === project.activePluginId);
      this.engine.setSceneEnabled(!!active&&!!pluginFor(active.pluginId));
      if (active) this.engine.applyPlugin(active.pluginId, active.state);
      this.engine.setOutput(project.output.highPrecision);
      this.engine.setEditor(project.editor);
      this.update({ project, dirty: false, status: 'Saved to disk', waveform: null, beats: null, automationEditor: null, selectedCutTime: null });
    } finally { this.applying = false; }
    document.title = `${project.name} · Rama`;
    if (project.audio) {
      this.update({ status: 'Loading audio analysis…' });
      let [analysis, waveform] = await Promise.all([
        this.repository.analysis(project.id, project.audio.hash),
        this.repository.waveform(project.id, project.audio.hash),
      ]);
      if (!analysis || !waveform) {
        const response = await fetch(this.repository.audioUrl(project)!);
        if (!response.ok) throw new Error('The project audio is missing. Import the track again.');
        const bytes = await response.arrayBuffer();
        if (!analysis) {
          const result = await decodeAndAnalyze(bytes, status => this.update({ status }));
          analysis = result.analysis;
          await this.repository.cacheAnalysis(project.id, project.audio.hash, analysis);
          waveform ??= result.waveform;
        } else {
          this.update({ status: 'Generating audio waveform…' });
          waveform = await decodeWaveform(bytes);
        }
        await this.repository.cacheWaveform(project.id, project.audio.hash, waveform);
      }
      this.engine.setAnalysis(analysis);
      this.update({ status: 'Saved to disk', waveform, beats: analyzeBeats(analysis) });
    }
  }
  async create(name: string) {
    this.captureAfterCommand();
    await this.save();
    const project = await this.repository.create(name);
    await this.adopt(project);
    // Materialize complete defaults so later changes to defaults do not change this project.
    this.captureAfterCommand();
    await this.save(); await this.refresh();
  }
  async open(id: string) { this.captureAfterCommand(); await this.save(); await this.adopt(await this.repository.load(id)); }
  async goHome() {
    if (this.value.exporting || this.engine?.exporting) return;
    this.captureAfterCommand();
    await this.save();
    await this.refresh();
    this.applying = true;
    try {
      this.engine?.setAudio(null);
      this.engine?.setAnalysis(null);
      this.engine?.setSceneEnabled(false);
      this.displayedPluginId = null;
      this.update({ project: null, dirty: false, status: 'Ready', waveform: null, beats: null, automationEditor: null, selectedCutTime: null });
      document.title = 'Rama · Video Studio';
    } finally { this.applying = false; }
  }
  async deleteProject():Promise<boolean> {
    if(!this.value.project||this.value.busy||this.value.exporting||this.engine?.exporting)return false;
    this.deleting = true;
    this.update({busy:true,error:'',status:'Deleting project…'});
    if(this.timer){clearTimeout(this.timer);this.timer=null;}
    try{
      if(this.saving)await this.saving;
      const project=this.value.project!;
      this.update({status:'Deleting project…'});
      await this.repository.delete(project.id,project.revision);
      this.applying=true;
      try{
        this.engine?.setAudio(null);this.engine?.setAnalysis(null);this.engine?.setSceneEnabled(false);
        this.displayedPluginId=null;this.auditionTime=null;this.renderingExport=false;
        this.update({project:null,projects:this.value.projects.filter(item=>item.id!==project.id),dirty:false,status:'Ready',waveform:null,beats:null,automationEditor:null,selectedCutTime:null});
        document.title='Rama · Video Studio';
      }finally{this.applying=false;}
      try{await this.refresh();}catch(error){this.report(error);}
      return true;
    }catch(error){this.report(error);this.update({status:'Delete failed · project remains open'});return false;}
    finally{this.deleting=false;this.update({busy:false});}
  }
  private captureAfterCommand() {
    const wasBusy = this.value.busy;
    this.value = { ...this.value, busy: false };
    this.capture();
    this.value = { ...this.value, busy: wasBusy };
  }
  rename(name: string) {
    if (!this.value.project || !name.trim()) return;
    this.changed({ ...this.value.project, name: name.trim().slice(0, 120) });
    document.title = `${name} · Rama`;
  }
  renamePlugin(id: string, name: string) {
    if (!this.value.project || this.value.busy || this.value.exporting || this.engine?.exporting) return;
    const nextName = name.trim().slice(0, 120), scene = this.value.project.plugins.find(plugin => plugin.id === id);
    if (!nextName || !scene || scene.name === nextName) return;
    this.capture();
    const project = this.value.project!;
    this.changed({ ...project, plugins: project.plugins.map(plugin => plugin.id === id ? { ...plugin, name: nextName } : plugin) });
  }
  selectPlugin(id: string) {
    const project = this.value.project, engine = this.engine;
    if (!project || !engine || this.value.busy || this.value.exporting || engine.exporting) return;
    engine.pause();
    this.capture();
    const current = this.value.project!, plugin = current.plugins.find(p => p.id === id);
    if (!plugin) return;
    this.auditionTime = engine.timelineState().time;
    this.displayedPluginId = id;
    engine.setSceneEnabled(!!pluginFor(plugin.pluginId));
    engine.applyPlugin(plugin.pluginId, plugin.state);
    this.changed({ ...current, activePluginId: id });
    this.captureAfterCommand();
  }
  addPlugin(pluginId: PluginId) {
    if (!this.value.project || !this.engine || this.value.busy || this.value.exporting || this.value.project.plugins.length >= 100) return;
    this.capture();
    const project = this.value.project!, definition = pluginFor(pluginId), id = crypto.randomUUID();
    if(!definition)return;
    const instance = { id, pluginId, name: definition.name, color: nextSceneColor(project.plugins.map(p => p.color)), settingsVersion: 1 as const, automation: {}, state: { controls: {} } };
    this.engine.pause();
    this.auditionTime = this.engine.timelineState().time;
    this.displayedPluginId = id;
    this.engine.setSceneEnabled(true);
    this.engine.applyPlugin(pluginId, instance.state);
    this.changed({ ...project, plugins: [...project.plugins, instance], activePluginId: id, initialSceneId: project.initialSceneId ?? id,
      cuts: project.plugins.length ? project.cuts : [{ time: 0, sceneId: id }] });
    this.captureAfterCommand();
  }
  duplicatePlugin(sourceId: string) {
    const engine = this.engine;
    if (!this.value.project || !engine || this.value.busy || this.value.exporting || engine.exporting || this.value.project.plugins.length >= 100) return;
    if (!this.value.project.plugins.some(plugin => plugin.id === sourceId)) return;
    engine.pause();
    this.capture();
    const project = this.value.project!, index = project.plugins.findIndex(plugin => plugin.id === sourceId), source = project.plugins[index];
    const names = new Set(project.plugins.map(plugin => plugin.name));
    let name = '', number = 1;
    do {
      const suffix = number === 1 ? ' copy' : ` copy ${number}`;
      name = source.name.slice(0, 120 - suffix.length) + suffix;
      number++;
    } while (names.has(name));
    const copy = { ...structuredClone(source), id: crypto.randomUUID(), name,
      color: nextSceneColor(project.plugins.map(plugin => plugin.color)), automation: {} };
    this.auditionTime = engine.timelineState().time;
    this.displayedPluginId = copy.id;
    engine.setSceneEnabled(!!pluginFor(copy.pluginId));
    engine.applyPlugin(copy.pluginId, copy.state);
    this.changed({ ...project, plugins: [...project.plugins.slice(0, index + 1), copy, ...project.plugins.slice(index + 1)], activePluginId: copy.id });
    this.closeAutomation();
    this.captureAfterCommand();
  }
  removePlugin(id: string) {
    if (!this.value.project || !this.engine || this.value.busy || this.value.exporting) return;
    this.capture();
    const project = this.value.project!, index = project.plugins.findIndex(plugin => plugin.id === id);
    if (index < 0) return;
    if(project.cuts.some(cut=>cut.time===this.value.selectedCutTime&&cut.sceneId===id))this.update({selectedCutTime:null});
    const remaining = project.plugins.filter(plugin => plugin.id !== id);
    let activePluginId = project.activePluginId;
    if (activePluginId === id) {
      const next = remaining[Math.min(index, remaining.length - 1)];
      activePluginId = next?.id ?? null;
      this.displayedPluginId = activePluginId;
      this.auditionTime = this.engine.timelineState().time;
      this.engine.setSceneEnabled(!!next&&!!pluginFor(next.pluginId));
      if (next) this.engine.applyPlugin(next.pluginId, next.state);
    }
    this.changed({ ...project, plugins: remaining, activePluginId,
      initialSceneId: project.initialSceneId === id ? remaining[0]?.id ?? null : project.initialSceneId,
      cuts: project.cuts.filter(cut => cut.sceneId !== id) });
  }
  cut() {
    if (!this.engine || !this.value.project || this.value.busy || this.value.exporting || this.engine.exporting) return;
    this.capture();
    const project = this.value.project!, { time, duration } = this.engine.timelineState();
    if (!project.activePluginId || !project.audio || !Number.isFinite(time) || duration <= 0 || time < 0 || time > duration) return;
    const existing=project.cuts.find(cut=>Math.abs(cut.time-time)<=1e-6);
    const cuts = putCut(project.cuts, { ...existing, time, sceneId: project.activePluginId });
    if (cuts.length > MAX_SCENE_CUTS) return;
    this.changed({ ...project, cuts });
  }
  moveCut(from: number, to: number) {
    if (!this.engine || !this.value.project || this.value.busy || this.value.exporting || this.engine.exporting) return;
    const duration = this.engine.timelineState().duration;
    if (!Number.isFinite(to) || duration <= 0) return;
    this.capture();
    const project = this.value.project!;
    const cuts = moveCut(project.cuts, from, Math.max(0, Math.min(duration, to)));
    if (cuts !== project.cuts) { this.changed({ ...project, cuts: [...cuts] }); if(this.value.selectedCutTime===from)this.update({selectedCutTime:Math.max(0,Math.min(duration,to))}); }
  }
  removeCut(time: number) {
    if (!this.engine || !this.value.project || this.value.busy || this.value.exporting || this.engine.exporting) return;
    this.capture();
    const project = this.value.project!, cuts = project.cuts.filter(cut => cut.time !== time);
    if (cuts.length !== project.cuts.length) { this.changed({ ...project, cuts }); if(this.value.selectedCutTime===time)this.update({selectedCutTime:null}); }
  }
  selectCut(time:number|null) {
    if(this.value.busy||this.value.exporting||this.engine?.exporting)return;
    if(time!==null&&!this.value.project?.cuts.some(cut=>cut.time===time))return;
    if(time!==null){this.engine?.pause();this.capture();this.auditionTime=null;}
    this.update({selectedCutTime:time,...(time!==null?{automationEditor:null}:{})});
  }
  setCutTransition(time:number,transition:CutTransition) {
    if(this.value.busy||this.value.exporting||this.engine?.exporting)return;
    const result=transitionSchema.safeParse(transition),project=this.value.project;
    if(!result.success||!project?.cuts.some(cut=>cut.time===time))return;
    this.capture();
    const latest=this.value.project!;
    this.changed({...latest,cuts:latest.cuts.map(cut=>cut.time===time?{...cut,transition:result.data}:cut)});
  }
  openAutomation(parameterId: string) {
    if (!this.engine || this.value.busy || this.value.exporting || this.engine.exporting) return;
    this.engine.pause(); this.capture();
    const project=this.value.project, scene=project?.plugins.find(plugin=>plugin.id===project.activePluginId), parameter=parameterById.get(parameterId);
    if(!project||!scene||!parameter||!parameterBelongsToPlugin(parameter,scene.pluginId))return;
    if(!scene.automation[parameterId]){
      const value=this.engine.capture().state.controls[parameterId];
      if(typeof value!=='number')return;
      this.changed({...project,plugins:project.plugins.map(plugin=>plugin.id===scene.id?{...plugin,automation:{...plugin.automation,[parameterId]:{base:value,points:[]}}}:plugin)});
    }
    this.update({automationEditor:{sceneId:scene.id,parameterId},selectedCutTime:null});
  }
  closeAutomation() { this.update({automationEditor:null}); }
  setAutomationPoints(sceneId: string, parameterId: string, points: AutomationPoint[]) {
    if(!this.engine||this.value.busy||this.value.exporting||this.engine.exporting)return;
    this.capture();
    const project=this.value.project,scene=project?.plugins.find(plugin=>plugin.id===sceneId),parameter=parameterById.get(parameterId),lane=scene?.automation[parameterId];
    if(!project||!scene||!lane||!parameter)return;
    const result=automationLaneSchema.safeParse({...lane,points});
    if(!result.success||result.data.points.some(point=>point.value<parameter.min||point.value>parameter.max))return;
    this.changed({...project,plugins:project.plugins.map(plugin=>plugin.id===sceneId?{...plugin,automation:{...plugin.automation,[parameterId]:result.data}}:plugin)});
  }
  removeAutomation(sceneId: string, parameterId: string) {
    if(!this.engine||this.value.busy||this.value.exporting||this.engine.exporting)return;
    this.capture();
    const project=this.value.project,scene=project?.plugins.find(plugin=>plugin.id===sceneId);
    if(!project||!scene)return;
    const automation={...scene.automation};delete automation[parameterId];
    this.changed({...project,plugins:project.plugins.map(plugin=>plugin.id===sceneId?{...plugin,automation}:plugin)});
    if(this.displayedPluginId===sceneId){this.engine.applyPlugin(scene.pluginId,scene.state);}
    this.closeAutomation();
  }
  async importAudio(file: File) {
    const project = this.value.project;
    if (!project || !this.engine) return;
    if (file.size > 512 * 1024 * 1024) throw new Error('Audio imports are limited to 512 MB.');
    this.captureAfterCommand();
    await this.save();
    const { duration, analysis, waveform } = await decodeAndAnalyze(await file.arrayBuffer(), status => this.update({ status }));
    this.update({ status: 'Copying audio into project…' });
    const audio = await this.repository.importAudio(project.id, file, duration);
    await this.repository.cacheAnalysis(project.id, audio.hash, analysis);
    await this.repository.cacheWaveform(project.id, audio.hash, waveform);
    this.changed({ ...this.value.project!, audio, editor: { playbackTime: 0, clipRange: { start: 0, end: duration >= .1 ? duration : null } } });
    await this.save();
    this.applying = true;
    try { this.engine.setAudio(this.repository.audioUrl(this.value.project!)); this.engine.setAnalysis(analysis); this.engine.setEditor(this.value.project!.editor); }
    finally { this.applying = false; }
    this.update({ waveform, beats: analyzeBeats(analysis) });
  }
  setExporting(exporting: boolean) { this.update({ exporting }); }
}
