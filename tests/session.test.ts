import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Engine, TransitionFrame } from 'virtual:rama-engine';
import { createProject, type Project, type PluginState } from '../src/shared/project';
import { LocalProjectRepository } from '../src/client/repository';
import {pluginFor} from '../src/plugins/registry';
import { StudioSession } from '../src/client/session';
import {ApplicationState} from '../src/client/application-state';

globalThis.document = { title: '' } as Document;
class MemoryRepository extends LocalProjectRepository {
  documents = new Map<string, Project>();
  submitted: Project[] = [];
  fail = false;
  gate: Promise<void> | null = null;
  override async list() { return { projects: [...this.documents.values()], errors: [], directory: '/test/projects' }; }
  override async create(name: string) { const project = createProject(name); this.documents.set(project.id, structuredClone(project)); return project; }
  override async load(id: string) { return structuredClone(this.documents.get(id)!); }
  override async renameProject(id: string, name: string, revision: number) {
    const current=await this.load(id);if(current.revision!==revision)throw new Error('Stale revision');
    return this.save({...current,name});
  }
  override async duplicate(id: string, revision: number) {
    if(this.fail)throw new Error('Disk unavailable');
    const source=await this.load(id);if(source.revision!==revision)throw new Error('Stale revision');
    const copy={...structuredClone(source),id:crypto.randomUUID(),name:source.name+' copy',revision:0};
    this.documents.set(copy.id,structuredClone(copy));return copy;
  }
  override async delete(id:string,revision:number) {
    if(this.fail)throw new Error('Disk unavailable');
    const project=this.documents.get(id);if(!project||project.revision!==revision)throw new Error('Stale revision');
    this.documents.delete(id);
  }
  override async save(project: Project) {
    this.submitted.push(structuredClone(project));
    const gate = this.gate; this.gate = null;
    if (gate) await gate;
    if (this.fail) throw new Error('Disk unavailable');
    const saved = { ...project, revision: project.revision + 1, updatedAt: new Date().toISOString() };
    this.documents.set(saved.id, structuredClone(saved)); return saved;
  }
}
function fixture() {
  const repository = new MemoryRepository(), session = new StudioSession(repository);
  let state: PluginState = { controls: {} }, editor = { playbackTime: 0, clipRange: { start: 0, end: null as number | null } };
  let resolveFrame: (time: number, exporting: boolean) => TransitionFrame | void = () => {};
  let clock = { time: 0, duration: 0, paused: true };
  let prepareExport:(start:number,end:number)=>Promise<void>=async()=>{};
  const engine: Engine & { exporting: boolean } = {
    ready: true, exporting: false,
    capture: () => ({ state: structuredClone(state), ...editor, highPrecision: false }),
    beginTransition() { const saved=structuredClone(state); return {state:saved,apply(_id,value){state=structuredClone(value);},restore(){state=structuredClone(saved);}}; },
    applyAutomation(values,motion) { Object.assign(state.controls,values);Object.assign(state,structuredClone(motion??{})); },
    applyPlugin: (_id, value) => { state = structuredClone(value); },
    setExportPreparation(prepare){prepareExport=prepare;},
    setSceneResolver(resolve) { resolveFrame = resolve; }, pause() { clock.paused = true; }, setSceneEnabled() {}, setAudio() {}, setAnalysis() {}, setOutput() {}, setEditor: value => { editor = structuredClone(value); },
    timelineState: () => ({start:0,end:clock.duration,...clock,exporting:engine.exporting}), setTimelineView() {},
  };
  session.attach(engine);
  return { session, repository, engine,prepareExport:(start:number,end:number)=>prepareExport(start,end),
    setClock(time: number, paused = true, duration = 30) { clock = { time, paused, duration }; editor.playbackTime = time; },
    frame(time: number, exporting = false) { return resolveFrame(time, exporting); },
    edit: (value: number) => { state.controls.gain = value; session.capture(); } };
}
test('edits made during an in-flight save survive and are saved using the next revision', async () => {
  const { session, repository, edit } = fixture();
  await session.create('Race');
  let release!: () => void;
  repository.gate = new Promise<void>(resolve => { release = resolve; });
  edit(1.5);
  const firstSave = session.save();
  session.rename('Latest name'); edit(2);
  release(); await firstSave;
  assert.equal(repository.submitted.length, 2);
  assert.equal(repository.submitted[1].revision, repository.submitted[0].revision + 1);
  assert.equal(repository.submitted[1].name, 'Latest name');
  assert.equal(repository.submitted[1].plugins[0].state.controls.gain, 2);
  assert.equal(session.getSnapshot().dirty, false);
});
test('failed saves retain edits and retry explicitly without replacing the project', async () => {
  const { session, repository, edit } = fixture();
  await session.create('Retry');
  repository.fail = true; edit(2.5);
  await assert.rejects(session.save(), /Disk unavailable/);
  assert.equal(session.getSnapshot().dirty, true);
  assert.equal(session.getSnapshot().project!.plugins[0].state.controls.gain, 2.5);
  repository.fail = false; await session.save();
  assert.equal(session.getSnapshot().dirty, false);
  assert.equal(session.getSnapshot().error, '');
});
test('multiple instances retain independent settings; project switching flushes edits', async () => {
  const { session, repository, edit, engine } = fixture();
  await session.create('One');
  const firstProjectId = session.getSnapshot().project!.id, firstInstance = session.getSnapshot().project!.activePluginId;
  edit(1.5); session.addPlugin('cylinder'); edit(2.5);
  const secondInstance = session.getSnapshot().project!.activePluginId;
  session.selectPlugin(firstInstance!);
  assert.equal(engine.capture().state.controls.gain, 1.5);
  session.selectPlugin(secondInstance!);
  assert.equal(engine.capture().state.controls.gain, 2.5);
  await session.create('Two');
  assert.equal((await repository.load(firstProjectId)).plugins.length, 2);
  await session.open(firstProjectId);
  assert.equal(engine.capture().state.controls.gain, 2.5);
  await session.save();
});
test('export-time state cannot overwrite the source project snapshot', async () => {
  const { session, engine, edit } = fixture();
  await session.create('Export'); edit(1.5); await session.save();
  engine.exporting = true; session.setExporting(true); edit(99);
  assert.equal(session.getSnapshot().project!.plugins[0].state.controls.gain, 1.5);
  assert.equal(session.getSnapshot().dirty, false);
  engine.exporting = false; session.setExporting(false);
});

