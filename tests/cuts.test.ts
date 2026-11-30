import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sceneAt, putCut, visibleCuts, moveCut, dragCutTime } from '../src/shared/cuts';
import { createProject, projectSchema } from '../src/shared/project';

test('scene resolution is exact, sorted, and independent of seek history', () => {
  const cuts = putCut(putCut([], { time: 20, sceneId: 'a' }), { time: 10, sceneId: 'b' });
  for (const [time, id] of [[30, 'a'], [10, 'b'], [9.99, 'a'], [20, 'a'], [0, 'a']] as const)
    assert.equal(sceneAt(time, 'a', cuts), id);
  assert.deepEqual(putCut(cuts, { time: 10, sceneId: 'c' }), [{ time: 10, sceneId: 'c' }, { time: 20, sceneId: 'a' }]);
  assert.equal(sceneAt(0, 'a', [{ time: 0, sceneId: 'b' }]), 'b');
  assert.equal(sceneAt(0, null, []), null);
});

test('cut markers track absolute zoom and pan windows and retain boundary flags', () => {
  const cuts = [0, 10, 15, 20, 30].map(time => ({ time, sceneId: 'a' }));
  assert.deepEqual(visibleCuts(cuts, 10, 20).map(cut => [cut.time, cut.position]), [[10, 0], [15, 50], [20, 100]]);
  assert.deepEqual(visibleCuts(cuts, 0, 0), []);
});

test('project cuts migrate additively and validate timestamps and scene references', () => {
  const p = createProject('Cuts'), id = p.plugins[0].id;
  const legacy = JSON.parse(JSON.stringify(p)); delete legacy.cuts; delete legacy.initialSceneId;
  const migrated = projectSchema.parse(legacy);
  assert.deepEqual(migrated.cuts, []); assert.equal(migrated.initialSceneId, id);
  for (const cuts of [
    [{ time: -1, sceneId: id }], [{ time: NaN, sceneId: id }], [{ time: 1, sceneId: crypto.randomUUID() }],
    [{ time: 2, sceneId: id }, { time: 1, sceneId: id }],
    [{ time: 1, sceneId: id }, { time: 1, sceneId: id }],
  ]) assert.equal(projectSchema.safeParse({ ...p, cuts }).success, false);
  assert.equal(projectSchema.safeParse({ ...p, initialSceneId: null }).success, false);
  assert.deepEqual(projectSchema.parse({ ...p, cuts: [{ time: 0, sceneId: id }] }).cuts, [{ time: 0, sceneId: id }]);
});


test('cut dragging maps pixel deltas through zoomed viewports and clamps to visible track bounds', () => {
  assert.equal(dragCutTime(15, 100, 1000, 10, 20, 30), 16);
  assert.equal(dragCutTime(15, -2000, 1000, 10, 20, 30), 10);
  assert.equal(dragCutTime(15, 2000, 1000, 10, 20, 30), 20);
  assert.equal(dragCutTime(0, -10, 1000, 0, 30, 30), 0);
  assert.equal(dragCutTime(29, 1000, 1000, 20, 40, 30), 30);
  assert.equal(dragCutTime(15, 100, 0, 10, 20, 30), 15);
  const cuts = [{ time: 0, sceneId: 'a' }, { time: 10, sceneId: 'b' }, { time: 20, sceneId: 'c' }];
  assert.deepEqual(moveCut(cuts, 20, 5), [cuts[0], { time: 5, sceneId: 'c' }, cuts[1]]);
  assert.deepEqual(moveCut(cuts, 20, 10), [cuts[0], { time: 10, sceneId: 'c' }]);
  assert.equal(moveCut(cuts, 25, 10), cuts);
  assert.equal(moveCut(cuts, 10, NaN), cuts);
  assert.equal(moveCut(cuts, 10, -1), cuts);
});


test('older projects gain an opening cut once and intentional edits survive subsequent parses', () => {
  const original = createProject('Older project');
  const legacy = JSON.parse(JSON.stringify(original));
  delete legacy.cutsVersion;
  legacy.cuts = [{ time: 10, sceneId: original.plugins[0].id }];
  const migrated = projectSchema.parse(legacy);
  assert.deepEqual(migrated.cuts.map(cut => cut.time), [0, 10]);
  assert.equal(migrated.cutsVersion, 1);
  const edited = projectSchema.parse({ ...migrated, cuts: [{ time: 5, sceneId: original.plugins[0].id }] });
  assert.deepEqual(edited.cuts.map(cut => cut.time), [5]);
  assert.deepEqual(projectSchema.parse({ ...edited, cuts: [] }).cuts, []);
});

