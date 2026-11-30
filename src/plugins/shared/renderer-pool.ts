import type {RenderServices} from '../types.js';

// Related entries share expensive programs/caches, but release all owned GPU
// resources when their last renderer is disposed. The original context is the key.
export function rendererPool<T>(create:(services:RenderServices)=>T) {
  const entries=new WeakMap<WebGL2RenderingContext,{value:T;users:number;dispose():void}>();
  return (services:RenderServices)=>{
    const context=services.gl;
    let entry=entries.get(context);
    if(!entry){
      const resources:{remove:string;value:unknown}[]=[];
      const removers:Record<string,string>={createBuffer:'deleteBuffer',createFramebuffer:'deleteFramebuffer',createProgram:'deleteProgram',createRenderbuffer:'deleteRenderbuffer',createTexture:'deleteTexture',createVertexArray:'deleteVertexArray'};
      const gl=new Proxy(context,{get(target,key){
        const value=Reflect.get(target,key,target);
        if(typeof value!=='function')return value;
        return (...args:unknown[])=>{
          const result=Reflect.apply(value,target,args);
          const remove=typeof key==='string'?removers[key]:undefined;
          if(remove&&result)resources.push({remove,value:result});
          return result;
        };
      }});
      const dispose=()=>{for(const resource of resources)Reflect.apply(Reflect.get(context,resource.remove),context,[resource.value]);resources.length=0;};
      try{entry={value:create({...services,gl}),users:0,dispose};entries.set(context,entry);}
      catch(error){dispose();throw error;}
    }
    entry.users++;
    const acquired=entry;
    let released=false;
    return {value:acquired.value,release(){
      if(released)return;released=true;
      if(--acquired.users===0){acquired.dispose();entries.delete(context);}
    }};
  };
}
