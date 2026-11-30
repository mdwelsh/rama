import {randomUUID} from 'node:crypto';
import type {DesignerSnapshot} from '../../shared/designer.js';
import {DesignerWorkspace} from './workspace.js';
import {createDesignerRunner,designerAvailable,type DesignerRunner} from './runner.js';
import {validatePlugins} from './validation.js';

export class DesignerService {
  private state:DesignerSnapshot={messages:[],activity:[],changes:[],busy:false,error:'',setup:'',changeToken:'',status:'Ready',available:false,development:false};
  private workspace:DesignerWorkspace|undefined;
  private runner:DesignerRunner|undefined;
  private abort:AbortController|undefined;
  private task:Promise<void>|undefined;
  constructor(private options:{pluginsDirectory:string;development:boolean;runnerFactory?:typeof createDesignerRunner;availability?:()=>Promise<string>}){this.state.development=options.development;}
  async snapshot(){
    this.state.setup=await (this.options.availability??designerAvailable)();this.state.available=!this.state.setup;
    return structuredClone(this.state);
  }
  private requireIdle(){if(this.state.busy)throw Object.assign(new Error('Designer is busy. Stop the current turn first.'),{statusCode:409});}
  send(message:string){
    this.requireIdle();
    this.state.busy=true;this.state.error='';this.state.activity=[];this.state.status='Checking plugin sandbox…';
    this.state.messages.push({id:randomUUID(),role:'user',text:message});
    this.abort=new AbortController();
    this.task=this.turn(message,this.abort.signal);
  }
  private async turn(message:string,signal:AbortSignal){
    const turn=randomUUID();
    try{
      this.workspace??=await DesignerWorkspace.create(this.options.pluginsDirectory);
      await this.workspace.review(); // Reject configuration/symlink additions before another CLI invocation.
      if(signal.aborted)return;
      this.runner??=await (this.options.runnerFactory??createDesignerRunner)(this.workspace.directory,signal);
      this.state.status='Codex is working…';
      for await(const event of this.runner.run(message,signal)){
        if(signal.aborted)break;
        if(event.type==='turn.failed'||event.type==='error')throw new Error(event.error?.message??event.message??'Codex could not finish this turn.');
        const item=event.item;if(!item)continue;
        if(item.type==='agent_message'&&typeof item.text==='string'){
          const id=`${turn}:${item.id}`,existing=this.state.messages.find(message=>message.id===id);
          if(existing)existing.text=item.text.slice(0,64000);else this.state.messages.push({id,role:'assistant',text:item.text.slice(0,64000)});
        }else if(event.type==='item.completed'&&item.type==='command_execution'&&item.command){
          this.state.activity.push(item.command.slice(0,500));this.state.activity=this.state.activity.slice(-20);
        }else if(event.type==='item.completed'&&item.type==='file_change'){
          this.state.activity.push('Updated plugin files');this.state.activity=this.state.activity.slice(-20);
        }
      }
      this.state.status=signal.aborted?'Stopped · staged edits retained':'Ready to review';
    }catch(error){
      if(signal.aborted)this.state.status='Stopped · staged edits retained';
      else{this.state.error=error instanceof Error?error.message:String(error);this.state.status='Designer could not finish';}
    }finally{
      try{if(this.workspace)Object.assign(this.state,await this.workspace.review());}
      catch(error){this.state.error=error instanceof Error?error.message:String(error);this.state.changes=[];this.state.changeToken='';}
      this.state.busy=false;this.abort=undefined;
    }
  }
  stop(){this.abort?.abort();if(this.state.busy)this.state.status='Stopping Codex…';}
  async reset(){
    this.requireIdle();await this.runner?.close();await this.workspace?.close();this.runner=undefined;this.workspace=undefined;
    this.state={...this.state,messages:[],activity:[],changes:[],changeToken:'',error:'',status:'Ready'};
  }
  async apply(token:string){
    this.requireIdle();if(!this.workspace)throw new Error('There are no staged plugin changes.');
    this.state.busy=true;
    try{
      const count=await this.workspace.apply(token,files=>validatePlugins(this.options.pluginsDirectory,files));Object.assign(this.state,await this.workspace.review());
      this.state.status=this.options.development?'Plugin changes applied':'Plugin changes applied · rebuild and restart Rama to load them';
      this.state.error='';return {count,reload:this.options.development};
    }catch(error){this.state.error=error instanceof Error?error.message:String(error);throw Object.assign(new Error(this.state.error),{statusCode:409});}
    finally{this.state.busy=false;}
  }
  async close(){this.stop();await this.task;await this.runner?.close();await this.workspace?.close();}
}
