import {useCallback,useEffect,useRef,useState} from 'react';
import type {DesignerSnapshot} from '../shared/designer';
async function request<T>(url:string,body?:unknown):Promise<T>{
  const response=await fetch(url,body===undefined?{headers:{'X-Rama-Client':'1'}}:{method:'POST',headers:{'X-Rama-Client':'1','Content-Type':'application/json'},body:JSON.stringify(body)});
  const data=await response.json().catch(()=>({error:'Designer API is unavailable. Restart Rama to enable it.'}));
  if(!response.ok)throw new Error(data.error??'Designer request failed.');return data as T;
}
export function Designer({disabled,browserId,beforeApply,onReload}:{disabled:boolean;browserId:string|null;beforeApply():Promise<void>;onReload():void}){
  const [state,setState]=useState<DesignerSnapshot|null>(null),[draft,setDraft]=useState(''),[error,setError]=useState(''),[sending,setSending]=useState(false);
  const chat=useRef<HTMLDivElement>(null),polling=useRef(false),mounted=useRef(true);
  const refresh=useCallback(async()=>{
    if(polling.current)return;polling.current=true;
    try{const value=await request<DesignerSnapshot>('/api/designer');if(mounted.current){setState(value);setError('');}}
    catch(error){if(mounted.current)setError(error instanceof Error?error.message:String(error));}
    finally{polling.current=false;}
  },[]);
  useEffect(()=>{mounted.current=true;void refresh();const timer=setInterval(()=>{void refresh();},1000);return()=>{mounted.current=false;clearInterval(timer);};},[refresh]);
  const lastMessage=state?.messages.at(-1);
  useEffect(()=>{if(chat.current)chat.current.scrollTop=chat.current.scrollHeight;},[lastMessage?.id,lastMessage?.text]);
  const busy=state?.busy||sending;
  async function act(action:()=>Promise<void>){setSending(true);setError('');try{await action();await refresh();}catch(error){setError(error instanceof Error?error.message:String(error));}finally{setSending(false);}}
  function send(){const message=draft.trim();if(!message||disabled||busy||!state?.available||!browserId)return;void act(async()=>{await request('/api/designer/messages',{message,browserId});setDraft('');});}
  return <div className="designer">
    <div className="designer-heading"><h2>Designer</h2><button type="button" disabled={disabled||busy} onClick={()=>{
      if(state?.changes.length&&!window.confirm('Discard staged plugin changes and start a new Designer chat?'))return;
      void act(async()=>{await request('/api/designer/reset',{});});
    }}>New chat</button></div>
    <p className="muted designer-scope">Codex can inspect and control this tab’s scenes and playback. Settings update immediately and autosave. Plugin source edits stay in a sandboxed copy of <code>src/plugins/</code> until you apply them.</p>
    <p className="muted designer-connection" role="status">{browserId&&<span className="designer-connection-dot" aria-hidden="true"/>}{browserId?'Live app connected':'Connecting to live app…'}</p>
    {state?.setup&&<p className="designer-error" role="status">{state.setup}</p>}
    {(error||state?.error)&&<p className="designer-error" role="alert">{error||state?.error}</p>}
    <div className="designer-messages" ref={chat} role="log" aria-label="Designer conversation" aria-live="polite">
      {!state?.messages.length&&<p className="muted">Describe a new scene plugin, or ask Codex to modify an existing one.</p>}
      {state?.messages.map(message=><article key={message.id} className={`designer-message ${message.role}`}><strong>{message.role==='user'?'You':'Codex'}</strong><p>{message.text}</p></article>)}
    </div>
    <form onSubmit={event=>{event.preventDefault();send();}}>
      <label className="designer-prompt-label" htmlFor="designer-prompt">Message Codex</label>
      <textarea id="designer-prompt" value={draft} maxLength={16000} rows={4} disabled={disabled||!!busy||!state?.available}
        placeholder="Create a scene with slowly orbiting neon rings…" onChange={event=>setDraft(event.target.value)}
        onKeyDown={event=>{if(event.key==='Enter'&&!event.shiftKey&&!event.nativeEvent.isComposing){event.preventDefault();send();}}}/>
      <div className="designer-send"><span className="designer-status" role="status">{busy&&<span className="designer-spinner" aria-hidden="true"/>}{state?.status??'Connecting…'}</span>
        {state?.busy?<button type="button" disabled={sending} onClick={()=>{void act(async()=>{await request('/api/designer/stop',{});});}}>Stop</button>:
        <button type="submit" disabled={disabled||!!busy||!draft.trim()||!state?.available||!browserId}>Send</button>}
      </div>
    </form>
    {!!state?.activity.length&&<details className="designer-activity"><summary>Activity</summary><ul>{state.activity.map((activity,index)=><li key={index}>{activity}</li>)}</ul></details>}
    {!!state?.changes.length&&<div className="designer-changes"><h3>Plugin changes <span>{state.changes.length}</span></h3>
      {state.changes.map(change=><details key={change.path}><summary><span>{change.kind}</span> {change.path}</summary>
        {change.before!==undefined&&<><small>Before</small><pre>{change.before}</pre></>}
        {change.after!==undefined&&<><small>After</small><pre>{change.after}</pre></>}
        {change.before===undefined&&change.after===undefined&&<p>{change.bytes} bytes</p>}
      </details>)}
      <button className="primary" disabled={disabled||!!busy} onClick={()=>{void act(async()=>{
        await beforeApply();
        const result=await request<{reload:boolean}>('/api/designer/apply',{changeToken:state.changeToken});
        if(result.reload)onReload();
      });}}>Apply plugin changes</button>
      {!state.development&&<p className="muted">After applying, run <code>npm run build</code> and restart Rama to load the updated plugins.</p>}
    </div>}
  </div>;
}
