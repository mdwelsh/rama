import {useCallback,useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {createPortal} from 'react-dom';
import FontPicker from 'virtual:rama-fontpicker';
import {ensureGoogleFont,fontFamily,fontStatus,originalFontFamilies,subscribeFonts} from '../plugins/shared/google-fonts';
function Picker({host,disabled}:{host:HTMLElement;disabled:boolean}){
  const input=document.getElementById(host.dataset.fontControl!) as HTMLInputElement;
  const family=fontFamily(input.value||'Geo');
  const interacted=useRef(false);
  const previousFamily=useRef(family);
  if(previousFamily.current!==family){previousFamily.current=family;interacted.current=false;}
  const subscribe=useCallback(subscribeFonts,[]),snapshot=useCallback(()=>fontStatus(family),[family]);
  const status=useSyncExternalStore(subscribe,snapshot);
  const select=useCallback((name:string)=>{
    if(!interacted.current||!name.trim()||disabled||input.disabled||fontFamily(input.value)===name)return;
    input.value=name;input.dispatchEvent(new Event('change',{bubbles:true}));
  },[input,disabled]);
  useEffect(()=>{host.toggleAttribute('inert',disabled);},[host,disabled]);
  return <div className="google-font-picker" aria-labelledby="text-font-label" onPointerDownCapture={()=>{interacted.current=true;}} onKeyDownCapture={()=>{interacted.current=true;}}>
    {FontPicker?<FontPicker defaultValue={family} autoLoad value={select} inputId="google-font-search"/>:
      <input id="google-font-search" className="font-picker-fallback" aria-label="Google font family" defaultValue={family} key={family} list="google-font-families" disabled={disabled}
        onBlur={event=>select(event.currentTarget.value.trim())} onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();select(event.currentTarget.value.trim());}}}/>}
    <datalist id="google-font-families">{originalFontFamilies.map(name=><option key={name} value={name}/>)}</datalist>
    {status.state==='loading'&&<small role="status">Loading {family}…</small>}
    {status.state==='error'&&<div className="font-load-error" role="status"><span>{status.error} Preview uses a fallback font.</span><button type="button" disabled={disabled} onClick={()=>{void ensureGoogleFont(family,true).catch(()=>{});}}>Retry font</button></div>}
  </div>;
}
export function GoogleFontPickers({disabled,panelId}:{disabled:boolean;panelId?:string}){
  const [hosts,setHosts]=useState<HTMLElement[]>([]);
  useEffect(()=>{setHosts([...document.querySelectorAll<HTMLElement>('[data-font-control]')]);},[]);
  return <>{hosts.filter(host=>panelId&&document.getElementById(panelId)?.contains(host)).map(host=>createPortal(<Picker host={host} disabled={disabled}/>,host,host.dataset.fontControl))}</>;
}