test('returning home saves edits, refreshes the library, and clears the loaded audio', async () => {
  const { session, repository, engine, edit } = fixture();
  const audioChanges: (string | null)[] = [];
  engine.setAudio = url => { audioChanges.push(url); };
  await session.create('Home navigation');
  const id = session.getSnapshot().project!.id;
  session.rename('Renamed project'); edit(2.2);
  await session.run(() => session.goHome());
  assert.equal(session.getSnapshot().project, null);
  assert.equal(session.getSnapshot().dirty, false);
  assert.equal(session.getSnapshot().projects.find(project => project.id === id)!.name, 'Renamed project');
  assert.equal((await repository.load(id)).plugins[0].state.controls.gain, 2.2);
  assert.equal(audioChanges.at(-1), null);
  await session.run(() => session.open(id));
  assert.equal(session.getSnapshot().project!.name, 'Renamed project');
  assert.equal(engine.capture().state.controls.gain, 2.2);
});
test('returning home stays in the project when saving fails', async () => {
  const { session, repository, edit } = fixture();
  await session.create('Keep edits');
  const id = session.getSnapshot().project!.id;
  edit(2.7); repository.fail = true;
  await session.run(() => session.goHome());
  assert.equal(session.getSnapshot().project!.id, id);
  assert.equal(session.getSnapshot().dirty, true);
  assert.match(session.getSnapshot().error, /Disk unavailable/);
  repository.fail = false;
  await session.save();
});

test('parameter edits autosave to the repository without a manual save', { timeout: 4000 }, async () => {
  const { session, repository, edit } = fixture();
  await session.create('Autosave');
  const id = session.getSnapshot().project!.id;
  edit(2.1);
  await new Promise<void>(resolve => {
    const unsubscribe = session.subscribe(() => {
      if (!session.getSnapshot().dirty) { unsubscribe(); resolve(); }
    });
  });
  assert.equal((await repository.load(id)).plugins[0].state.controls.gain, 2.1);
  assert.equal(session.getSnapshot().status, 'Saved to disk');
});

test('cached waveforms load with audio, stay outside project documents, and clear on Home', async () => {
  const { extractWaveform } = await import('../src/shared/waveform');
  const { ANALYSIS_VERSION } = await import('../src/shared/project');
  const { session, repository } = fixture();
  const project = await repository.create('Cached waveform'), hash = 'c'.repeat(64);
  project.audio = { name: 'tone.wav', hash, file: `assets/${hash}.wav`, duration: 1 };
  repository.documents.set(project.id, structuredClone(project));
  const waveform = extractWaveform([new Float32Array([-.5, .5])], 22050);
  repository.analysis = async () => ({ version: ANALYSIS_VERSION, bands: 96, fps: 32, frames: 32, samples: new Uint8Array(96 * 32) });
  repository.waveform = async () => waveform;
  await session.run(() => session.open(project.id));
  assert.deepEqual(session.getSnapshot().waveform, waveform);
  assert.equal('waveform' in session.getSnapshot().project!, false);
  assert.equal('beats' in session.getSnapshot().project!, false);
  assert.ok(Array.isArray(session.getSnapshot().beats?.beats));
  await session.run(() => session.goHome());
  assert.equal(session.getSnapshot().waveform, null);
  assert.equal(session.getSnapshot().beats, null);
});


