import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { automationAt, automationIntegral, moveAutomationPoint, AUTOMATION_EPSILON, automationLaneSchema, putAutomationPoint } from '../src/shared/automation';
import { plugins } from '../src/plugins/registry';
import { parameters } from '../src/shared/parameters';
import { createProject, projectSchema } from '../src/shared/project';
const point=(time:number,value:number)=>({id:crypto.randomUUID(),time,value});
test('automation interpolates linearly, holds endpoints and is independent of sampling order',()=>{
  const lane={base:.35,points:[point(2,-2),point(6,2)]};
  for(const [time,value] of [[10,2],[4,0],[0,-2],[6,2],[3,-1],[2,-2]])assert.equal(automationAt(lane,time),value);
  assert.equal(automationAt({base:.35,points:[]},100),.35);
  assert.equal(automationIntegral(lane,0,8),0);
  assert.equal(automationIntegral(lane,2,4),-2);
  assert.equal(automationIntegral(lane,4,2),2);
  assert.equal(automationIntegral({base:6,points:[]},3,13),60);
  const original=lane.points[0];
  const moved=putAutomationPoint(lane.points,{...original,time:7,value:1});
  assert.equal(moved[1].id,original.id);assert.equal(moved[1].time,7);
  assert.deepEqual(putAutomationPoint(lane.points,point(6,1)).map(p=>p.value),[-2,1]);
});
test('project automation validates parameter ownership, bounds, anchor identity and time order',()=>{
  const project=createProject('Automation');
  const withLane=(lane:unknown,id='cyl-flow')=>({...project,plugins:[{...project.plugins[0],automation:{[id]:lane}}]});
  const lane={base:.35,points:[point(0,-2),point(10,2)]};
  assert.deepEqual(projectSchema.parse(withLane(lane)).plugins[0].automation['cyl-flow'],lane);
  for(const invalid of [{...lane,base:3},{...lane,points:[point(-1,0)]},{...lane,points:[point(0,NaN)]},{...lane,points:[point(1,0),point(1,1)]},{...lane,points:[lane.points[0],{...lane.points[0],time:1}]}])assert.equal(projectSchema.safeParse(withLane(invalid)).success,false);
  assert.equal(projectSchema.safeParse(withLane(lane,'gain')).success,false);
  assert.equal(projectSchema.safeParse(withLane(lane,'unknown')).success,false);
  const legacy=JSON.parse(JSON.stringify(project));delete legacy.plugins[0].automation;
  assert.deepEqual(projectSchema.parse(legacy).plugins[0].automation,{});
});
test('automation parameter metadata matches all renderer sliders in physical units',()=>{
  const html=readFileSync('src/engine/controls.html','utf8')+[...new Map(plugins.map(plugin=>[plugin.panelId,plugin.controlsHtml??''])).values()].join('');
  for(const parameter of parameters){
    const tag=html.match(new RegExp(`<input[^>]*id="${parameter.id}"[^>]*>`))![0];
    const attrs=Object.fromEntries([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map(m=>[m[1],m[2]]));
    assert.equal(attrs.type,'range');assert.equal(parameter.min,Number(attrs.min),parameter.id);assert.equal(parameter.max,Number(attrs.max),parameter.id);
    assert.equal(parameter.step,attrs.step==='any'?0:Number(attrs.step),parameter.id);
  }
  const controller=readFileSync('visualizer.js','utf8');
  const defaults=controller.match(/const defaults = \{([^\n]+)\};/)![1];
  const ids=[...defaults.matchAll(/(?:'([^']+)'|(\w+)):/g)].map(m=>m[1]??m[2]);
  assert.deepEqual([...parameters.map(p=>p.id)].sort(),[...new Set([...ids,...plugins.flatMap(plugin=>Object.keys(plugin.numericDefaults??{}))])].sort());
});


test('dragging anchors preserves neighbors and clamps with an epsilon gap in either direction',()=>{
  const points=[point(0,-1),point(10,0),point(20,1)];
  for(const [requested,expected] of [[-5,AUTOMATION_EPSILON],[25,20-AUTOMATION_EPSILON]]){
    const moved=moveAutomationPoint(points,{...points[1],time:requested,value:.75});
    assert.equal(moved.length,3);
    assert.deepEqual(moved.map(p=>p.id),points.map(p=>p.id));
    assert.equal(moved[0],points[0]);assert.equal(moved[2],points[2]);
    assert.ok(Math.abs(moved[1].time-expected)<1e-12);
    assert.equal(moved[1].value,.75);
    assert.equal(automationLaneSchema.safeParse({base:0,points:moved}).success,true);
  }
  const late=[point(86399,0),point(86399.5,0),point(86400,0)];
  const clamped=moveAutomationPoint(late,{...late[1],time:86400,value:1});
  assert.equal(automationLaneSchema.safeParse({base:0,points:clamped}).success,true);
  const close=[point(0,0),point(1.0000001e-6,0),point(2.0000002e-6,0)];
  const constrained=moveAutomationPoint(close,{...close[1],time:0,value:.5});
  assert.equal(automationLaneSchema.safeParse({base:0,points:constrained}).success,true);
});