test('transitions use centered source time, exact endpoints, and stable seek results', async () => {
  const {transitionPlanAt,transitionTypes}=await import('../src/shared/cuts');
  for(const type of transitionTypes.filter(type=>type!=='none')){
    const cuts=[{time:10,sceneId:'b',transition:{type,duration:4}}];
    for(const time of [10,8,12,9,11,10]){
      const plan=transitionPlanAt(time,'a',cuts);
      assert.deepEqual(plan,time<=8?{baseSceneId:'a',layers:[]}:time>=12?{baseSceneId:'b',layers:[]}:{baseSceneId:'a',layers:[{sceneId:'b',type,progress:(time-8)/4}]});
    }
  }
  assert.deepEqual(transitionPlanAt(10,'a',[{time:10,sceneId:'b',transition:{type:'none',duration:4}}]),{baseSceneId:'b',layers:[]});
});

test('overlapping transitions compose in cut order; later hard cuts replace earlier blends', async()=>{
  const {transitionPlanAt}=await import('../src/shared/cuts');
  const cuts=[{time:10,sceneId:'b',transition:{type:'crossfade' as const,duration:8}}, {time:12,sceneId:'c',transition:{type:'swipe-left' as const,duration:8}}];
  assert.deepEqual(transitionPlanAt(10,'a',cuts),{baseSceneId:'a',layers:[{sceneId:'b',type:'crossfade',progress:.5},{sceneId:'c',type:'swipe-left',progress:.25}]});
  assert.deepEqual(transitionPlanAt(14,'a',cuts),{baseSceneId:'b',layers:[{sceneId:'c',type:'swipe-left',progress:.75}]});
  assert.deepEqual(transitionPlanAt(10,'a',[...cuts,{time:10,sceneId:'d'}]),{baseSceneId:'d',layers:[]});
  assert.deepEqual(transitionPlanAt(0,'a',[{time:0,sceneId:'a',transition:{type:'crossfade',duration:4}}]),{baseSceneId:'a',layers:[]});
});

test('transition metadata persists, validates, and moves with its cut',()=>{
  const p=createProject('Transitions'),cut={time:10,sceneId:p.plugins[0].id,transition:{type:'swipe-right' as const,duration:2.5}};
  assert.deepEqual(projectSchema.parse({...p,cuts:[cut]}).cuts,[cut]);
  assert.deepEqual(moveCut([cut],10,20),[{...cut,time:20}]);
  for(const transition of [{type:'unknown',duration:1},{type:'crossfade',duration:0},{type:'crossfade',duration:Infinity},{type:'crossfade',duration:-1}])
    assert.equal(projectSchema.safeParse({...p,cuts:[{...cut,transition}]}).success,false);
});

test('Bloom settings persist on project cuts and retain the centered window after moving',async()=>{
  const {transitionPlanAt}=await import('../src/shared/cuts');
  const p=createProject('Bloom'),cut={time:10,sceneId:p.plugins[0].id,transition:{type:'bloom' as const,duration:4}};
  assert.deepEqual(projectSchema.parse({...p,cuts:[cut]}).cuts,[cut]);
  const moved=moveCut([cut],10,20);
  assert.deepEqual(transitionPlanAt(19,'outgoing',moved),{baseSceneId:'outgoing',layers:[{sceneId:cut.sceneId,type:'bloom',progress:.25}]});
});

test('Bloom strength validates 0.25–4×, defaults compatibly, and follows moved cuts',async()=>{
  const {transitionPlanAt}=await import('../src/shared/cuts');
  const p=createProject('Bloom strength'),sceneId=p.plugins[0].id;
  for(const strength of [.25,1,4]){
    const cut={time:10,sceneId,transition:{type:'bloom' as const,duration:4,strength}};
    assert.deepEqual(projectSchema.parse({...p,cuts:[cut]}).cuts,[cut]);
    assert.equal(transitionPlanAt(19,'outgoing',moveCut([cut],10,20)).layers[0].strength,strength);
  }
  for(const strength of [0,.249,4.01,NaN,Infinity])assert.equal(projectSchema.safeParse({...p,cuts:[{time:10,sceneId,transition:{type:'bloom',duration:4,strength}}]}).success,false);
  const legacy={time:10,sceneId,transition:{type:'bloom' as const,duration:4}};
  assert.deepEqual(projectSchema.parse({...p,cuts:[legacy]}).cuts,[legacy]);
});
