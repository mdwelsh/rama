'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {buildSync}=require('esbuild');
const runtimeCode=buildSync({entryPoints:[path.resolve(__dirname,'../../src/plugins/runtime.ts')],bundle:true,write:false,format:'iife',globalName:'PluginRuntime',platform:'browser'}).outputFiles[0].text;
const root=path.resolve(__dirname,'../..');
const read=name=>fs.readFileSync(path.join(root,name),'utf8');
class Target {
    constructor(values={}){Object.assign(this,values);this.events={};this.attributes={};this.style={};}
    addEventListener(event,handler){(this.events[event]??=[]).push(handler);}
    setAttribute(name,value){this.attributes[name]=String(value);}
    getAttribute(name){return this.attributes[name]??null;}
    fire(event,details={}){const dispatched={target:this,...details};for(const handler of this.events[event]??[])handler(dispatched);}
}
// Exercise the actual renderer controller, exports and project adapter in a minimal DOM.
// The storage stub detects accidental browser persistence; projects own saved state.
function page(store=new Map(),{duration=316.7,denied=false}={}){
    const installed=vm.runInNewContext(runtimeCode+';PluginRuntime.plugins');
    const panels=new Map(installed.filter(plugin=>plugin.controlsHtml).map(plugin=>[plugin.panelId,plugin.controlsHtml]));
    const controls=new Map(),html=read('src/engine/controls.html')+[...panels].map(([id,html])=>`<div id="${id}">${html}</div>`).join('');
    for(const match of html.matchAll(/<(input|select|textarea|button|div|span|p|progress|aside|label)\b[^>]*\bid="([^"]+)"[^>]*>/g)){
        const [tag,kind,id]=match;
        const attrs=Object.fromEntries([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map(m=>[m[1],m[2]]));
        const control=new Target({id,kind,tagName:kind.toUpperCase(),options:[],closest(selector){return selector==='label'?(this.label??={hidden:false}):null;},type:attrs.type,value:attrs.value??'',min:attrs.min??'',max:attrs.max??'',step:attrs.step??'',
            checked:/\bchecked\b/.test(tag),disabled:/\bdisabled\b/.test(tag),hidden:/\bhidden\b/.test(tag),dataset:{panel:attrs['data-panel']}});
        control.attributes=attrs;
        if(kind==='select'){
            const body=html.slice(match.index).split('</select>')[0];
            control.options=[...body.matchAll(/<option value="([^"]+)"([^>]*)>/g)].map(m=>({value:m[1],selected:m[2].includes('selected')}));
            control.value=(control.options.find(o=>o.selected)??control.options[0]).value;
        }
        if(kind==='textarea')control.value=html.slice(match.index+tag.length).split('</textarea>')[0];
        controls.set(id,control);
    }
    const tabs=['look','shape','beat'].map(id=>controls.get('tab-'+id));
    controls.get('dock').querySelectorAll=selector=>[...controls.values()].filter(c=>selector.startsWith('select,input')?(c.kind==='select'||c.kind==='textarea'||['checkbox','color','text'].includes(c.type)):selector==='select'?c.kind==='select':selector==='input[type="checkbox"]'?c.type==='checkbox':['input','select','textarea','button'].includes(c.kind));
    const music=new Target({currentTime:0,duration,paused:true,pause(){this.paused=true;},play(){this.paused=false;return Promise.resolve();}});
    const canvas=new Target(),outputs=new Map(),document=new Target();
    document.querySelector=selector=>{
        if(selector==='canvas')return canvas;if(selector==='#music')return music;
        if(!outputs.has(selector))outputs.set(selector,{});return outputs.get(selector);
    };
    const foreignTabs=[new Target({dataset:{panel:'scenes'}}),new Target({dataset:{panel:'audio'}})];
    foreignTabs[0].setAttribute('aria-selected','true');
    document.querySelectorAll=selector=>selector==='#spectrum-tabs [role="tab"]'?tabs:[...tabs,...foreignTabs];
    document.getElementById=id=>{assert(controls.has(id),id);return controls.get(id);};
    const window=new Target(),storage={getItem(key){if(denied)throw Error('Storage denied');return store.get(key)??null;},setItem(key,value){if(denied)throw Error('Storage denied');store.set(key,value);}};
    const context=vm.createContext({window,document,localStorage:storage,console,performance,setTimeout,clearTimeout,structuredClone});
    const run=code=>vm.runInContext(code,context);
    run(runtimeCode);run('const {plugins,pluginFor,createCylinderController,createSpectrumRuntime,shapeSource,screenVertex,starsSource,environmentUniforms,createCylinderRenderer,cylinderSources,automationIntegral}=PluginRuntime');
    const controller=read('visualizer.js');
    run(controller.slice(0,controller.indexOf('const blurFragment=')));
    run(read('exports.js'));run('let notifications=0');run(read('src/engine/bridge.js'));run('const studio=createStudioBridge(()=>notifications++)');
    function change(id,value){
        const control=controls.get(id),event=control.type==='range'?'input':'change';
        if(control.type==='checkbox')control.checked=value;
        else control.value=String(id==='cyl-roughness'?run(`settingToControl('cyl-roughness',${value})`):value);
        control['on'+event]?.();controls.get('dock').fire(event,{target:control});
    }
    return {store,controls,music,window,document,run,change,outputs,foreignTabs};
}



module.exports={page,read,runtimeCode};
