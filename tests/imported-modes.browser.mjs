// Standalone WebGL smoke: a fresh Chrome profile, generated audio data and local
// embedded assets. No API server, user projects or existing browser tabs are used.
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {chromium} from 'playwright';
const directory=await mkdtemp(path.join(tmpdir(),'rama-imported-modes-'));
const root=process.cwd();
const sources=await Promise.all(['visualizer.js','video-muxer.js','exports.js','src/engine/bridge.js'].map(file=>readFile(file,'utf8')));
const embedded={};
for(const name of ['concrete.png','cracked-mud.png','windswept-snow.png'])embedded[`/plugin-assets/landscape/${name}`]=`data:image/png;base64,${(await readFile(`public/plugin-assets/landscape/${name}`)).toString('base64')}`;
const engine=`import {plugins,pluginFor,createCylinderController,createSpectrumRuntime,shapeSource,screenVertex,starsSource,environmentUniforms,automationIntegral} from '${root}/src/plugins/runtime.ts';export function initializeEngine(onChange){${sources.join('\n;\n')}return {...createStudioBridge(onChange),render(time,width,height){renderer.render(time,width,height);}};}`;
const entry=`import {plugins} from '${root}/src/plugins/registry.ts';import {initializeEngine} from 'fixture-engine';import controls from '${root}/src/engine/controls.html';
window.requestAnimationFrame=()=>0;
const embedded=${JSON.stringify(embedded)};
window.fetch=async url=>{const data=embedded[String(url)];if(!data)throw Error('Unexpected fixture request: '+url);return new Response(Uint8Array.from(atob(data),char=>char.charCodeAt(0)));};
const nativeSrc=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'src');Object.defineProperty(HTMLImageElement.prototype,'src',{get:nativeSrc.get,set(value){nativeSrc.set.call(this,embedded[value]??value);}});
const fixtureFont=${JSON.stringify((await readFile('public/fonts/science-gothic-bold.ttf')).toString('base64'))};
const append=document.head.append.bind(document.head);
document.head.append=(node)=>{
 if(node instanceof HTMLLinkElement&&node.href.startsWith('https://fonts.googleapis.com/')){
  const family=new URL(node.href).searchParams.get('family');
  const style=document.createElement('style');style.textContent='@font-face{font-family:'+JSON.stringify(family)+';src:url(data:font/ttf;base64,'+fixtureFont+')}';append(style);queueMicrotask(()=>node.onload?.(new Event('load')));return;
 }
 append(node);
};
async function smoke(){
 document.getElementById('fixture').innerHTML=controls;
 const dock=document.getElementById('dock');for(const plugin of plugins)if(plugin.controlsHtml&&!document.getElementById(plugin.panelId)){const panel=document.createElement('div');panel.id=plugin.panelId;panel.innerHTML=plugin.controlsHtml;dock.append(panel);}
 await Promise.all(plugins.map(plugin=>plugin.prepare?.()));
 const engine=initializeEngine(()=>{});if(!engine.ready)throw Error(document.getElementById('status').textContent);
 if(!document.getElementById('status').hidden)throw Error(document.getElementById('status').textContent);
 const samples=new Uint8Array(96*320);for(let frame=0;frame<320;frame++)for(let band=0;band<96;band++)samples[frame*96+band]=Math.round(100+90*Math.sin(frame*.3+band*.13));
 engine.setAnalysis({frames:320,fps:32,bands:96,samples});engine.setSceneEnabled(true);
 const canvas=document.querySelector('canvas'),gl=canvas.getContext('webgl2'),results=[];
 function pixels(time){engine.render(time,480,270);const data=new Uint8Array(480*270*4);gl.readPixels(0,0,480,270,gl.RGBA,gl.UNSIGNED_BYTE,data);const error=gl.getError();if(error!==gl.NO_ERROR)throw Error('GL error '+error);let hash=2166136261,lit=0;for(let i=0;i<data.length;i++){hash=Math.imul(hash^data[i],16777619);if(i%4!==3&&data[i]>12)lit++;}return {hash:hash>>>0,lit};}
 for(const plugin of plugins){
  await plugin.prepareState?.({controls:{}});engine.applyPlugin(plugin.id,{controls:{}});
  const first=pixels(1.25);pixels(4);const again=pixels(1.25);
  if(first.hash!==again.hash)throw Error(plugin.id+': seek changed pixels');
  if(!first.lit)throw Error(plugin.id+': blank frame');
  results.push({id:plugin.id,...first});
 }
 for(const style of ['laser','flat','neon','outline'])for(const effect of ['none','tears','rgb','crt','flicker','echo','meltdown']){
  engine.applyPlugin('text',{controls:{'text-style':style,'text-effect':effect,'text-content':'Rama\\nStudio','text-color':'cyan'}});if(!pixels(2).lit)throw Error(style+'/'+effect+': blank text');
 }
 for(const font of ['geo','sixtyfour','tiny5','cute','zen','anta','silkscreen','monomaniac','pressstart','bungee','doto']){await plugins.find(p=>p.id==='text').prepareState({controls:{'text-font':font}});engine.applyPlugin('text',{controls:{'text-font':font,'text-style':'flat'}});if(!pixels(2).lit)throw Error(font+': blank text');}
 for(const mode of ['concrete','barren','snowscape','oceanic','synthwave','alien']){engine.applyPlugin(mode,{controls:{'sl-render-mode':'glass'}});if(!pixels(2).lit)throw Error(mode+': blank glass');}
 for(const geometry of ['mesh','towers','city']){engine.applyPlugin('spectrum-terrain',{controls:{'dp-terrain-geometry':geometry}});pixels(2);}
 engine.applyPlugin('text',{controls:{}});
 engine.setSceneResolver(()=>{const scope=engine.beginTransition();return {base:()=>scope.apply('oceanic',{controls:{}}),layers:[{type:'crossfade',progress:.5,apply:()=>scope.apply('hypercube',{controls:{}})}],restore:scope.restore};});pixels(2);
 document.getElementById('result').textContent=JSON.stringify({ok:true,results});
 return results;
}
window.smoke=smoke;smoke().catch(error=>document.getElementById('result').textContent=JSON.stringify({ok:false,error:error.stack}));`;
const output=await build({stdin:{contents:entry,resolveDir:root,loader:'js'},bundle:true,format:'iife',write:false,loader:{'.html':'text'},plugins:[{name:'fixture',setup(build){build.onResolve({filter:/^fixture-engine$/},()=>({path:'engine',namespace:'fixture'}));build.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:engine,loader:'js',resolveDir:root}));}}]});
const html=path.join(directory,'index.html');
await writeFile(html,`<!doctype html><title>Rama isolated mode validation</title><style>body{background:#111;color:#ddd}canvas{width:480px;height:270px}#dock,#player-controls,#export-controls{display:none}pre{white-space:pre-wrap}</style><pre id="result">Running WebGL checks…</pre><div id="fixture"></div><script>${output.outputFiles[0].text.replaceAll('</script','<\\/script')}</script>`);
let browser;
try{
 browser=await chromium.launch({channel:process.env.RAMA_CHROME_CHANNEL||'chrome',headless:true});
 const page=await browser.newPage();const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto(pathToFileURL(html).href);
 await page.waitForFunction(()=>document.getElementById('result').textContent.startsWith('{'),undefined,{timeout:120000});
 const result=JSON.parse(await page.locator('#result').textContent());assert.equal(result.ok,true,result.error);assert.deepEqual(errors,[]);
 await page.screenshot({path:path.join(directory,'plugins.png')});console.log(JSON.stringify(result));
}finally{
 await browser?.close();
 if(process.env.RAMA_KEEP_TEST_FILES)console.log('Validation fixture: '+html);else await rm(directory,{recursive:true,force:true});
}
