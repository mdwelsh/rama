"use strict";
const canvas = document.querySelector('canvas');
const music = document.querySelector('#music');
const exportState = {active:false,time:0};
let renderer = null;
let sceneEnabled = true;
let prepareSceneFrame = null;
let automationCurves={};
function integrateControl(id,from,to){return automationCurves[id]?automationIntegral(automationCurves[id],from,to):settings[id]*(to-from);}
function sceneControlContext(){return {settings,$,time:exportState.active?exportState.time:music.currentTime,integrateControl};}
let activePluginId = plugins[0]?.id ?? '';
const $ = id => document.getElementById(id);
const timelineView = {start:0,end:null};
function timelineBounds(duration=music.duration){
    if(!Number.isFinite(duration)||duration<=0)return {start:0,end:0};
    if(timelineView.end===null)return {start:0,end:duration};
    const minimum=Math.min(.001,duration);
    const start=Math.max(0,Math.min(duration-minimum,timelineView.start));
    return {start,end:Math.max(start+minimum,Math.min(duration,timelineView.end))};
}
function applyTimelineView(start,end){
    if(exportState.active)return;
    if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return;
    Object.assign(timelineView,{start,end});updatePlayer();
}
const defaults = { gain:1, thickness:1, history:6, size:1, glow:1, twist:1, impact:1, 'echo-spacing':1, 'spire-height':1, equalization:1, 'raster-density':360, sides:33, 'eq-bands':48, 'cyl-speed':6, 'cyl-x':0, 'cyl-y':0, 'cyl-z':0, 'cyl-flow':0.35, 'cyl-columns':32, 'cyl-rings':20, 'cyl-glow':0.7, 'cyl-orbit':0, 'cyl-star-distance':100, 'cyl-star-density':0.45, 'cyl-star-brightness':1, 'cyl-star-coloration':0.65, 'cyl-roughness':0.35, 'cyl-reflectivity':1, 'cyl-star-glow':0, 'cyl-whiteness':0, 'cyl-outline-brightness':0.35, 'cyl-outline-diffusion':4, 'cyl-camera-fov':45, 'cyl-camera-zoom':1, 'cyl-inside-orbit-speed':3, 'cyl-camera-roll':0, 'cyl-camera-move-speed':1000, 'cyl-rama-building-coverage':1, 'cyl-rama-columns':32, 'cyl-rama-rings':20, 'cyl-rama-trench':.2, 'cyl-rama-reflectivity':.85, 'cyl-rama-light':1, 'cyl-rama-alley-glow':.15, 'cyl-rama-spike-glow':.3, 'cyl-rama-edge-glow':.15, 'cyl-rama-diffusion':.35, 'cyl-rama-haze':.15, 'cyl-rama-rayleigh':1, 'cyl-rama-air-diffusion':.5, 'cyl-rama-cloud-sparsity':.45, 'cyl-rama-cloud-opacity':.5, 'cyl-rama-height':1000, 'cyl-rama-height-variation':0 };
Object.assign(defaults,...plugins.map(plugin=>plugin.numericDefaults??{}));
const settings = {...defaults};
const cylinderController=createCylinderController({settings,$,music,canvas,exportState,isSceneEnabled:()=>sceneEnabled,notify:()=>window.derelictSaveSettings?.(),controlReadout});
const {CYLINDER,insideCamera,cameraKeys,dot3,cross3,unit3,clampInsideCamera,restoreInsideCamera,insideCameraBasis,rotateInsideCamera,stepInsideCamera,cameraKeyDown,cylinderOrbit,cylinderOrbitAt,editCylinderOrbit,cylinderInsideOrbit,cylinderInsideOrbitAt,editCylinderInsideOrbit,ramaHabitatMetrics,ramaColumnLayout,ramaHazeExtinction,ramaRayleighScattering,ramaBlockMetrics,ramaCityMetrics,cylinderRotateVector,cylinderCameraAt,updateCylinderBackground,cylinderRotation,cylinderAnglesAt,editCylinderRotation,updateCylinderStyle,updateCylinderCameraReadouts,updateCylinderCameraMode}=cylinderController;
function updateRenderMode(){
    const selected=pluginFor(activePluginId);
    for(const id of ['spectrum-controls','cylinder-controls',...plugins.map(plugin=>plugin.panelId)]){const panel=$(id);if(panel)panel.hidden=id!==selected?.panelId;}
    $('spectrum-tabs').hidden=selected?.family!=='spectrum';
    canvas.setAttribute('aria-label',selected?.description??'Unavailable scene plugin');
    $('reset').title='Reset '+(selected?.name??'scene')+' controls';
}
$('render-mode').onchange=()=>{const match=plugins.find(plugin=>plugin.id===$('render-mode').value)||plugins.find(plugin=>plugin.family===$('render-mode').value);if(match)activePluginId=match.id;updateRenderMode();};
updateRenderMode();
// Settings/storage always hold physical roughness. Only the slider coordinate is
// remapped, reserving ~47% of its travel for the useful 0–5% roughness interval.
function settingToControl(key,value){return key==='cyl-roughness'?Math.pow(value,.25):value;}
function controlToSetting(key,value){return key==='cyl-roughness'?Number((value**4).toPrecision(12)):value;}
function controlReadout(key){
    if(key==='cyl-rama-height')return settings[key].toFixed(0)+' m';
    if(key==='cyl-camera-zoom')return settings[key].toFixed(2)+'×';
    if(key==='cyl-camera-move-speed')return settings[key].toFixed(0)+' m/s';
    if(key==='cyl-camera-fov'||key==='cyl-camera-roll')return settings[key].toFixed(0)+'°';
    if(key==='cyl-outline-diffusion')return settings[key].toFixed(1)+' px';
    if(key==='cyl-roughness')return (settings[key]*100).toFixed(2)+'%';
    if(key==='cyl-star-distance')return (settings[key]*10).toFixed(0)+' km';
    if(key==='cyl-rama-building-coverage'||key==='cyl-rama-cloud-sparsity'||key==='cyl-rama-cloud-opacity'||key==='cyl-rama-haze'||key==='cyl-rama-air-diffusion'||key==='cyl-rama-diffusion'||key==='cyl-rama-height-variation'||key==='cyl-rama-trench'||key==='cyl-rama-reflectivity'||key==='cyl-star-density'||key==='cyl-star-coloration'||key==='cyl-reflectivity'||key==='cyl-whiteness')return Math.round(settings[key]*100)+'%';
    if(key==='cyl-rama-spike-glow'||key==='cyl-rama-rayleigh'||key==='cyl-rama-edge-glow'||key==='cyl-rama-alley-glow'||key==='cyl-rama-light'||key==='cyl-star-brightness'||key==='cyl-star-glow'||key==='cyl-outline-brightness')return settings[key].toFixed(2)+'×';
    if(key==='cyl-speed'||key==='cyl-orbit'||key==='cyl-inside-orbit-speed')return settings[key].toFixed(1)+'°/s';
    if(key==='cyl-columns'||key==='cyl-rings'||key==='cyl-rama-columns'||key==='cyl-rama-rings')return String(settings[key]);
    if(['cyl-x','cyl-y','cyl-z'].includes(key))return (settings[key]*10).toFixed(2)+' km';
    if(key.startsWith('cyl-'))return settings[key].toFixed(2)+(['cyl-flow','cyl-glow'].includes(key)?'×':'');
    return key === 'sides' ? (settings.sides===33?'Circle':String(settings.sides)) : key === 'eq-bands' || key === 'raster-density' ? String(settings[key]) : key === 'equalization' ? Math.round(settings[key]*100)+'%' : settings[key].toFixed(2) + (key === 'history' ? 's' : '×');
}
for (const key of Object.keys(defaults)) {
    $(key).oninput = () => {
        if(key==='cyl-orbit')editCylinderOrbit(+$(key).value);
        if(key==='cyl-speed')editCylinderRotation(+$(key).value);
        if(key==='cyl-inside-orbit-speed')editCylinderInsideOrbit(+$(key).value);
        settings[key] = controlToSetting(key,+$(key).value);
        if(key==='sides'||key==='eq-bands') updateBandBounds();
        document.querySelector(`output[for="${key}"]`).value = controlReadout(key);
    };
}
function polygonSideCount(){return settings.sides===33?0:settings.sides;}
function updateBandBounds(){
    const minimum=polygonSideCount()||3;
    $('eq-bands').min=minimum;
    settings['eq-bands']=Math.max(minimum,Math.min(96,Math.round(settings['eq-bands'])));
    $('eq-bands').value=settings['eq-bands'];
    document.querySelector('output[for="eq-bands"]').value=String(settings['eq-bands']);
}
function angularSlots(flow){return flow==='sweep'||flow==='reverse-sweep'?ROWS-1:settings['eq-bands'];}
$('geometry').onchange = () => {
    const chips=$('geometry').value !== 'spires';
    $('spire-height').disabled = chips; $('spire-style').disabled = chips;
};
$('flow-mode').onchange = () => {
    const mode=$('flow-mode').value;
    $('mapping').textContent = mode.includes('sweep')
        ? 'Time sweeps around · bass at rim / treble in depth'
        : 'Bass → treble · clockwise / history flows '+(mode==='outward'?'toward camera':'inward');
};
$('raster').onchange = () => { $('raster-density').disabled = !$('raster').checked; };
$('torsion').onchange = () => { $('twist').disabled = !$('torsion').checked; };
$('beat-mode').onchange = () => {
    $('impact').disabled = $('beat-mode').value === 'off';
    $('laser-color-control').hidden = $('beat-mode').value !== 'laser';
};
const controlTabs=[...document.querySelectorAll('#spectrum-tabs [role="tab"]')];
function selectControlTab(tab){
    for(const item of controlTabs){
        const active=item===tab;
        item.setAttribute('aria-selected',String(active));item.tabIndex=active?0:-1;
        $('panel-'+item.dataset.panel).hidden=!active;
    }
}
for(const tab of controlTabs){
    tab.onclick=()=>selectControlTab(tab);
    tab.onkeydown=event=>{
        const index=controlTabs.indexOf(tab);
        let next=index;
        if(event.key==='ArrowRight') next=(index+1)%controlTabs.length;
        else if(event.key==='ArrowLeft') next=(index+controlTabs.length-1)%controlTabs.length;
        else if(event.key==='Home') next=0;
        else if(event.key==='End') next=controlTabs.length-1;
        else return;
        event.preventDefault();selectControlTab(controlTabs[next]);controlTabs[next].focus();
    };
}
function showError(message) { $('status').textContent = message; $('status').hidden = false; }
function toggleDock() {
    if ($('dock').dataset.sidebar === 'true') return;
    $('dock').hidden = !$('dock').hidden;
    $('dock-toggle').setAttribute('aria-expanded', String(!$('dock').hidden));
    $('dock-toggle').setAttribute('aria-label', $('dock').hidden ? 'Show controls' : 'Hide controls');
}
$('dock-toggle').onclick = toggleDock;
async function fullscreen() {
    try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else {
            const viewer = document.querySelector('[data-rama-viewer]');
            await (viewer?.requestFullscreen ? viewer : document.documentElement).requestFullscreen();
        }
    } catch { showError('Fullscreen is unavailable in this browser.'); }
}
$('fullscreen').onclick = fullscreen;
async function toggleMusic() {
    if(exportState.active) return;
    if (!music.paused) { music.pause(); return; }
    try { await music.play(); $('music-message').hidden = true; }
    catch { $('music-message').textContent = 'Import an audio track to start playback.'; $('music-message').hidden = false; }
}
$('music-play').onclick = toggleMusic;
const formatTime = seconds => `${Math.floor(seconds/60)}:${String(Math.floor(seconds%60)).padStart(2,'0')}`;
function updatePlayer() {
    const duration = Number.isFinite(music.duration) ? music.duration : 0;
    const view=timelineBounds(duration),span=view.end-view.start;
    $('music-seek').min = view.start;
    $('music-seek').max = view.end;
    const time=exportState.active?exportState.time:music.currentTime;
    $('music-seek').value = Math.max(view.start,Math.min(time,view.end));
    $('music-seek').style.visibility = duration && (time<view.start||time>view.end)?'hidden':'';
    $('music-seek').disabled = exportState.active || !duration || Boolean(music.error);
    $('music-time').textContent = `${formatTime(time)} / ${duration ? formatTime(duration) : '—'}`;
    $('music-seek').setAttribute('aria-valuetext', formatTime(time));
    $('timeline').style.setProperty?.('--playhead', `${span?(time-view.start)/span*100:0}%`);
    $('music-play').textContent = music.paused ? 'Play' : 'Pause';
    $('music-play').setAttribute('aria-label', `${music.paused ? 'Play' : 'Pause'} audio`);
    window.derelictRefreshRange?.(duration);
    $('timeline').dispatchEvent?.(new CustomEvent('rama-time'));
}
for (const event of ['loadedmetadata','durationchange','timeupdate','play','pause','ended','seeked']) music.addEventListener(event,updatePlayer);
$('music-seek').oninput = () => { music.currentTime = +$('music-seek').value; updatePlayer(); };
music.addEventListener('error', () => { $('music-message').textContent = 'The project audio could not be loaded. Import it again if the file is missing.'; $('music-message').hidden = false; });
document.addEventListener('keydown', event => {
    if(event.defaultPrevented)return;
    if(exportState.active){if(event.key==='Escape') window.derelictCancelExport?.();return;}
    if (event.ctrlKey || event.metaKey || event.altKey || event.target.closest('input,select,textarea,[contenteditable]:not([contenteditable="false"])')) return;
    if (event.code === 'Space') {
        if(!sceneEnabled||$('music-play').closest?.('[inert]'))return;
        event.preventDefault();if(!event.repeat)toggleMusic();return;
    }
    if(event.target.closest('button'))return;
    if (event.key.toLowerCase() === 'h') toggleDock();
    if (event.key.toLowerCase() === 'f') fullscreen();
});
updatePlayer();