test('deleting scene cards retains active edits and surviving colors; empty projects reopen and accept scenes', async () => {
  const { session, repository, engine, edit } = fixture();
  let enabled = true;
  engine.setSceneEnabled = value => { enabled = value; };
  await session.create('Scene deletion');
  const first = session.getSnapshot().project!.plugins[0];
  session.addPlugin('spectrum');
  const second = session.getSnapshot().project!.plugins[1];
  assert.notEqual(first.color, second.color);
  edit(2.8);
  session.removePlugin(first.id);
  let project = session.getSnapshot().project!;
  assert.equal(project.activePluginId, second.id);
  assert.equal(project.plugins[0].color, second.color);
  assert.equal(engine.capture().state.controls.gain, 2.8);
  session.addPlugin('cylinder');
  const third = session.getSnapshot().project!.plugins[1];
  session.removePlugin(third.id);
  assert.equal(session.getSnapshot().project!.activePluginId, second.id);
  assert.equal(engine.capture().state.controls.gain, 2.8);
  engine.exporting = true; session.setExporting(true);
  session.removePlugin(second.id);
  assert.equal(session.getSnapshot().project!.plugins.length, 1);
  engine.exporting = false; session.setExporting(false);
  session.removePlugin(second.id);
  project = session.getSnapshot().project!;
  assert.deepEqual(project.plugins, []);
  assert.equal(project.activePluginId, null);
  assert.equal(enabled, false);
  await session.save();
  assert.deepEqual((await repository.load(project.id)).plugins, []);
  await session.goHome(); await session.open(project.id);
  assert.equal(enabled, false);
  session.addPlugin('spectrum');
  assert.equal(enabled, true);
  assert.equal(session.getSnapshot().project!.plugins.length, 1);
  await session.save();
});


async function cutFixture() {
  const f = fixture();
  const project = await f.repository.create('Cuts');
  const hash = 'd'.repeat(64);
  project.audio = { name: 'track.wav', hash, file: `assets/${hash}.wav`, duration: 30 };
  f.repository.documents.set(project.id, project);
  const { ANALYSIS_VERSION } = await import('../src/shared/project');
  const { extractWaveform } = await import('../src/shared/waveform');
  f.repository.analysis = async () => ({ version: ANALYSIS_VERSION, bands: 96, fps: 32, frames: 1, samples: new Uint8Array(96) });
  f.repository.waveform = async () => extractWaveform([new Float32Array(30)], 1);
  await f.session.open(project.id);
  f.setClock(0);
  f.edit(1);
  f.session.addPlugin('spectrum'); f.edit(2);
  return f;
}

test('Cut saves selected scenes at absolute playhead times, replaces duplicates and follows seeks both ways', async () => {
  const { session, engine, repository, setClock, frame } = await cutFixture();
  const [first, second] = session.getSnapshot().project!.plugins;
  setClock(10); session.selectPlugin(second.id); frame(10);
  assert.equal(engine.capture().state.controls.gain, 2, 'paused selection auditions the requested scene');
  session.cut();
  assert.deepEqual(session.getSnapshot().project!.cuts, [{ time: 0, sceneId: first.id }, { time: 10, sceneId: second.id }]);
  setClock(5); frame(5);
  assert.equal(engine.capture().state.controls.gain, 1);
  assert.equal(session.getSnapshot().project!.activePluginId, first.id);
  setClock(10); frame(10);
  assert.equal(engine.capture().state.controls.gain, 2, 'cut takes effect at the exact timestamp');
  setClock(20); session.selectPlugin(first.id); session.cut();
  setClock(10); session.selectPlugin(first.id); session.cut();
  assert.deepEqual(session.getSnapshot().project!.cuts, [{ time: 0, sceneId: first.id }, { time: 10, sceneId: first.id }, { time: 20, sceneId: first.id }]);
  session.selectPlugin(second.id); session.cut();
  setClock(25, false); frame(25);
  assert.equal(engine.capture().state.controls.gain, 1);
  setClock(10, false); frame(10);
  assert.equal(engine.capture().state.controls.gain, 2);
  setClock(9.999, false); frame(9.999);
  assert.equal(engine.capture().state.controls.gain, 1);
  await session.save();
  const saved = await repository.load(session.getSnapshot().project!.id);
  assert.equal(saved.cuts.length, 3);
  await session.goHome(); await session.open(saved.id);
  setClock(15); frame(15);
  assert.equal(engine.capture().state.controls.gain, 2);
  await session.save();
});

test('export frame resolution follows cuts and restores the audition without persisting transient state', async () => {
  const { session, engine, setClock, frame } = await cutFixture();
  const [first, second] = session.getSnapshot().project!.plugins;
  setClock(10); session.selectPlugin(second.id); session.cut();
  setClock(20); session.selectPlugin(first.id); session.cut();
  setClock(5); session.selectPlugin(second.id);
  await session.save();
  const before = structuredClone(session.getSnapshot().project);
  session.setExporting(true); engine.exporting = true;
  for (const [time, gain] of [[0, 1], [9.999, 1], [10, 2], [19.999, 2], [20, 1], [29, 1], [12, 2]]) {
    frame(time, true);
    assert.equal(engine.capture().state.controls.gain, gain);
    session.capture(); session.cut(); session.removePlugin(second.id);
    assert.deepEqual(session.getSnapshot().project, before);
  }
  engine.exporting = false; session.setExporting(false); frame(5);
  assert.equal(engine.capture().state.controls.gain, 2, 'restore the paused audition after completion or cancellation');
  assert.deepEqual(session.getSnapshot().project, before);
  setClock(6, false); frame(6);
  assert.equal(engine.capture().state.controls.gain, 1, 'play resumes the sequence');
  await session.save();
});

