import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {BrowserBroker} from '../src/server/designer/browser-broker';
import {registerApplicationTools} from '../src/server/designer/application-routes';
import {createApi} from '../src/server/api';
import {ProjectStore} from '../src/server/projects';
import {applicationToolNames,parseApplicationRequest,type BrowserCommand} from '../src/shared/application-tools';
import {designerConfig} from '../src/server/designer/runner';

test('application broker targets the originating tab, correlates replies and rejects wrong-tab replies',async()=>{
  const broker=new BrowserBroker(),first=broker.register(),second=broker.register();
  try{
    const sent:BrowserCommand[]=[],other:BrowserCommand[]=[];
    broker.connect(first,command=>sent.push(command),()=>{});broker.connect(second,command=>other.push(command),()=>{});
    broker.beginTurn(first);
    const result=broker.request(parseApplicationRequest('get_application_state',{}));
    assert.equal(sent.length,1);assert.equal(other.length,0);
    assert.equal(broker.respond(second,sent[0].id,{value:'wrong tab'}),false);
    assert.equal(broker.respond(first,sent[0].id,{value:{selectedSceneId:'correct'}}),true);
    assert.deepEqual(await result,{selectedSceneId:'correct'});
    broker.endTurn();await assert.rejects(broker.request(parseApplicationRequest('get_application_state',{})),/No connected browser/);
  }finally{broker.close();}
});
test('disconnect, timeout and Stop fail pending calls without replaying mutations',async()=>{
  const broker=new BrowserBroker(15),id=broker.register();let sent=0;
  try{
    broker.connect(id,()=>sent++,()=>{});broker.beginTurn(id);
    await assert.rejects(broker.request(parseApplicationRequest('get_application_state',{})),/may already have run/);
    const stopping=broker.request(parseApplicationRequest('get_application_state',{}));broker.endTurn();await assert.rejects(stopping,/stopped/);
    broker.beginTurn(id);const disconnecting=broker.request(parseApplicationRequest('get_application_state',{}));broker.disconnect(id);
    await assert.rejects(disconnecting,/disconnected/);assert.equal(sent,3);
    assert.throws(()=>broker.beginTurn(id),/disconnected/);
  }finally{broker.close();}
});
test('Rama MCP profile enables only the private tool server and does not expand filesystem or shell network access',()=>{
  const disabled=designerConfig('/tmp/plugins'),enabled=designerConfig('/tmp/plugins',{url:'http://127.0.0.1:1234/api/designer/mcp',token:'secret'});
  assert.equal(enabled.configOverrides[0],disabled.configOverrides[0]);
  assert.equal(enabled.config.permissions['rama-designer'].network.enabled,false);
  assert.equal(enabled.config.shell_environment_policy.inherit,'none');
  assert.match(enabled.configOverrides[1],/bearer_token_env_var="RAMA_MCP_TOKEN"/);
  assert.doesNotMatch(enabled.configOverrides[1],/secret/);
  assert.match(enabled.configOverrides[1],/default_tools_approval_mode="auto"/);
  for(const name of applicationToolNames)assert.ok(enabled.configOverrides[1].includes(name));
});
test('tools reject arbitrary commands, paths, unknown fields, nonfinite values and unbounded batches',()=>{
  assert.throws(()=>parseApplicationRequest('exec',{command:'rm -rf /'}),/Unknown/);
  assert.throws(()=>parseApplicationRequest('get_application_state',{path:'/etc/passwd'}));
  assert.throws(()=>parseApplicationRequest('seek',{projectId:crypto.randomUUID(),expectedRevision:'v',time:Infinity}));
  assert.throws(()=>parseApplicationRequest('set_scene_parameters',{projectId:crypto.randomUUID(),sceneId:crypto.randomUUID(),expectedRevision:'v',values:{}}));
});
test('MCP protocol authenticates requests and sends validated tool calls to the browser',async t=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'rama-mcp-test-')),app=createApi(new ProjectStore(root)),broker=new BrowserBroker();
  registerApplicationTools(app,broker,'private-test-token');
  t.after(async()=>{await app.close();await rm(root,{recursive:true,force:true});});
  const headers={host:'localhost','x-rama-client':'1',authorization:'Bearer private-test-token',accept:'application/json, text/event-stream','mcp-session-id':''};
  const rpc=(method:string,params?:unknown)=>app.inject({method:'POST',url:'/api/designer/mcp',headers,payload:{jsonrpc:'2.0',id:1,method,params}});
  assert.equal((await app.inject({method:'POST',url:'/api/designer/mcp',headers:{host:'localhost','x-rama-client':'1'},payload:{}})).statusCode,401);
  assert.equal((await app.inject({method:'POST',url:'/api/designer/mcp',headers:{...headers,origin:'http://evil.example'},payload:{}})).statusCode,403);
  assert.equal((await app.inject({method:'GET',url:'/api/designer/mcp',headers})).statusCode,405);
  const initialized=await rpc('initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'test',version:'1'}});
  headers['mcp-session-id']=String(initialized.headers['mcp-session-id']);
  const initialize=initialized.json();
  assert.equal(initialize.result.protocolVersion,'2025-11-25');assert.equal(initialize.result.serverInfo.name,'rama');
  assert.equal((await app.inject({method:'POST',url:'/api/designer/mcp',headers,payload:{jsonrpc:'2.0',method:'notifications/initialized'}})).statusCode,202);
  assert.deepEqual((await rpc('tools/list')).json().result.tools.map((tool:{name:string})=>tool.name),applicationToolNames);
  assert.equal((await rpc('tools/call',{name:'get_application_state',arguments:{}})).json().result.isError,true);
  const browserId=broker.register();let command:BrowserCommand|undefined;
  broker.connect(browserId,value=>{command=value;broker.respond(browserId,value.id,{value:{revision:'live',selectedSceneId:'scene'}});},()=>{});
  broker.beginTurn(browserId);
  assert.equal((await rpc('tools/list')).statusCode,404,'MCP sessions are bound to a single turn');
  headers['mcp-session-id']=String((await rpc('initialize',{protocolVersion:'2025-11-25'})).headers['mcp-session-id']);
  const call=(await rpc('tools/call',{name:'get_application_state',arguments:{}})).json().result;
  assert.equal(call.isError,false);assert.equal(JSON.parse(call.content[0].text).revision,'live');
  assert.equal(command?.request.name,'get_application_state');
  assert.equal((await rpc('tools/call',{name:'shell',arguments:{}})).json().result.isError,true);
  assert.equal((await rpc('unknown')).json().error.code,-32601);
  broker.endTurn();assert.equal((await rpc('tools/list')).statusCode,404);
});

