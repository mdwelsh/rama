import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm,symlink,link} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {DesignerWorkspace,scanPlugins} from '../src/server/designer/workspace.js';
import {DesignerService} from '../src/server/designer/service.js';
import {designerConfig,type DesignerRunner} from '../src/server/designer/runner.js';
import {validatePlugins} from '../src/server/designer/validation.js';
import {registerDesigner} from '../src/server/designer/routes.js';
import {createApi} from '../src/server/api.js';
import {ProjectStore} from '../src/server/projects.js';

async function fixture(t:{after(callback:()=>Promise<void>):void}){
  const root=await mkdtemp(path.join(os.tmpdir(),'rama-designer-test-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const plugins=path.join(root,'src/plugins');await mkdir(plugins,{recursive:true});
  await writeFile(path.join(root,'tsconfig.json'),JSON.stringify({compilerOptions:{target:'ES2022',module:'ESNext',moduleResolution:'Bundler',strict:true,skipLibCheck:true},include:['src']}));
  await writeFile(path.join(plugins,'types.ts'),'export interface ScenePlugin {id:string}\n');
  await writeFile(path.join(plugins,'one.plugin.ts'),"export default {id:'one'};\n");
  return {root,plugins};
}
async function finished(service:DesignerService){
  for(let i=0;i<100;i++){const state=await service.snapshot();if(!state.busy)return state;await new Promise(resolve=>setTimeout(resolve,5));}
  throw new Error('Designer did not finish');
}
test('Designer stages changes, validates immutable review tokens, publishes only plugins and regenerates discovery',async t=>{
  const {root,plugins}=await fixture(t),workspace=await DesignerWorkspace.create(plugins);t.after(()=>workspace.close());
  await writeFile(path.join(workspace.directory,'one.plugin.ts'),"export default {id:'changed'};\n");
  await writeFile(path.join(workspace.directory,'two.plugin.ts'),"export default {id:'two'};\n");
  const review=await workspace.review();assert.equal(review.changes.length,2);
  assert.match(await readFile(path.join(plugins,'one.plugin.ts'),'utf8'),/one/);
  await writeFile(path.join(workspace.directory,'notes.txt'),'later edit');
  await assert.rejects(workspace.apply(review.changeToken),/since review/);
  const current=await workspace.review();assert.equal(await workspace.apply(current.changeToken),3);
  assert.match(await readFile(path.join(plugins,'installed.ts'),'utf8'),/two.plugin.js/);
  assert.equal((await workspace.changes()).length,0);
  assert.equal(await readFile(path.join(root,'tsconfig.json'),'utf8').then(x=>JSON.parse(x).include[0]),'src');
  await rm(path.join(workspace.directory,'one.plugin.ts'));
  assert.equal(await workspace.apply((await workspace.review()).changeToken),1);
  assert.doesNotMatch(await readFile(path.join(plugins,'installed.ts'),'utf8'),/one.plugin/);
});
test('Designer refuses to overwrite external edits and rejects linked files or control directories',async t=>{
  const {plugins,root}=await fixture(t),workspace=await DesignerWorkspace.create(plugins);t.after(()=>workspace.close());
  await writeFile(path.join(plugins,'one.plugin.ts'),'external change');
  await assert.rejects(workspace.apply((await workspace.review()).changeToken),/outside Designer/);
  const external=path.join(root,'secret');await writeFile(external,'secret');
  const target=path.join(workspace.directory,'linked');await symlink(external,target);
  await assert.rejects(workspace.review(),/Symlinks/);await rm(target);
  await link(external,target);await assert.rejects(workspace.review(),/Hard-linked/);await rm(target);
  await mkdir(path.join(workspace.directory,'.codex'));
  await assert.rejects(workspace.review(),/configuration/);
});
test('Apply validates the staged TypeScript without executing it or altering live source',async t=>{
  const {plugins}=await fixture(t),workspace=await DesignerWorkspace.create(plugins);t.after(()=>workspace.close());
  await validatePlugins(plugins,await scanPlugins(workspace.directory));
  await writeFile(path.join(workspace.directory,'two.plugin.ts'),"export default {id:42};\n");
  await assert.rejects(workspace.apply((await workspace.review()).changeToken,files=>validatePlugins(plugins,files)),/TypeScript validation failed/);
  await assert.rejects(readFile(path.join(plugins,'two.plugin.ts')),/ENOENT/);
  assert.equal((await workspace.changes()).length,1);
  await writeFile(path.join(workspace.directory,'two.plugin.ts'),"import './missing.js'; export default {id:'two'};\n");
  // A missing imported symbol is diagnosed under the app's normal compiler settings.
  await writeFile(path.join(workspace.directory,'two.plugin.ts'),"import {missing} from './missing.js'; export default {id:missing};\n");
  await assert.rejects(validatePlugins(plugins,await scanPlugins(workspace.directory)),/Cannot find module/);
});
test('Designer profile has only minimal runtime reads, one plugin write path, no network or inherited agent environment',()=>{
  const config=designerConfig('/tmp/rama.plugins/staged');
  assert.equal(config.config.approval_policy,'never');assert.equal(config.config.permissions['rama-designer'].network.enabled,false);
  assert.deepEqual(config.config.shell_environment_policy,{inherit:'none',set:{PATH:'/usr/bin:/bin',LANG:'en_US.UTF-8'}});
  assert.equal(config.configOverrides[0],'permissions.rama-designer.filesystem={":minimal"="read","/tmp/rama.plugins/staged"="write"}');
  assert.equal(config.configOverrides[1],'mcp_servers={}');
  assert.ok(Object.values(config.config.features).every(value=>value===false));
});
test('Designer routes guard mutations, stream one continuing chat, retain edits on Stop and apply validated changes',async t=>{
  const {plugins,root}=await fixture(t);let runs=0,created=0,closed=0;
  const service=new DesignerService({pluginsDirectory:plugins,development:true,availability:async()=>'',runnerFactory:async directory=>{
    created++;
    const runner:DesignerRunner={async *run(prompt,signal){
      runs++;await writeFile(path.join(directory,'one.plugin.ts'),`export default {id:${JSON.stringify(prompt)}};\n`);
      yield {type:'item.completed',item:{id:'answer',type:'agent_message',text:'Updated the plugin.'}};
      if(prompt==='wait')await new Promise<void>(resolve=>signal.addEventListener('abort',()=>resolve(),{once:true}));
    },async close(){closed++;}};return runner;
  }});
  const app=createApi(new ProjectStore(path.join(root,'projects')));registerDesigner(app,service);t.after(()=>app.close());
  const headers={host:'localhost','x-rama-client':'1'};
  const post=(url:string,payload:object)=>app.inject({method:'POST',url,headers,payload});
  assert.equal((await app.inject({method:'POST',url:'/api/designer/messages',headers:{host:'localhost'},payload:{message:'x'}})).statusCode,403);
  assert.equal((await app.inject({method:'POST',url:'/api/designer/messages',headers:{...headers,origin:'https://evil.example'},payload:{message:'x'}})).statusCode,403);
  assert.equal((await post('/api/designer/messages',{message:''})).statusCode,400);
  assert.equal(created,0);
  assert.equal((await post('/api/designer/messages',{message:'new'})).statusCode,202);
  let state=await finished(service);assert.equal(state.messages.length,2);assert.equal(state.changes.length,1);
  assert.match(await readFile(path.join(plugins,'one.plugin.ts'),'utf8'),/one/);
  assert.equal((await post('/api/designer/apply',{changeToken:state.changeToken})).statusCode,200);
  assert.match(await readFile(path.join(plugins,'one.plugin.ts'),'utf8'),/new/);
  assert.equal((await post('/api/designer/messages',{message:'wait'})).statusCode,202);
  assert.equal((await post('/api/designer/messages',{message:'overlap'})).statusCode,409);
  assert.equal((await post('/api/designer/reset',{})).statusCode,409);
  // Wait until the fake turn is listening for cancellation.
  while(runs<2)await new Promise(resolve=>setTimeout(resolve,5));
  await new Promise(resolve=>setTimeout(resolve,10));
  assert.equal((await post('/api/designer/stop',{})).statusCode,200);
  state=await finished(service);assert.match(state.status,/Stopped/);assert.equal(state.changes.length,1);assert.equal(created,1);
  assert.equal((await post('/api/designer/reset',{})).statusCode,200);assert.equal(closed,1);
  assert.equal((await service.snapshot()).messages.length,0);
});
test('Designer reports setup/isolation failures without running a turn or modifying plugins',async t=>{
  const {plugins}=await fixture(t);let runs=0;
  const service=new DesignerService({pluginsDirectory:plugins,development:true,availability:async()=>'Install SDK',runnerFactory:async()=>{runs++;throw new Error('Sandbox unavailable. No session started.');}});t.after(()=>service.close());
  assert.equal((await service.snapshot()).available,false);
  service.send('make a plugin');const state=await finished(service);
  assert.match(state.error,/Sandbox unavailable/);assert.equal(state.changes.length,0);assert.equal(runs,1);
  assert.match(await readFile(path.join(plugins,'one.plugin.ts'),'utf8'),/one/);
});
