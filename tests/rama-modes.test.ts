import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createProject, projectSchema } from '../src/shared/project';
import { ProjectStore } from '../src/server/projects';
import { pluginFor } from '../src/plugins/registry';

test('Rama modes have independent identities and new projects start Outside Rama',()=>{
  const project=createProject('Modes');
  assert.equal(project.plugins[0].pluginId,'cylinder');assert.equal(project.plugins[0].name,'Outside Rama');
  assert.equal(project.plugins[0].state.controls['cyl-inside'],false);
  assert.equal(pluginFor('inside-rama')!.name,'Inside Rama');
  assert.equal(pluginFor('cylinder')!.name,'Outside Rama');
});

test('legacy inside scenes migrate without changing identity, parameters, cuts, camera or automation',()=>{
  const project=createProject('Legacy'),scene=project.plugins[0];
  const legacy={...project,plugins:[{...scene,name:'Floating cylinder',state:{controls:{'cyl-inside':true,'cyl-style':'0','cyl-flow':.8},camera:{position:[100,200,300],forward:[0,1,0],up:[0,0,1]},rotation:{time:5,angles:[1,2,3]}},automation:{'cyl-flow':{base:.8,points:[{id:crypto.randomUUID(),time:0,value:1}]}}}]};
  const before=structuredClone(legacy),migrated=projectSchema.parse(legacy);
  assert.equal(migrated.plugins[0].pluginId,'inside-rama');assert.equal(migrated.plugins[0].name,'Inside Rama');
  assert.equal(migrated.plugins[0].id,scene.id);assert.equal(migrated.plugins[0].color,scene.color);
  assert.deepEqual(migrated.plugins[0].state,legacy.plugins[0].state);
  assert.deepEqual(migrated.plugins[0].automation,legacy.plugins[0].automation);
  assert.deepEqual(migrated.cuts,legacy.cuts);assert.equal(migrated.activePluginId,legacy.activePluginId);
  assert.deepEqual(legacy,before);assert.deepEqual(projectSchema.parse(migrated),migrated);
  assert.equal(projectSchema.parse({...legacy,plugins:[{...legacy.plugins[0],name:'My interior'}]}).plugins[0].name,'My interior');
  assert.equal(projectSchema.parse({...project,plugins:[{...scene,name:'Floating cylinder copy 2'}]}).plugins[0].name,'Outside Rama copy 2');
});

test('mode migration reads leave files intact and new Inside Rama mode round trips on save',async t=>{
  const directory=await mkdtemp(path.join(tmpdir(),'rama-modes-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  const store=new ProjectStore(directory),project=await store.create('Disk modes');
  const filename=path.join(store.directory(project.id),'project.rama.json');
  const source=JSON.stringify({...project,plugins:[{...project.plugins[0],name:'Floating cylinder',state:{controls:{'cyl-inside':true,'cyl-style':'9'}}}]});
  await writeFile(filename,source);
  const migrated=await store.load(project.id);
  assert.equal(migrated.plugins[0].pluginId,'inside-rama');assert.equal(await readFile(filename,'utf8'),source);
  const saved=await store.save(project.id,migrated);
  assert.equal(saved.plugins[0].pluginId,'inside-rama');assert.deepEqual((await store.load(project.id)).plugins,saved.plugins);
  assert.equal(JSON.parse(await readFile(filename,'utf8')).plugins[0].pluginId,'inside-rama');
});

test('unavailable plugins retain parameters, automation and cut references on disk',async t=>{
  const directory=await mkdtemp(path.join(tmpdir(),'rama-missing-plugin-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  const store=new ProjectStore(directory),project=await store.create('Missing plugin');
  const scene=project.plugins[0];
  const missing={...scene,pluginId:'uninstalled-example',name:'My missing scene',state:{controls:{'example-level':.25,enabled:true,style:'blue'}},automation:{'example-level':{base:.25,points:[{id:crypto.randomUUID(),time:1,value:.75}]}}};
  const saved=await store.save(project.id,{...project,plugins:[missing]});
  assert.deepEqual((await store.load(project.id)).plugins,[missing]);
  assert.deepEqual(saved.cuts,project.cuts);
});
