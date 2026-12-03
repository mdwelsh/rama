import type {ApplicationState} from './application-state';
import type {BrowserCommand} from '../shared/application-tools';

export function connectDesignerBrowser(application:ApplicationState,onConnection:(id:string|null)=>void){
  let stopped=false,stream:EventSource|undefined,retry:ReturnType<typeof setTimeout>|undefined,sequence=Promise.resolve();
  const controllers=new Set<AbortController>();
  const cancelled=new Set<string>();
  async function post(url:string,body:unknown){
    const controller=new AbortController();controllers.add(controller);
    try{
      const response=await fetch(url,{method:'POST',headers:{'X-Rama-Client':'1','Content-Type':'application/json'},body:JSON.stringify(body),signal:controller.signal});
      if(!response.ok)throw new Error('Designer browser connection failed.');
      return response.status===204?undefined:await response.json();
    }finally{controllers.delete(controller);}
  }
  async function start(){
    try{
      const {browserId}=await post('/api/designer/browser',{});if(stopped)return;
      const source=stream=new EventSource(`/api/designer/browser/${browserId}/events`);
      source.addEventListener('ready',()=>{if(!stopped)onConnection(browserId);});
      source.addEventListener('cancel',event=>{
        try{const {id}=JSON.parse((event as MessageEvent).data);cancelled.add(id);if(cancelled.size>256)cancelled.delete(cancelled.values().next().value!);}catch{/* Ignore malformed cancellation. */}
      });
      source.addEventListener('command',event=>{
        sequence=sequence.then(async()=>{
          if(stopped||stream!==source||source.readyState!==EventSource.OPEN)return;
          const command=JSON.parse((event as MessageEvent).data) as BrowserCommand;
          let result:{value?:unknown;error?:string};
          try{
            if(cancelled.delete(command.id)||Date.now()>command.expiresAt)throw new Error('Application command expired or was cancelled; query state again.');
            result={value:await application.execute(command.request)};
          }catch(error){result={error:(error instanceof Error?error.message:String(error)).slice(0,4000)};}
          cancelled.delete(command.id);
          await post(`/api/designer/browser/${browserId}/results`,{id:command.id,...result});
        }).catch(()=>{/* The broker times out/disconnects; never replay a mutation. */});
      });
      source.onerror=()=>{source.close();if(stream===source&&!stopped){onConnection(null);retry=setTimeout(()=>{void start();},2000);}};
    }catch{if(!stopped){onConnection(null);retry=setTimeout(()=>{void start();},2000);}}
  }
  void start();
  return ()=>{stopped=true;stream?.close();clearTimeout(retry);for(const controller of controllers)controller.abort();onConnection(null);};
}
