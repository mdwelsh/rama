import {randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import type {FastifyInstance} from 'fastify';
import {z} from 'zod';
import {applicationTools,parseApplicationRequest} from '../../shared/application-tools.js';
import {BrowserBroker} from './browser-broker.js';

export function registerApplicationTools(app:FastifyInstance,broker:BrowserBroker,token=randomBytes(32).toString('hex')){
  const sessions=new Map<string,string|null>();
  app.post('/api/designer/browser',()=>({browserId:broker.register()}));
  app.get<{Params:{id:string}}>('/api/designer/browser/:id/events',async(request,reply)=>{
    const id=z.string().uuid().parse(request.params.id);
    broker.connect(id,command=>{reply.raw.write(`event: command\ndata: ${JSON.stringify(command)}\n\n`);},()=>reply.raw.end(),id=>{reply.raw.write(`event: cancel\ndata: ${JSON.stringify({id})}\n\n`);});
    reply.hijack();reply.raw.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store','Connection':'keep-alive','X-Accel-Buffering':'no'});
    reply.raw.write('event: ready\ndata: {}\n\n');
    const heartbeat=setInterval(()=>{reply.raw.write(': heartbeat\n\n');},15000);heartbeat.unref();
    reply.raw.on('close',()=>{clearInterval(heartbeat);broker.disconnect(id);});
  });
  app.post<{Params:{id:string}}>('/api/designer/browser/:id/results',{bodyLimit:2*1024*1024},async(request,reply)=>{
    const browserId=z.string().uuid().parse(request.params.id);
    const result=z.object({id:z.string().uuid(),value:z.unknown().optional(),error:z.string().min(1).max(4000).optional()}).strict().parse(request.body);
    return reply.code(broker.respond(browserId,result.id,result)?204:409).send();
  });
  const authorized=(header:string|undefined)=>{
    const expected=Buffer.from('Bearer '+token),actual=Buffer.from(header??'');
    return actual.length===expected.length&&timingSafeEqual(actual,expected);
  };
  app.route({method:['GET','POST','DELETE'],url:'/api/designer/mcp',bodyLimit:64000,async handler(request,reply){
    if(!authorized(request.headers.authorization))return reply.code(401).send({error:'Private Rama MCP credentials required.'});
    const sessionId=String(request.headers['mcp-session-id']??'');
    if(request.method==='DELETE'){sessions.delete(sessionId);return reply.code(204).send();}
    if(request.method!=='POST')return reply.code(405).header('Allow','POST, DELETE').send();
    const parsed=z.object({jsonrpc:z.literal('2.0'),id:z.union([z.string(),z.number()]).optional(),method:z.string(),params:z.unknown().optional()}).strict().safeParse(request.body);
    if(!parsed.success)return reply.code(400).send({jsonrpc:'2.0',id:null,error:{code:-32600,message:'Invalid JSON-RPC request'}});
    const {id,method,params}=parsed.data;
    const result=(value:unknown)=>({jsonrpc:'2.0',id,result:value});
    if(method==='initialize'){
      if(id===undefined)return reply.code(400).send();
      for(const [key,epoch] of sessions)if(epoch!==broker.turnId)sessions.delete(key);
      if(sessions.size>=32)sessions.delete(sessions.keys().next().value!);
      const session=randomUUID();sessions.set(session,broker.turnId);reply.header('Mcp-Session-Id',session);
      const requested=(params as {protocolVersion?:string}|undefined)?.protocolVersion;
      const versions=['2025-11-25','2025-06-18'];
      return result({protocolVersion:versions.includes(requested??'')?requested:'2025-06-18',capabilities:{tools:{listChanged:false}},serverInfo:{name:'rama',version:'0.1.0'},instructions:'Use Rama tools to query the originating browser tab. Read state before mutations and use its latest revision. Source edits still require Apply; application actions update immediately.'});
    }
    if(!sessions.has(sessionId)||sessions.get(sessionId)!==broker.turnId)return reply.code(404).send({error:'MCP session expired. Initialize for the current Designer turn.'});
    if(id===undefined){return reply.code(202).send();}
    if(method==='ping')return result({});
    if(method==='tools/list')return result({tools:applicationTools});
    if(method==='tools/call'){
      try{
        const input=z.object({name:z.string(),arguments:z.unknown().optional(),_meta:z.unknown().optional()}).strict().parse(params);
        const value=await broker.request(parseApplicationRequest(input.name,input.arguments??{}));
        return result({content:[{type:'text',text:JSON.stringify(value??null)}],isError:false});
      }catch(error){return result({content:[{type:'text',text:error instanceof Error?error.message:String(error)}],isError:true});}
    }
    return {jsonrpc:'2.0',id,error:{code:-32601,message:'Method not found'}};
  }});
  app.addHook('preClose',async()=>broker.close());
  return ()=>{
    const address=app.server.address();
    if(!address||typeof address==='string')throw new Error('Rama MCP is not listening.');
    return {url:`http://127.0.0.1:${address.port}/api/designer/mcp`,token};
  };
}
