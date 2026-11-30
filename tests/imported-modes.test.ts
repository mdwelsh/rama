import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {plugins,pluginFor} from '../src/plugins/registry';
import {ProjectStore} from '../src/server/projects';
import {layoutDmgText} from '../src/plugins/text/renderer';
import type {Font} from '../src/plugins/text/resources';
import {bitmapContours,fontFamily} from '../src/plugins/shared/google-fonts';
import {nextSceneColor} from '../src/shared/scene-colors';

const ids=['concrete','barren','snowscape','oceanic','synthwave','alien','sphere','ember-mandala','hypercube','spectrum-lines','spectrum-terrain','text'];
test('Slowness and Death Process scene modes are independent entries with one unified Text plugin',()=>{
  for(const id of ids)assert.ok(pluginFor(id),id);
  assert.equal(plugins.filter(plugin=>plugin.family==='text').length,1);
  for(const id of ids){const plugin=pluginFor(id)!;assert.equal(typeof plugin.createRenderer,'function');for(const parameter of plugin.parameters)assert.equal(parameter.pluginId,id);}
  for(const id of ['ember-mandala','hypercube','spectrum-lines','spectrum-terrain'])assert.equal(pluginFor(id)!.needsAudioAnalysis,true);
  assert.notEqual(pluginFor('spectrum-lines')!.id,pluginFor('spectrum')!.id);
});

test('Google font mask contours retain holes, closed paths and five-line layout',()=>{
  const mask=Uint8Array.from([255,255,255,255,0,255,255,255,255]);
  const contours=bitmapContours(mask,3,3);assert.equal(contours.length,2);
  const area=(points:number[][])=>points.slice(1).reduce((sum,p,i)=>sum+points[i][0]*p[1]-p[0]*points[i][1],0);
  assert.ok(area(contours[0])*area(contours[1])<0,'holes must have opposite winding');
  for(const contour of contours)assert.deepEqual(contour[0],contour.at(-1));
  assert.deepEqual(bitmapContours(new Uint8Array(9),3,3),[]);
  assert.equal(bitmapContours(Uint8Array.from([255,0,0,255]),2,2).length,2);
  const font:Font=[{'?':1,' ':2},{1:[600,contours],2:[250,[]]}];
  const lines=layoutDmgText(font,'Rama\nStudio\n-dmg\nCafé\nA\tB\nSixth line');
  assert.equal(lines.length,5);assert.ok(lines.every(line=>line.length>0));
  assert.deepEqual(layoutDmgText(font,''),[[]]);
  assert.equal(fontFamily('pressstart'),'Press Start 2P');assert.equal(fontFamily('Roboto'),'Roboto');
});

test('imported scene parameters, selectors, multiline text, colors and automation round trip to disk',async t=>{
  const directory=await mkdtemp(path.join(tmpdir(),'rama-imported-project-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  const store=new ProjectStore(directory),project=await store.create('Imported modes');
  const colors:string[]=[];
  const scenes=ids.map(id=>{
    const plugin=pluginFor(id)!,parameter=plugin.parameters[0],color=nextSceneColor(colors);colors.push(color);
    return {id:crypto.randomUUID(),pluginId:id,name:plugin.name,color,settingsVersion:1 as const,
      state:{controls:{...plugin.numericDefaults,...plugin.defaults,...(id==='text'?{'text-content':'First line\nSecond line '+ 'x'.repeat(150),'text-custom-color':'#12abef','text-color':'custom','text-style':'neon','text-laser-color':'#112233','text-laser-color-enabled':true,'text-flat-color':'#aabbcc','text-flat-color-enabled':true,'text-neon-color':'#123abc','text-neon-color-enabled':true,'text-outline-color':'#aa11ee','text-outline-color-enabled':true}:{})}},
      automation:parameter?{[parameter.id]:{base:parameter.min,points:[{id:crypto.randomUUID(),time:0,value:parameter.min},{id:crypto.randomUUID(),time:2,value:parameter.max}]}}:{}};
  });
  const saved=await store.save(project.id,{...project,plugins:scenes,activePluginId:scenes[0].id,initialSceneId:scenes[0].id,cuts:scenes.map((scene,index)=>({time:index*3,sceneId:scene.id}))});
  const loaded=await store.load(project.id);assert.deepEqual(loaded,saved);assert.deepEqual(loaded.plugins,scenes);
});

import {createBeatTracker,createKickPulse} from '../src/plugins/death-process/audio';
import {rendererPool} from '../src/plugins/shared/renderer-pool';
import type {RenderServices} from '../src/plugins/types';

test('Death Process tempo and kick envelopes remain signal-derived and seek deterministically',()=>{
  const fps=32,frames=1200,onsets=new Float32Array(frames);
  for(let frame=16;frame<frames;frame+=16)onsets[frame]=.1;
  const tracker=createBeatTracker({fps,frames,onsets});assert.ok(Math.abs(tracker.bpm-120)<.1);
  const first=tracker.beatAt(5);tracker.beatAt(20);assert.equal(tracker.beatAt(5),first);
  assert.ok(Math.abs(tracker.beatAt(8)-first-6)<.01);
  const pulse=createKickPulse({fps,frames,onsets});assert.ok(pulse(.53)>0);assert.equal(pulse(.9),0);
  const silent=createKickPulse({fps,frames,onsets:new Float32Array(frames)});assert.equal(silent(5),0);
});

test('related scene entries share GPU resources and dispose only after the last instance',()=>{
  const deleted:unknown[]=[],gl={createBuffer(){return {buffer:true};},deleteBuffer(value:unknown){deleted.push(value);}};
  const services={gl} as unknown as RenderServices;
  let created=0;
  const acquire=rendererPool(({gl})=>{created++;return {buffer:gl.createBuffer()};});
  const first=acquire(services),second=acquire(services);assert.equal(created,1);assert.equal(first.value,second.value);
  first.release();first.release();assert.equal(deleted.length,0);
  second.release();assert.equal(deleted.length,1);
  const next=acquire(services);assert.equal(created,2);next.release();assert.equal(deleted.length,2);
  const fail=rendererPool(({gl})=>{gl.createBuffer();throw new Error('Compile failed');});
  assert.throws(()=>fail(services),/Compile failed/);assert.equal(deleted.length,3);
});