// The cached log-frequency FFT is owned by Spectrum's typed runtime.
const spectrumRuntime=createSpectrumRuntime(settings,polygonSideCount);
const {ROWS,MAX_BANDS,MAX_LASERS,buildHistory,buildLaserBursts,calibrateBands,magnitudeAt,magnitudeForBand,readLowEnd,createBeatEffects,laserLane,beatAt}=spectrumRuntime;
const blurFragment=`#version 300 es
precision highp float;
precision highp int;
in vec2 uv;
uniform sampler2D image;
uniform vec2 stepSize;
uniform bool extract;
out vec4 color;
vec3 readColor(vec2 p){vec3 c=texture(image,p).rgb;return extract?c*smoothstep(.32,.8,max(c.r,max(c.g,c.b))):c;}
void main(){
    vec3 c=readColor(uv)*.227027;
    c+=(readColor(uv+stepSize*1.384615)+readColor(uv-stepSize*1.384615))*.316216;
    c+=(readColor(uv+stepSize*3.230769)+readColor(uv-stepSize*3.230769))*.070270;
    color=vec4(c,1.);
}`;
// Lasers have their own emission target and large bloom, independent of scene glow.
const compositeFragment=`#version 300 es
precision highp float;
precision highp int;
${shapeSource}
in vec2 uv;
uniform sampler2D scene,bloom,laserScene,laserGlow;
uniform vec2 resolution;
uniform float glow,size,pulse,beatId,pulseScale,echoSpacing,signalFront,signalStrength;
uniform int echoes;
uniform vec3 extraEffects;
uniform bool laserActive,rasterEnabled,cylinderMode,blackSilhouette,interiorOpaque,highPrecision;
uniform float outlineBrightness;
uniform sampler2D cylinderMask;
${starsSource}
uniform float rasterDensity;
out vec4 color;
vec3 displayColor(vec3 radiance){
    if(!highPrecision)return radiance;
    vec3 c=max(radiance,vec3(0.));
    // Preserve the existing dark/mid-tone grade; gently roll HDR highlights into
    // the display range rather than clipping them before bloom.
    c=min(c,vec3(.8))+vec3(.2)*(1.-exp(-max(c-vec3(.8),vec3(0.))/.2));
    if(max(c.r,max(c.g,c.b))<=0.)return vec3(0.);
    // Fixed per-pixel noise makes seeks, still images and offline exports stable.
    uint seed=uint(gl_FragCoord.x)*1597334677u^uint(gl_FragCoord.y)*3812015801u;
    seed=(seed^(seed>>16u))*2246822519u;seed^=seed>>13u;
    float noise=float(seed&65535u)/65535.-.5;
    return clamp(c+vec3(noise/255.),0.,1.);
}
float hash(float x){return fract(sin(x*127.1+beatId*63.7)*43758.5453);}
vec3 edgeAt(vec2 p){
    vec2 px=1./resolution;
    vec3 c=texture(scene,p).rgb;
    vec3 l=texture(scene,p-vec2(px.x,0)).rgb,r=texture(scene,p+vec2(px.x,0)).rgb;
    vec3 u=texture(scene,p+vec2(0,px.y)).rgb,d=texture(scene,p-vec2(0,px.y)).rgb;
    vec3 gradient=max(max(abs(c-l),abs(c-r)),max(abs(c-u),abs(c-d)));
    float edge=smoothstep(.025,.17,max(gradient.r,max(gradient.g,gradient.b)));
    return max(c,max(max(l,r),max(u,d)))*edge;
}
vec3 lightAt(vec2 p){return texture(scene,p).rgb+texture(bloom,p).rgb*glow*5.2;}
vec3 echoAt(vec2 p){
    vec3 c=vec3(0.);
    // Copies contain edges only, so the black interior stays black.
    for(int i=1;i<3;i++){
        if(i>=echoes) break;
        float k=float(i);
        vec2 q=.5+(p-.5)/(1.+k*.013*echoSpacing);
        c+=edgeAt(q)*(.48/k);
    }
    return c;
}
void main(){
    if(cylinderMode){
        if(interiorOpaque){color=vec4(0.,0.,0.,1.);return;}
        float solid=texture(cylinderMask,uv).r;
        vec3 background=starsBackground(uv,resolution)*(1.-solid);
        if(blackSilhouette){
            // Clip all emission to the exterior: every fully covered surface pixel
            // remains exactly black, even against the stars or at maximum diffusion.
            vec3 halo=vec3(1.,.01,.005)*texture(bloom,uv).r*outlineBrightness*(1.-solid);
            color=vec4(displayColor(background+halo),1.);return;
        }
        color=vec4(displayColor(lightAt(uv)+background),1.);return;
    }
    float scale=min(resolution.x,resolution.y)*.34*size;
    vec2 p=(uv-.5)*resolution/(scale*pulseScale);
    float r=shapeMetric(p),a=atan(p.y,p.x);
    float interior=smoothstep(.12,.3,r)*(1.-smoothstep(.94,1.02,r));
    float offset=0.;
    // Vortex kick: a smooth torsional impulse, concentrated toward the interior.
    float vortex=pulse*extraEffects.x;
    offset+=vortex*.42*pow(max(0.,1.-r),1.2)*interior*(hash(81.)>.5?1.:-1.);
    vec2 warped=shapePoint(a+offset)*r;
    // A broken radial pressure front travels from the mouth into the tunnel.
    // Displace source pixels along rays through the center, never horizontal slices.
    float signal=signalStrength*extraEffects.y;
    if(signal>.001){
        float sector=floor((a+3.141593)*12.);
        float jagged=(hash(sector+120.)-.5)*.035;
        float delta=r-signalFront-jagged;
        float width=.025+.055*signalFront;
        float front=exp(-pow(delta/width,2.));
        float wake=exp(-pow((delta-.075)/(width*1.4),2.))*.45;
        float packet=(front+wake)*smoothstep(.006,.04,r)*(1.-smoothstep(.95,1.03,r));
        float ring=floor(r*65.+signalFront*19.);
        float broken=.35+.65*step(.27,hash(sector+210.));
        float radialJump=(.035+(hash(ring+sector*7.+310.)-.5)*.14)*signal*packet*broken;
        float angularJump=(hash(sector+410.)-.5)*signal*packet*.045;
        float displacedRadius=max(0.,r+radialJump);
        warped=shapePoint(a+offset+angularJump)*displacedRadius;
    }
    vec2 coord=.5+warped*scale/resolution;
    vec3 c=lightAt(coord);
    c+=echoAt(coord);
    // Prism burst: colored edge copies splay in opposite directions and reseal.
    // Sample edges rather than faces so the black hole remains empty.
    float prism=pulse*extraEffects.z*8.;
    if(prism>.001){
        float fan=prism*.07;
        mat2 left=mat2(cos(fan),-sin(fan),sin(fan),cos(fan));
        vec2 one=.5+(left*warped)*(1.+prism*.025)*scale/resolution;
        vec2 two=.5+(transpose(left)*warped)*(1.-prism*.018)*scale/resolution;
        vec3 first=edgeAt(one),second=edgeAt(two);
        c+=(vec3(first.r,second.g,second.b)+vec3(second.r,first.g,first.b)*.35)*prism*.85;
    }
    if(laserActive) c+=texture(laserScene,uv).rgb*1.8+texture(laserGlow,uv).rgb*14.;
    if(rasterEnabled){
        // Fixed horizontal phosphor lines in frame space, included in every export.
        // Fade unresolved contrast rather than letting dense lines shimmer or alias.
        float footprint=rasterDensity/resolution.y;
        float contrast=1.-smoothstep(.35,.9,footprint);
        float scan=.5+.5*cos(uv.y*rasterDensity*6.28318530718)*contrast;
        c*=.42+.58*scan;
    }
    color=vec4(displayColor(c),1.);
}`;
function startRenderer() {
    const gl=canvas.getContext('webgl2',{antialias:true,alpha:false,powerPreference:'high-performance'});
    if(!gl) throw new Error('WebGL 2 is required. Enable hardware acceleration in your browser.');
    function program(vertex,fragment,names) {
        const p=gl.createProgram();
        for(const [type,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]) {
            const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);
            if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
            gl.attachShader(p,s);gl.deleteShader(s);
        }
        gl.linkProgram(p);
        if(!gl.getProgramParameter(p,gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
        return {p,u:Object.fromEntries(names.map(n=>[n,gl.getUniformLocation(p,n)]))};
    }
    const transition=program(screenVertex,`#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D outgoing;
uniform sampler2D incoming;
uniform sampler2D lightBloom;
uniform vec2 resolution;
uniform float progress;
uniform float bloomStrength;
uniform int mode;
out vec4 color;
vec3 bloomLight(vec2 spread,float lod){
    // Mip filtering pre-blurs isolated lights before the wide Gaussian taps,
    // avoiding separated copies of bright points as the glow expands.
    vec3 glow=textureLod(lightBloom,uv,lod).rgb*.25;
    glow+=(textureLod(lightBloom,uv+vec2(spread.x,0),lod).rgb+textureLod(lightBloom,uv-vec2(spread.x,0),lod).rgb
          +textureLod(lightBloom,uv+vec2(0,spread.y),lod).rgb+textureLod(lightBloom,uv-vec2(0,spread.y),lod).rgb)*.125;
    glow+=(textureLod(lightBloom,uv+spread,lod).rgb+textureLod(lightBloom,uv-spread,lod).rgb
          +textureLod(lightBloom,uv+vec2(spread.x,-spread.y),lod).rgb+textureLod(lightBloom,uv+vec2(-spread.x,spread.y),lod).rgb)*.0625;
    return glow;
}
void main(){
    float amount=progress;
    if(mode>0&&mode<5){
        // Incoming image is revealed in the direction named by the swipe.
        float position=mode==1?uv.y:mode==2?1.-uv.x:mode==3?1.-uv.y:uv.x;
        amount=1.-smoothstep(progress-fwidth(position)*.5,progress+fwidth(position)*.5,position);
    }
    if(mode==5)amount=smoothstep(.42,.58,progress);
    vec3 image=mix(texture(outgoing,uv).rgb,texture(incoming,uv).rgb,amount);
    if(mode==5){
        float envelope=pow(sin(clamp(progress,0.,1.)*3.14159265359),2.);
        float radius=max(1.,min(resolution.x,resolution.y)*.12*envelope);
        vec3 glow=bloomLight(vec2(radius)/resolution,max(0.,log2(radius)));
        image+=glow*32.*envelope*bloomStrength;
    }
    color=vec4(image,1.);
}`,['outgoing','incoming','lightBloom','resolution','progress','bloomStrength','mode']);
    const transitionLights=program(screenVertex,`#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D outgoing;
uniform sampler2D incoming;
uniform float progress;
out vec4 color;
void main(){
    vec3 image=mix(texture(outgoing,uv).rgb,texture(incoming,uv).rgb,smoothstep(.42,.58,progress));
    float brightness=max(image.r,max(image.g,image.b));
    color=vec4(image*smoothstep(.45,.85,brightness),1.);
}`,['outgoing','incoming','progress']);
    const blur=program(screenVertex,blurFragment,['image','stepSize','extract']);
    const composite=program(screenVertex,compositeFragment,['scene','bloom','laserScene','laserGlow','laserActive','glow','resolution','size','pulse','beatId','pulseScale','echoSpacing','echoes','extraEffects','signalFront','signalStrength','rasterEnabled','rasterDensity','polygonSides','cylinderMode','cylinderMask','blackSilhouette','outlineBrightness','interiorOpaque','highPrecision',...environmentUniforms]);
    const screenVAO=gl.createVertexArray();
    function target(depth=false,mask=false) {
        const texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,texture);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
        const fbo=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture,0);
        let maskTexture=null;
        if(mask){
            maskTexture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,maskTexture);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
            gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT1,gl.TEXTURE_2D,maskTexture,0);
            gl.drawBuffers([gl.COLOR_ATTACHMENT0,gl.COLOR_ATTACHMENT1]);
        }
        const z=depth?gl.createRenderbuffer():null;
        if(z){gl.bindRenderbuffer(gl.RENDERBUFFER,z);gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,z);}
        return {texture,fbo,z,maskTexture};
    }
    let floatTargetsSupported=!!(gl.getExtension('EXT_color_buffer_float')||gl.getExtension('EXT_color_buffer_half_float'));
    let allocatedHighPrecision=null;
    const scene=target(true,true),ping=target(),pong=target();
    const laserScene=target(),laserPing=target(),laserPong=target();
    function allocate(target,width,height,highPrecision=false) {
        target.width=width;target.height=height;
        gl.bindTexture(gl.TEXTURE_2D,target.texture);gl.texImage2D(gl.TEXTURE_2D,0,highPrecision?gl.RGBA16F:gl.RGBA8,width,height,0,gl.RGBA,highPrecision?gl.HALF_FLOAT:gl.UNSIGNED_BYTE,null);
        if(target.maskTexture){gl.bindTexture(gl.TEXTURE_2D,target.maskTexture);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,width,height,0,gl.RGBA,gl.UNSIGNED_BYTE,null);}
        if(target.z){gl.bindRenderbuffer(gl.RENDERBUFFER,target.z);gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT24,width,height);}
        gl.bindFramebuffer(gl.FRAMEBUFFER,target.fbo);
        if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE) throw new Error('Unable to create spectrum render target.');
    }
    function allocateTargets(width,height,highPrecision){
        allocate(scene,width,height,highPrecision);
        allocate(ping,Math.max(1,width>>1),Math.max(1,height>>1),highPrecision);
        allocate(pong,ping.width,ping.height,highPrecision);
        allocate(laserScene,ping.width,ping.height,highPrecision);
        allocate(laserPing,Math.max(1,width>>2),Math.max(1,height>>2),highPrecision);
        allocate(laserPong,laserPing.width,laserPing.height,highPrecision);
    }
    function configureTargets(width,height){
        let highPrecision=$('high-precision').checked&&floatTargetsSupported;
        if(scene.width!==width||scene.height!==height||allocatedHighPrecision!==highPrecision){
            try{allocateTargets(width,height,highPrecision);}
            catch(error){
                if(!highPrecision)throw error;
                // Some devices advertise the extension but reject the complete
                // framebuffer configuration. Rebuild every attachment in 8-bit.
                floatTargetsSupported=false;highPrecision=false;
                allocateTargets(width,height,false);
            }
            allocatedHighPrecision=highPrecision;
        }
        $('precision-status').hidden=!$('high-precision').checked||highPrecision;
        return highPrecision;
    }
    function bindTexture(texture,unit) {gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,texture);}
    const sceneRenderers=new Map();
    for(const plugin of plugins){
        try{sceneRenderers.set(plugin.id,plugin.createRenderer({gl,program,screenVAO,settings,$,bindTexture,cylinder:cylinderController,spectrum:spectrumRuntime,isExporting:()=>exportState.active,integrateControl}));}
        catch(error){showError(plugin.name+': '+error.message);console.error(error);}
    }
    let frames=0,fpsStart=performance.now();
    canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();showError('Graphics context lost. Reload the page to restore the visualizer.');});
    const maxDimension=Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE),gl.getParameter(gl.MAX_RENDERBUFFER_SIZE),...gl.getParameter(gl.MAX_VIEWPORT_DIMS));
    function renderSceneFrame(seconds,width,height,output=null) {
        if(!Number.isFinite(seconds)||width<1||height<1||width>maxDimension||height>maxDimension) throw new Error('Requested export dimensions exceed this graphics device’s limit.');
        if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
        const sceneRenderer=sceneRenderers.get(activePluginId);
        if(!sceneEnabled||!sceneRenderer){
            gl.bindFramebuffer(gl.FRAMEBUFFER,output);gl.viewport(0,0,width,height);
            gl.disable(gl.BLEND);gl.clearColor(0,0,0,1);gl.clear(gl.COLOR_BUFFER_BIT);return;
        }
        const highPrecision=configureTargets(width,height);
        const frame=sceneRenderer.frame(seconds);
        const floating=frame.cylinderMode,silhouette=frame.silhouette,interiorOpaque=frame.interiorOpaque;
        const {beat,effect,impact,flow}=frame;
        const distortion=effect==='pulse'?0:beat.pulse*impact;
        gl.bindFramebuffer(gl.FRAMEBUFFER,scene.fbo);gl.viewport(0,0,width,height);
        // Clear both attachments to prevent occupancy from a preceding scene
        // leaking into this one, then match the plugin's fragment outputs.
        gl.drawBuffers([gl.COLOR_ATTACHMENT0,gl.COLOR_ATTACHMENT1]);
        gl.disable(gl.DEPTH_TEST);gl.disable(gl.BLEND);gl.clearColor(0,0,0,1);gl.clear(gl.COLOR_BUFFER_BIT);
        gl.drawBuffers(frame.writesMask?[gl.COLOR_ATTACHMENT0,gl.COLOR_ATTACHMENT1]:[gl.COLOR_ATTACHMENT0]);
        sceneRenderer.draw(seconds,width,height,frame);
        gl.disable(gl.BLEND);
        gl.disable(gl.DEPTH_TEST);gl.bindVertexArray(screenVAO);gl.useProgram(blur.p);gl.uniform1i(blur.u.image,0);
        gl.bindFramebuffer(gl.FRAMEBUFFER,ping.fbo);gl.viewport(0,0,ping.width,ping.height);
        const diffusion=frame.outlineDiffusion*Math.min(width,height)/1080;
        bindTexture(silhouette?scene.maskTexture:scene.texture,0);
        gl.uniform2f(blur.u.stepSize,silhouette?diffusion/width:2/width,0);
        gl.uniform1i(blur.u.extract,silhouette?0:1);gl.drawArrays(gl.TRIANGLES,0,3);
        gl.bindFramebuffer(gl.FRAMEBUFFER,pong.fbo);bindTexture(ping.texture,0);
        gl.uniform2f(blur.u.stepSize,0,silhouette?diffusion/height:1/ping.height);gl.uniform1i(blur.u.extract,0);gl.drawArrays(gl.TRIANGLES,0,3);
        let laserActive=false;
        if(sceneRenderer.drawLasers){
            gl.bindFramebuffer(gl.FRAMEBUFFER,laserScene.fbo);gl.viewport(0,0,laserScene.width,laserScene.height);
            laserActive=sceneRenderer.drawLasers(seconds,width,height,frame,scene.maskTexture);
        }
        if(laserActive){
            // Broad, dedicated bloom: laser light can spill onto nearby structures.
            gl.useProgram(blur.p);gl.uniform1i(blur.u.image,0);gl.uniform1i(blur.u.extract,0);
            gl.bindFramebuffer(gl.FRAMEBUFFER,laserPing.fbo);gl.viewport(0,0,laserPing.width,laserPing.height);bindTexture(laserScene.texture,0);
            gl.uniform2f(blur.u.stepSize,4/laserScene.width,0);gl.drawArrays(gl.TRIANGLES,0,3);
            gl.bindFramebuffer(gl.FRAMEBUFFER,laserPong.fbo);bindTexture(laserPing.texture,0);
            gl.uniform2f(blur.u.stepSize,0,2/laserPing.height);gl.drawArrays(gl.TRIANGLES,0,3);
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER,output);gl.viewport(0,0,width,height);gl.useProgram(composite.p);
        gl.uniform1i(composite.u.highPrecision,highPrecision?1:0);
        bindTexture(scene.texture,0);bindTexture(pong.texture,1);gl.uniform1i(composite.u.scene,0);gl.uniform1i(composite.u.bloom,1);gl.uniform1f(composite.u.glow,frame.glow);
        gl.uniform1i(composite.u.cylinderMode,floating?1:0);
        gl.uniform1i(composite.u.blackSilhouette,silhouette?1:0);
        gl.uniform1i(composite.u.interiorOpaque,interiorOpaque?1:0);
        gl.uniform1f(composite.u.outlineBrightness,frame.outlineBrightness);
        // Always bind the mask, including Spectrum frames. The transition pass
        // uses unit 2 too; retaining its outgoing texture here would sample the
        // same image we are writing and leave Spectrum's outgoing frame stale.
        bindTexture(scene.maskTexture,2);gl.uniform1i(composite.u.cylinderMask,2);
        if(sceneRenderer.environment)sceneRenderer.environment(composite,seconds);else gl.uniform1i(composite.u.starsEnabled,0);
        gl.uniform1i(composite.u.polygonSides,frame.sides);
        gl.uniform2f(composite.u.resolution,width,height);gl.uniform1f(composite.u.size,frame.size);
        bindTexture(laserScene.texture,3);bindTexture(laserPong.texture,4);
        gl.uniform1i(composite.u.laserScene,3);gl.uniform1i(composite.u.laserGlow,4);gl.uniform1i(composite.u.laserActive,laserActive?1:0);
        gl.uniform1f(composite.u.signalFront,Math.pow(beat.radius,1.65));
        gl.uniform1f(composite.u.signalStrength,Math.sqrt(beat.wave)*impact);
        gl.uniform1f(composite.u.pulse,distortion);gl.uniform1f(composite.u.beatId,beat.id);
        gl.uniform1f(composite.u.pulseScale,effect==='pulse'?1+(.32/.92)*beat.pulse*impact:1);
        gl.uniform3f(composite.u.extraEffects,effect==='vortex'?1:0,effect==='tears'?1:0,effect==='prism'?1:0);
        gl.uniform1i(composite.u.rasterEnabled,frame.raster?1:0);gl.uniform1f(composite.u.rasterDensity,frame.rasterDensity);
        gl.uniform1i(composite.u.echoes,frame.echoes);gl.uniform1f(composite.u.echoSpacing,frame.echoSpacing);
        gl.drawArrays(gl.TRIANGLES,0,3);
    }
    let transitionTargets=null,transitionBloomTarget=null;
    function renderFrame(seconds,width,height) {
        const plan=prepareSceneFrame?.(seconds,exportState.active);
        if(!plan?.layers.length){renderSceneFrame(seconds,width,height);return;}
        try {
            if(!Number.isFinite(seconds)||width<1||height<1||width>maxDimension||height>maxDimension)throw new Error('Requested export dimensions exceed this graphics device’s limit.');
            if(!transitionTargets)transitionTargets=[target(),target(),target()];
            for(const t of transitionTargets)if(t.width!==width||t.height!==height)allocate(t,width,height);
            let [previous,next,incoming]=transitionTargets;
            plan.base();renderSceneFrame(seconds,width,height,previous.fbo);
            for(let i=0;i<plan.layers.length;i++){
                const layer=plan.layers[i];
                layer.apply();renderSceneFrame(seconds,width,height,incoming.fbo);
                if(layer.type==='bloom'){
                    if(!transitionBloomTarget)transitionBloomTarget=target();
                    const bloomWidth=Math.max(1,width>>1),bloomHeight=Math.max(1,height>>1);
                    if(transitionBloomTarget.width!==bloomWidth||transitionBloomTarget.height!==bloomHeight)allocate(transitionBloomTarget,bloomWidth,bloomHeight);
                    gl.bindFramebuffer(gl.FRAMEBUFFER,transitionBloomTarget.fbo);
                    gl.viewport(0,0,bloomWidth,bloomHeight);gl.disable(gl.DEPTH_TEST);gl.disable(gl.BLEND);
                    gl.bindVertexArray(screenVAO);gl.useProgram(transitionLights.p);
                    bindTexture(previous.texture,0);bindTexture(incoming.texture,1);
                    gl.uniform1i(transitionLights.u.outgoing,0);gl.uniform1i(transitionLights.u.incoming,1);
                    gl.uniform1f(transitionLights.u.progress,layer.progress);gl.drawArrays(gl.TRIANGLES,0,3);
                    // Only the transition's temporary highlight texture has mipmaps.
                    // Scene bloom, precision targets and material settings stay intact.
                    bindTexture(transitionBloomTarget.texture,2);
                    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
                    gl.generateMipmap(gl.TEXTURE_2D);
                }
                gl.bindFramebuffer(gl.FRAMEBUFFER,i===plan.layers.length-1?null:next.fbo);
                gl.viewport(0,0,width,height);gl.disable(gl.DEPTH_TEST);gl.disable(gl.BLEND);
                gl.bindVertexArray(screenVAO);gl.useProgram(transition.p);
                bindTexture(previous.texture,0);bindTexture(incoming.texture,1);
                gl.uniform1i(transition.u.outgoing,0);gl.uniform1i(transition.u.incoming,1);
                bindTexture(layer.type==='bloom'?transitionBloomTarget.texture:previous.texture,2);
                gl.uniform1i(transition.u.lightBloom,2);gl.uniform2f(transition.u.resolution,width,height);
                gl.uniform1f(transition.u.progress,layer.progress);
                gl.uniform1f(transition.u.bloomStrength,layer.strength??1);
                gl.uniform1i(transition.u.mode,['crossfade','swipe-up','swipe-left','swipe-down','swipe-right','bloom'].indexOf(layer.type));
                gl.drawArrays(gl.TRIANGLES,0,3);
                [previous,next]=[next,previous];
            }
        } finally {plan.restore();}
    }
    function renderPreview(){
        const ratio=Math.min(devicePixelRatio||1,1.5);
        renderFrame(music.currentTime,Math.max(1,Math.round((canvas.clientWidth||innerWidth)*ratio)),Math.max(1,Math.round((canvas.clientHeight||innerHeight)*ratio)));
    }
    let cameraFrameTime=null,cameraSaveTime=0;
    function frame(now){
        const cameraDelta=cameraFrameTime===null?0:Math.min(.05,Math.max(0,(now-cameraFrameTime)/1000));cameraFrameTime=now;
        if(!exportState.active){
            prepareSceneFrame?.(music.currentTime,false);
            if(stepInsideCamera(cameraDelta)&&now-cameraSaveTime>250){window.derelictSaveSettings?.();cameraSaveTime=now;}
            renderPreview();
            if(++frames && now-fpsStart>=1000){$('fps').textContent=`${Math.round(frames*1000/(now-fpsStart))} FPS`;frames=0;fpsStart=now;}
        }else {cameraKeys.clear();frames=0;fpsStart=now;}
        requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
    return {render:renderFrame,preview:renderPreview,maxDimension};
}
try {renderer=startRenderer();} catch(error) {showError(error.message);console.error(error);}
