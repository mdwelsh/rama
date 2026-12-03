import {randomUUID} from 'node:crypto';
import type {ApplicationRequest,BrowserCommand} from '../../shared/application-tools.js';

type Pending={browserId:string;resolve(value:unknown):void;reject(error:Error):void;timer:ReturnType<typeof setTimeout>};
type Browser={send?:(command:BrowserCommand)=>void;cancel?:(id:string)=>void;close?:()=>void;expires:ReturnType<typeof setTimeout>};
export class BrowserBroker {
  private browsers=new Map<string,Browser>();
  private pending=new Map<string,Pending>();
  private target:string|null=null;
  private epoch:string|null=null;
  get turnId(){return this.epoch;}
  constructor(private timeout=10000){}
  register(){
    if(this.browsers.size>=32)throw Object.assign(new Error('Too many Designer browser connections.'),{statusCode:429});
    const id=randomUUID(),expires=setTimeout(()=>this.disconnect(id),15000);expires.unref();
    this.browsers.set(id,{expires});return id;
  }
  connect(id:string,send:(command:BrowserCommand)=>void,close:()=>void,cancel?:(id:string)=>void){
    const browser=this.browsers.get(id);
    if(!browser||browser.send)throw Object.assign(new Error('Browser connection expired or already connected.'),{statusCode:409});
    clearTimeout(browser.expires);Object.assign(browser,{send,close,cancel});
  }
  beginTurn(id:string){
    if(!this.browsers.get(id)?.send)throw Object.assign(new Error('Designer browser is disconnected. Reload the page and try again.'),{statusCode:409});
    if(this.target)throw Object.assign(new Error('Another Designer turn is active.'),{statusCode:409});
    this.target=id;this.epoch=randomUUID();
  }
  endTurn(){this.target=null;this.epoch=null;for(const id of [...this.pending.keys()])this.fail(id,new Error('Designer turn ended or was stopped.'));}
  request(request:ApplicationRequest):Promise<unknown>{
    const browserId=this.target,browser=browserId?this.browsers.get(browserId):undefined;
    if(!browserId||!browser?.send)return Promise.reject(new Error('No connected browser for this Designer turn.'));
    if(this.pending.size>=8)return Promise.reject(new Error('Too many pending Rama tool calls.'));
    return new Promise((resolve,reject)=>{
      const id=randomUUID(),timer=setTimeout(()=>this.fail(id,new Error('Browser did not respond. Refresh app state before retrying; a mutation may already have run.')),this.timeout);
      this.pending.set(id,{browserId,resolve,reject,timer});
      try{browser.send!({id,expiresAt:Date.now()+this.timeout,request});}catch{this.fail(id,new Error('Browser disconnected.'));}
    });
  }
  respond(browserId:string,id:string,result:{value?:unknown;error?:string}){
    const pending=this.pending.get(id);
    if(!pending||pending.browserId!==browserId)return false;
    clearTimeout(pending.timer);this.pending.delete(id);
    if(result.error)pending.reject(new Error(result.error));else pending.resolve(result.value);
    return true;
  }
  private fail(id:string,error:Error){
    const pending=this.pending.get(id);if(!pending)return;
    clearTimeout(pending.timer);this.pending.delete(id);
    try{this.browsers.get(pending.browserId)?.cancel?.(id);}catch{/* Connection may already be closed. */}
    pending.reject(error);
  }
  disconnect(id:string){
    const browser=this.browsers.get(id);if(!browser)return;
    clearTimeout(browser.expires);this.browsers.delete(id);browser.close?.();
    for(const [key,pending] of this.pending)if(pending.browserId===id)this.fail(key,new Error('Designer browser disconnected.'));
  }
  close(){this.endTurn();for(const id of [...this.browsers.keys()])this.disconnect(id);}
}
