'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {mkdtemp,cp,symlink,rm,writeFile,readFile,readdir}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {buildSync}=require('esbuild');
const root=path.resolve(__dirname,'..');
test('each scene entry can be removed independently; no plugins and a new plugin also build',async t=>{
  const directory=await mkdtemp(path.join(tmpdir(),'rama-plugin-build-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  for(const file of ['src','scripts','package.json','tsconfig.json','tsconfig.server.json','vite.config.ts','index.html','visualizer.js','video-muxer.js','exports.js'])await cp(path.join(root,file),path.join(directory,file),{recursive:true});
  await symlink(path.join(root,'node_modules'),path.join(directory,'node_modules'),'dir');
  const entries=(await readdir(path.join(root,'src/plugins'))).filter(file=>file.endsWith('.plugin.ts')).map(file=>file.slice(0,-10));
  const source=new Map(await Promise.all(entries.map(async name=>[name,await readFile(path.join(directory,`src/plugins/${name}.plugin.ts`),'utf8')])));
  const run=(script,args=[])=>execFileSync(process.execPath,[script,...args],{cwd:directory,stdio:'pipe'});
  for(const removed of entries){
    for(const name of entries)await writeFile(path.join(directory,`src/plugins/${name}.plugin.ts`),source.get(name));
    await rm(path.join(directory,`src/plugins/${removed}.plugin.ts`));
    if(removed==='spectrum')await rm(path.join(directory,'src/plugins/spectrum'),{recursive:true});
    run('scripts/discover-plugins.mjs');
    run(path.join(root,'node_modules/vite/bin/vite.js'),['build']);
    run(path.join(root,'node_modules/typescript/bin/tsc'),['-p','tsconfig.server.json']);
    if(removed==='spectrum')await cp(path.join(root,'src/plugins/spectrum'),path.join(directory,'src/plugins/spectrum'),{recursive:true});
  }
  for(const name of entries)await rm(path.join(directory,`src/plugins/${name}.plugin.ts`),{force:true});
  run('scripts/discover-plugins.mjs');
  run(path.join(root,'node_modules/vite/bin/vite.js'),['build']);
  await writeFile(path.join(directory,'src/plugins/example.plugin.ts'),`import type {ScenePlugin} from './types.js';import {sceneFrame} from './types.js';export default {id:'example',name:'Example',description:'Independent example',needsAudioAnalysis:false,settingsVersion:1,family:'example',panelId:'example-controls',order:0,parameters:[{id:'example-level',name:'Level',pluginId:'example',min:0,max:1,step:.01}],numericDefaults:{'example-level':.5},controlsHtml:'<label>Level<input id="example-level" type="range" min="0" max="1" step=".01" value=".5"><output for="example-level"></output></label>',createRenderer:()=>({frame:()=>sceneFrame(),draw(){},dispose(){}})} satisfies ScenePlugin;`);
  run('scripts/discover-plugins.mjs');
  run(path.join(root,'node_modules/vite/bin/vite.js'),['build']);
  run(path.join(root,'node_modules/typescript/bin/tsc'),['-p','tsconfig.server.json']);
  const bundled=path.join(directory,'registry.cjs');
  buildSync({entryPoints:[path.join(directory,'src/shared/project.ts')],bundle:true,platform:'node',format:'cjs',outfile:bundled});
  const {createProject}=require(bundled);
  assert.equal(createProject('Example').plugins[0].pluginId,'example');
});
