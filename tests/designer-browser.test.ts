import {test} from 'node:test';
import assert from 'node:assert/strict';
import {connectDesignerBrowser} from '../src/client/designer-browser';
import type {ApplicationState} from '../src/client/application-state';

test('browser channel executes fresh commands once, replies with results/errors and ignores expired/disconnected commands',async t=>{
  const originalFetch=globalThis.fetch,originalSource=globalThis.EventSource;
  const sources:Source[]=[],results:{id:string;value?:unknown;error?:string}[]=[],connections:(string|null)[]=[];
  let executions=0;
  class Source {
    static OPEN=1;
    readyState=1;onerror:(()=>void)|null=null;
    listeners=new Map<string,(event:{data:string})=>void>();
    constructor(readonly url:string){sources.push(this);}
    addEventListener(name:string,listener:(event:{data:string})=>void){this.listeners.set(name,listener);}
    close(){this.readyState=2;}
    emit(name:string,value:unknown={}){this.listeners.get(name)?.({data:JSON.stringify(value)});}
  }
  globalThis.EventSource=Source as unknown as typeof EventSource;
  globalThis.fetch=(async(url,options)=>{
    if(url==='/api/designer/browser')return new Response(JSON.stringify({browserId:'tab'}),{headers:{'Content-Type':'application/json'}});
    assert.equal(url,'/api/designer/browser/tab/results');
    assert.equal((options!.headers as Record<string,string>)['X-Rama-Client'],'1');
    results.push(JSON.parse(String(options!.body)));return new Response(null,{status:204});
  }) as typeof fetch;
  const application={async execute(){executions++;return {revision:'live'};}} as unknown as ApplicationState;
  const cleanup=connectDesignerBrowser(application,id=>connections.push(id));
  t.after(()=>{cleanup();globalThis.fetch=originalFetch;globalThis.EventSource=originalSource;});
  const settle=()=>new Promise(resolve=>setTimeout(resolve,0));await settle();
  assert.equal(sources.length,1);sources[0].emit('ready');assert.deepEqual(connections,['tab']);
  const command={id:'first',expiresAt:Date.now()+10000,request:{name:'get_application_state',arguments:{}}};
  sources[0].emit('command',command);await settle();assert.equal(executions,1);assert.deepEqual(results[0],{id:'first',value:{revision:'live'}});
  sources[0].emit('command',{...command,id:'expired',expiresAt:Date.now()-1});await settle();
  assert.equal(executions,1);assert.match(results[1].error!,/expired/);
  sources[0].emit('command',{...command,id:'cancelled'});sources[0].emit('cancel',{id:'cancelled'});await settle();
  assert.equal(executions,1);assert.match(results[2].error!,/cancelled/);
  sources[0].onerror?.();sources[0].emit('command',{...command,id:'late'});await settle();assert.equal(executions,1);
  assert.deepEqual(connections,['tab',null]);
});