test('deleting a scene removes its cut references and replaces a deleted starting scene', async () => {
  const { session, setClock, frame, engine } = await cutFixture();
  const [first, second] = session.getSnapshot().project!.plugins;
  setClock(10); session.selectPlugin(second.id); session.cut();
  session.removePlugin(first.id);
  assert.equal(session.getSnapshot().project!.initialSceneId, second.id);
  setClock(0); frame(0); assert.equal(engine.capture().state.controls.gain, 2);
  session.removePlugin(second.id);
  assert.deepEqual(session.getSnapshot().project!.cuts, []);
  assert.equal(session.getSnapshot().project!.initialSceneId, null);
  session.addPlugin('cylinder');
  assert.equal(session.getSnapshot().project!.initialSceneId, session.getSnapshot().project!.activePluginId);
  await session.save();
});


test('first scenes receive a zero cut, cut edits persist, and removed zero cuts stay removed', async () => {
  const { session, engine, repository, setClock, frame } = await cutFixture();
  const [first, second] = session.getSnapshot().project!.plugins;
  assert.deepEqual(session.getSnapshot().project!.cuts, [{ time: 0, sceneId: first.id }]);
  setClock(10); session.selectPlugin(second.id); session.cut();
  session.moveCut(10, 12.5);
  assert.deepEqual(session.getSnapshot().project!.cuts, [{ time: 0, sceneId: first.id }, { time: 12.5, sceneId: second.id }]);
  setClock(12); frame(12); assert.equal(engine.capture().state.controls.gain, 1);
  setClock(12.5); frame(12.5); assert.equal(engine.capture().state.controls.gain, 2);
  engine.exporting = true;
  session.moveCut(12.5, 2); session.removeCut(0);
  assert.equal(session.getSnapshot().project!.cuts[1].time, 12.5);
  assert.equal(session.getSnapshot().project!.cuts[0].time, 0);
  engine.exporting = false;
  session.moveCut(12.5, NaN); assert.equal(session.getSnapshot().project!.cuts[1].time, 12.5);
  session.moveCut(12.5, 0);
  assert.deepEqual(session.getSnapshot().project!.cuts, [{ time: 0, sceneId: second.id }]);
  session.removeCut(0);
  await session.save();
  const id = session.getSnapshot().project!.id;
  await session.goHome(); await session.open(id);
  assert.deepEqual(session.getSnapshot().project!.cuts, [], 'reopening must not recreate an intentionally deleted opening cut');
  assert.deepEqual((await repository.load(id)).cuts, []);
  session.removePlugin(first.id); session.removePlugin(second.id);
  session.addPlugin('spectrum');
  assert.deepEqual(session.getSnapshot().project!.cuts, [{ time: 0, sceneId: session.getSnapshot().project!.activePluginId }]);
  await session.save();
});

test('scene automation samples preview/exports without persisting sampled values and survives reopen', async()=>{
  const {session,engine,repository,setClock,frame}=fixture();
  await session.create('Automated');
  engine.applyPlugin('cylinder',{controls:{'cyl-flow':.35}});session.capture();
  const id=session.getSnapshot().project!.plugins[0].id;
  session.openAutomation('cyl-flow');
  assert.deepEqual(session.getSnapshot().automationEditor,{sceneId:id,parameterId:'cyl-flow'});
  assert.deepEqual(session.getSnapshot().project!.plugins[0].automation['cyl-flow'],{base:.35,points:[]});
  const points=[{id:crypto.randomUUID(),time:0,value:-2},{id:crypto.randomUUID(),time:10,value:2}];
  session.setAutomationPoints(id,'cyl-flow',points);
  setClock(5);frame(5);assert.equal(engine.capture().state.controls['cyl-flow'],0);
  session.capture();await session.save();
  const saved=await repository.load(session.getSnapshot().project!.id);
  assert.equal(saved.plugins[0].state.controls['cyl-flow'],.35);
  assert.deepEqual(saved.plugins[0].automation['cyl-flow'].points,points);
  engine.exporting=true;session.setExporting(true);
  const before=structuredClone(session.getSnapshot().project);
  frame(10,true);assert.equal(engine.capture().state.controls['cyl-flow'],2);
  frame(0,true);assert.equal(engine.capture().state.controls['cyl-flow'],-2);
  session.setAutomationPoints(id,'cyl-flow',[]);session.removeAutomation(id,'cyl-flow');
  assert.deepEqual(session.getSnapshot().project,before);
  engine.exporting=false;session.setExporting(false);frame(5);
  assert.equal(engine.capture().state.controls['cyl-flow'],0);
  session.closeAutomation();assert.equal(session.getSnapshot().automationEditor,null);
  await session.goHome();await session.open(saved.id);setClock(2);frame(2);
  assert.ok(Math.abs(Number(engine.capture().state.controls['cyl-flow'])+1.2)<1e-10);
  engine.applyAutomation({'cyl-flow':.8});session.capture('cyl-flow');
  const edited=session.getSnapshot().project!.plugins[0];
  assert.equal(edited.automation['cyl-flow'].points.find(point=>point.time===2)!.value,.8);
  assert.equal(edited.state.controls['cyl-flow'],.35);
  session.removeAutomation(id,'cyl-flow');assert.equal(engine.capture().state.controls['cyl-flow'],.35);
  await session.save();
});