test('Designer requires a live originating browser and reuses its runner while binding each turn independently',async t=>{
  const {DesignerService}=await import('../src/server/designer/service');
  const {mkdir,writeFile}=await import('node:fs/promises');
  const root=await mkdtemp(path.join(os.tmpdir(),'rama-designer-bound-')),plugins=path.join(root,'plugins');
  await mkdir(plugins);await writeFile(path.join(plugins,'README.md'),'Plugin instructions');
  const broker=new BrowserBroker(),first=broker.register(),second=broker.register();let firstCalls=0,secondCalls=0,created=0;
  broker.connect(first,command=>{firstCalls++;broker.respond(first,command.id,{value:{tab:'first'}});},()=>{});
  broker.connect(second,command=>{secondCalls++;broker.respond(second,command.id,{value:{tab:'second'}});},()=>{});
  const service=new DesignerService({pluginsDirectory:plugins,development:true,browsers:broker,mcp:()=>({url:'http://127.0.0.1:3000/api/designer/mcp',token:'private'}),availability:async()=>'',runnerFactory:async(_dir,_signal,mcp)=>{
    assert.equal(mcp?.token,'private');created++;
    return {async *run(){
      const value=await broker.request(parseApplicationRequest('get_application_state',{}));
      yield {type:'item.completed',item:{id:'tool',type:'mcp_tool_call',server:'rama',tool:'get_application_state'}};
      yield {type:'item.completed',item:{id:'answer',type:'agent_message',text:JSON.stringify(value)}};
    },async close(){}};
  }});
  t.after(async()=>{await service.close();broker.close();await rm(root,{recursive:true,force:true});});
  assert.throws(()=>service.send('inspect'),/connected Designer browser/);
  const wait=async()=>{for(let i=0;i<100;i++){if(!(await service.snapshot()).busy)return;await new Promise(resolve=>setTimeout(resolve,5));}throw new Error('Turn did not finish');};
  service.send('inspect',first);await wait();service.send('inspect',second);await wait();
  assert.equal(created,1);assert.equal(firstCalls,1);assert.equal(secondCalls,1);
  assert.ok((await service.snapshot()).activity.includes('Rama · get_application_state'));
  await assert.rejects(broker.request(parseApplicationRequest('get_application_state',{})),/No connected browser/);
});