test('speed automation integrates from saved anchors and retains independent instance curves',async()=>{
  const {session,engine,setClock,frame}=fixture();await session.create('Rotation');
  engine.applyPlugin('cylinder',{controls:{'cyl-speed':6,'cyl-axis-x':true,'cyl-axis-y':false,'cyl-axis-z':true},rotation:{time:0,angles:[.1,.2,.3]}});session.capture();
  const first=session.getSnapshot().project!.plugins[0].id;
  session.openAutomation('cyl-speed');
  session.setAutomationPoints(first,'cyl-speed',[{id:crypto.randomUUID(),time:0,value:0},{id:crypto.randomUUID(),time:10,value:20}]);
  setClock(10);frame(10);
  assert.ok(Math.abs(engine.capture().state.rotation!.angles[0]-(.1+100*Math.PI/180))<1e-10);
  setClock(5);frame(5);assert.ok(Math.abs(engine.capture().state.rotation!.angles[0]-(.1+25*Math.PI/180))<1e-10);
  session.capture();assert.deepEqual(session.getSnapshot().project!.plugins[0].state.rotation,{time:0,angles:[.1,.2,.3]});
  session.addPlugin('cylinder');const second=session.getSnapshot().project!.plugins[1];assert.deepEqual(second.automation,{});
  session.selectPlugin(first);frame(5);assert.ok(Math.abs(engine.capture().state.rotation!.angles[0]-(.1+25*Math.PI/180))<1e-10);
  session.capture('reset');assert.deepEqual(session.getSnapshot().project!.plugins[0].automation,{});
  await session.save();
});

test('duplicating a scene copies independent parameters with a new color and no timeline data',async()=>{
  const {session,engine,repository}=fixture();await session.create('Duplicate');
  engine.applyPlugin('cylinder',{controls:{'cyl-flow':.35,'cyl-glow':1.2},camera:{position:[100,200,300],forward:[0,1,0],up:[0,0,1]},rotation:{time:2,angles:[.1,.2,.3]}});
  session.capture();
  const originalId=session.getSnapshot().project!.activePluginId!;
  session.openAutomation('cyl-flow');
  session.setAutomationPoints(originalId,'cyl-flow',[{id:crypto.randomUUID(),time:0,value:-1},{id:crypto.randomUUID(),time:10,value:1}]);
  const before=structuredClone(session.getSnapshot().project!);
  session.duplicatePlugin(originalId);
  const project=session.getSnapshot().project!,[original,copy]=project.plugins;
  assert.equal(copy.name,`${original.name} copy`);
  assert.notEqual(copy.id,original.id);assert.notEqual(copy.color,original.color);
  assert.equal(copy.pluginId,original.pluginId);assert.equal(project.activePluginId,copy.id);
  assert.deepEqual(copy.state,before.plugins[0].state);
  assert.notEqual(copy.state.controls,original.state.controls);
  assert.notEqual(copy.state.camera!.position,original.state.camera!.position);
  assert.deepEqual(copy.automation,{});
  assert.deepEqual(original.automation,before.plugins[0].automation);
  assert.deepEqual(project.cuts,before.cuts);assert.equal(project.initialSceneId,before.initialSceneId);
  assert.equal(project.cuts.some(cut=>cut.sceneId===copy.id),false);
  assert.equal(session.getSnapshot().automationEditor,null);
  engine.applyPlugin('cylinder',{...engine.capture().state,controls:{'cyl-flow':1.5}});session.capture();
  assert.equal(session.getSnapshot().project!.plugins[0].state.controls['cyl-flow'],.35);
  await session.save();
  const saved=await repository.load(project.id);assert.equal(saved.plugins[1].state.controls['cyl-flow'],1.5);
  await session.goHome();await session.open(project.id);
  assert.equal(session.getSnapshot().project!.plugins[1].color,copy.color);
  assert.deepEqual(session.getSnapshot().project!.cuts,before.cuts);
  await session.save();
});

test('duplicating an inactive scene captures active edits, preserves its own values and blocks export mutations',async()=>{
  const {session,engine,edit}=fixture();await session.create('Inactive copy');
  const sourceId=session.getSnapshot().project!.activePluginId!;edit(1.5);
  session.addPlugin('spectrum');const secondId=session.getSnapshot().project!.activePluginId!;edit(2.5);
  session.duplicatePlugin(sourceId);
  let project=session.getSnapshot().project!;
  assert.equal(project.plugins[1].state.controls.gain,1.5);
  assert.equal(project.plugins.find(plugin=>plugin.id===secondId)!.state.controls.gain,2.5);
  session.duplicatePlugin(sourceId);project=session.getSnapshot().project!;
  assert.equal(project.plugins[1].name,'Outside Rama copy 2');
  assert.equal(new Set(project.plugins.map(plugin=>plugin.color)).size,4);
  engine.exporting=true;session.duplicatePlugin(sourceId);
  assert.equal(session.getSnapshot().project!.plugins.length,4);
  engine.exporting=false;await session.save();
});


test('Inside Rama scenes keep independent settings and automation when cuts switch between modes',async()=>{
  const {session,engine,setClock,frame,repository}=await cutFixture();
  const outsideId=session.getSnapshot().project!.plugins[0].id;
  session.addPlugin('inside-rama');
  const insideId=session.getSnapshot().project!.activePluginId!;
  assert.equal(session.getSnapshot().project!.plugins[2].name,'Inside Rama');
  engine.applyPlugin('inside-rama',{controls:{'cyl-inside':true,'cyl-style':'9','cyl-flow':.35}});session.capture();
  session.openAutomation('cyl-flow');
  assert.equal(session.getSnapshot().automationEditor!.sceneId,insideId);
  session.setAutomationPoints(insideId,'cyl-flow',[{id:crypto.randomUUID(),time:0,value:-2},{id:crypto.randomUUID(),time:10,value:2}]);
  setClock(10);session.selectPlugin(insideId);session.cut();
  setClock(0);frame(0);assert.equal(session.getSnapshot().project!.activePluginId,outsideId);
  setClock(10);frame(10);assert.equal(session.getSnapshot().project!.activePluginId,insideId);
  assert.equal(engine.capture().state.controls['cyl-inside'],true);
  assert.equal(engine.capture().state.controls['cyl-flow'],2);
  engine.exporting=true;session.setExporting(true);frame(0,true);assert.notEqual(engine.capture().state.controls['cyl-inside'],true);
  frame(10,true);assert.equal(engine.capture().state.controls['cyl-inside'],true);
  engine.exporting=false;session.setExporting(false);frame(10);
  await session.save();
  const saved=await repository.load(session.getSnapshot().project!.id);
  assert.equal(saved.plugins[2].pluginId,'inside-rama');
  assert.equal(saved.plugins[0].automation['cyl-flow'],undefined);
  await session.goHome();await session.open(saved.id);setClock(10);frame(10);
  assert.equal(engine.capture().state.controls['cyl-inside'],true);
  await session.save();
});


test('home project mutations refresh the library without loading a project or affecting its source',async()=>{
  const {session,repository}=fixture(),source=await repository.create('Home original');
  await session.refresh();
  assert.equal(await session.renameLibraryProject(source.id,' Renamed home '),true);
  assert.equal(session.getSnapshot().projects[0].name,'Renamed home');assert.equal(session.getSnapshot().project,null);
  assert.equal(await session.duplicateProject(source.id),true);
  assert.equal(session.getSnapshot().projects.length,2);assert.equal(session.getSnapshot().project,null);
  assert.equal((await repository.load(source.id)).name,'Renamed home');
  assert.ok(session.getSnapshot().projects.some(project=>project.name==='Renamed home copy'));
  assert.equal(session.getSnapshot().directory,'/test/projects');
  repository.fail=true;
  assert.equal(await session.renameLibraryProject(source.id,'Failed rename'),false);
  assert.equal((await repository.load(source.id)).name,'Renamed home');
  assert.equal(session.getSnapshot().busy,false);assert.match(session.getSnapshot().error,/Disk unavailable/);
  assert.equal(await session.duplicateProject(source.id),false);assert.equal(session.getSnapshot().projects.length,2);
  repository.fail=false;
  assert.equal(await session.renameLibraryProject(source.id,'Retry name'),true);
  assert.equal(session.getSnapshot().error,'');
  await session.open(source.id);
  assert.equal(await session.duplicateProject(source.id),false);
  await session.save();
});

test('transition editing is exclusive with automation, follows moved flags, and survives reload',async()=>{
  const {session,engine,setClock,repository}=await cutFixture();
  const second=session.getSnapshot().project!.plugins[1];
  setClock(10);session.selectPlugin(second.id);session.cut();session.selectCut(10);
  assert.equal(session.getSnapshot().selectedCutTime,10);
  session.setCutTransition(10,{type:'crossfade',duration:4});
  session.moveCut(10,12);
  assert.equal(session.getSnapshot().selectedCutTime,12);
  assert.deepEqual(session.getSnapshot().project!.cuts[1].transition,{type:'crossfade',duration:4});
  session.openAutomation('gain');assert.equal(session.getSnapshot().selectedCutTime,null);
  session.selectCut(12);assert.equal(session.getSnapshot().automationEditor,null);
  engine.exporting=true;session.setCutTransition(12,{type:'swipe-up',duration:3});
  assert.equal(session.getSnapshot().project!.cuts[1].transition!.type,'crossfade');engine.exporting=false;
  const id=session.getSnapshot().project!.id;await session.save();await session.goHome();await session.open(id);
  assert.deepEqual((await repository.load(id)).cuts[1].transition,{type:'crossfade',duration:4});
  session.selectCut(12);session.removeCut(12);assert.equal(session.getSnapshot().selectedCutTime,null);
  await session.save();
});

test('transition passes evaluate both scenes at source time and restore editor state in preview and exports',async()=>{
  const {session,engine,setClock,frame}=await cutFixture();
  const [first,second]=session.getSnapshot().project!.plugins;
  setClock(10);session.selectPlugin(second.id);session.cut();session.setCutTransition(10,{type:'crossfade',duration:4});
  for(const exporting of [false,true]){
    engine.exporting=exporting;
    for(const time of [9,10,11,9]){
      setClock(time,false);const plan=frame(time,exporting)!;
      assert.equal(plan.layers[0].progress,(time-8)/4);
      const before=engine.capture().state;
      try{
        plan.base();assert.equal(engine.capture().state.controls.gain,1);
        plan.layers[0].apply();assert.equal(engine.capture().state.controls.gain,2);
      }finally{plan.restore();}
      assert.deepEqual(engine.capture().state,before);
      assert.equal(session.getSnapshot().project!.plugins.find(scene=>scene.id===first.id)!.state.controls.gain,1);
    }
  }
  engine.exporting=false;frame(9);await session.save();
});

test('Bloom strength autosaves, reopens, follows cut moves and cannot change during export',async()=>{
  const {session,repository,engine,setClock}=await cutFixture();
  const second=session.getSnapshot().project!.plugins[1];
  setClock(10);session.selectPlugin(second.id);session.cut();
  session.setCutTransition(10,{type:'bloom',duration:4,strength:.25});
  await session.save();
  session.setCutTransition(10,{type:'bloom',duration:4,strength:4});session.moveCut(10,12);
  engine.exporting=true;session.setCutTransition(12,{type:'bloom',duration:4,strength:1});engine.exporting=false;
  const id=session.getSnapshot().project!.id;await session.save();await session.goHome();await session.open(id);
  assert.deepEqual((await repository.load(id)).cuts[1].transition,{type:'bloom',duration:4,strength:4});
  session.setCutTransition(12,{type:'bloom',duration:4,strength:5});
  assert.equal(session.getSnapshot().project!.cuts[1].transition!.strength,4);
  await session.save();
});


test('confirmed project deletion clears the session without recreating pending unsaved work',async()=>{
  const {session,repository,engine,edit}=fixture();await session.create('Delete me');
  const id=session.getSnapshot().project!.id;edit(2);
  const audio=[] as (string|null)[];engine.setAudio=value=>audio.push(value);
  assert.equal(await session.deleteProject(),true);
  assert.equal(repository.documents.has(id),false);assert.equal(session.getSnapshot().project,null);
  assert.equal(session.getSnapshot().dirty,false);assert.equal(session.getSnapshot().busy,false);
  assert.deepEqual(audio,[null]);await session.save();assert.equal(repository.documents.has(id),false);
});

test('project deletion waits for an in-flight save, guards exports, and preserves the open project on failure',async()=>{
  const {session,repository,engine,edit}=fixture();await session.create('Race');edit(2);
  let release!:()=>void;repository.gate=new Promise<void>(resolve=>release=resolve);
  const save=session.save(),deletion=session.deleteProject();release();await save;assert.equal(await deletion,true);
  await session.create('Keep me');const id=session.getSnapshot().project!.id;
  engine.exporting=true;assert.equal(await session.deleteProject(),false);engine.exporting=false;
  repository.fail=true;assert.equal(await session.deleteProject(),false);
  assert.equal(session.getSnapshot().project!.id,id);assert.equal(repository.documents.has(id),true);
  assert.equal(session.getSnapshot().busy,false);repository.fail=false;await session.save();
});


test('save shortcuts during deletion cannot enqueue a write after the project is removed',async()=>{
  const {session,repository,edit}=fixture();await session.create('Delete race');edit(3);
  let release!:()=>void;const gate=new Promise<void>(resolve=>release=resolve);
  const original=repository.delete.bind(repository);
  repository.delete=async(id,revision)=>{await gate;await original(id,revision);};
  const writes=repository.submitted.length,deletion=session.deleteProject();
  await session.save();assert.equal(repository.submitted.length,writes);
  release();assert.equal(await deletion,true);assert.equal(session.getSnapshot().project,null);
});


test('export preparation loads text fonts only for scenes used in the range, including transitions',async t=>{
  const f=await cutFixture(),definition=pluginFor('text')!,original=definition.prepareState;
  const prepared:string[]=[];definition.prepareState=async state=>{prepared.push(String(state.controls['text-font']??'Geo'));};
  t.after(()=>{definition.prepareState=original;});
  f.session.addPlugin('text');f.engine.applyPlugin('text',{controls:{'text-font':'Roboto'}});f.session.capture();
  f.setClock(10);f.session.cut();await f.session.save();
  await f.prepareExport(0,5);assert.deepEqual(prepared,[]);
  await f.prepareExport(10,11);assert.deepEqual(prepared,['Roboto']);
  prepared.length=0;f.session.setCutTransition(10,{type:'crossfade',duration:4});
  await f.prepareExport(9,9);assert.deepEqual(prepared,['Roboto']);
  await f.session.save();
});

test('application tools read unsaved state, reject stale/wrong-project edits and use normal automation capture/autosave',async()=>{
  const {session,engine,repository,setClock}=fixture();await session.create('Live application');
  session.addPlugin('spectrum');setClock(4);
  engine.describeControls=()=>[{id:'gain',name:'Gain',type:'number',value:engine.capture().state.controls.gain??1,disabled:false,min:.4,max:3,step:.05}];
  engine.setParameters=values=>{
    const state=engine.capture().state;Object.assign(state.controls,values);engine.applyPlugin('spectrum',state);
    for(const id of Object.keys(values))session.capture(id);
  };
  const application=new ApplicationState(session,engine),initial=application.state();
  const projectId=initial.project!.id,sceneId=initial.selectedSceneId!;
  assert.equal(initial.project!.name,'Live application');
  assert.equal((await application.execute({name:'get_scene',arguments:{projectId,sceneId}}) as {selected:boolean}).selected,true);
  session.renamePlugin(sceneId,'User renamed this');
  await assert.rejects(application.execute({name:'set_scene_parameters',arguments:{projectId,sceneId,expectedRevision:initial.revision,values:{gain:2}}}),/state changed/);
  await assert.rejects(application.execute({name:'get_scene',arguments:{projectId:crypto.randomUUID(),sceneId}}),/not open/);
  const fresh=application.state();
  await application.execute({name:'set_scene_parameters',arguments:{projectId,sceneId,expectedRevision:fresh.revision,values:{gain:1.5}}});
  assert.equal(session.getSnapshot().project!.plugins.find(scene=>scene.id===sceneId)!.state.controls.gain,1.5);
  session.openAutomation('gain');
  session.setAutomationPoints(sceneId,'gain',[{id:crypto.randomUUID(),time:0,value:1.5}]);
  const automated=application.state();
  await application.execute({name:'set_scene_parameters',arguments:{projectId,sceneId,expectedRevision:automated.revision,values:{gain:2}}});
  const lane=session.getSnapshot().project!.plugins.find(scene=>scene.id===sceneId)!.automation.gain;
  assert.equal(lane.base,1.5);assert.equal(lane.points[1].time,4);assert.equal(lane.points[1].value,2);
  await session.save();
  assert.equal((await repository.load(projectId)).plugins.find(scene=>scene.id===sceneId)!.automation.gain.points[1].value,2);
});
test('application revisions ignore natural playback, tools reject export locks and require explicit selected scene',async()=>{
  const {session,engine,setClock}=fixture();await session.create('Transport');session.addPlugin('spectrum');
  const application=new ApplicationState(session,engine);setClock(1,false);
  const first=application.state();setClock(2,false);assert.equal(application.state().revision,first.revision);
  const projectId=first.project!.id,other=session.getSnapshot().project!.plugins[0].id;
  await assert.rejects(application.execute({name:'set_scene_parameters',arguments:{projectId,sceneId:other,expectedRevision:application.state().revision,values:{gain:1}}}),/Select this scene/);
  engine.exporting=true;
  await assert.rejects(application.execute({name:'select_scene',arguments:{projectId,sceneId:other,expectedRevision:application.state().revision}}),/locked/);
  engine.exporting=false;
  await application.execute({name:'select_scene',arguments:{projectId,sceneId:other,expectedRevision:application.state().revision}});
  assert.equal(session.getSnapshot().project!.activePluginId,other);
  await assert.rejects(application.execute({name:'set_playback',arguments:{projectId,playing:true,expectedRevision:application.state().revision}}),/Import audio/);
  await session.save();
});

test('application seek/playback tools follow cuts and retain playhead through normal session capture',async()=>{
  const f=await cutFixture(),{session,engine,setClock}=f;
  const application=new ApplicationState(session,engine),projectId=application.state().project!.id;
  const first=session.getSnapshot().project!.plugins[0].id;
  engine.seek=time=>setClock(time,true);
  engine.setPlaying=async playing=>setClock(engine.timelineState().time,!playing);
  await application.execute({name:'seek',arguments:{projectId,time:10,expectedRevision:application.state().revision}});
  assert.equal(application.state().playback.time,10);
  assert.equal(session.getSnapshot().project!.activePluginId,first,'seeking leaves scene audition and follows the cuts');
  await application.execute({name:'set_playback',arguments:{projectId,playing:true,expectedRevision:application.state().revision}});
  assert.equal(application.state().playback.playing,true);
  await application.execute({name:'set_playback',arguments:{projectId,playing:false,expectedRevision:application.state().revision}});
  assert.equal(application.state().playback.playing,false);
  await assert.rejects(application.execute({name:'seek',arguments:{projectId,time:31,expectedRevision:application.state().revision}}),/outside/);
  await session.save();
  assert.equal((await f.repository.load(projectId)).editor.playbackTime,10);
});
