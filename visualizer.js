"use strict";
const canvas = document.querySelector('canvas');
const music = document.querySelector('#music');
const exportState = {active:false,time:0};
let renderer = null;
let sceneEnabled = true;
let prepareSceneFrame = null;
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
const settings = {...defaults};
// Render in 10 km units for stable depth/lighting math; saved camera positions are meters.
const CYLINDER={radius:10000,length:50000,metersPerUnit:10000};
const insideCamera={position:[0,0,0],forward:[0,1,0],up:[0,0,1]};
const cameraKeys=new Set();
const dot3=(a,b)=>a.reduce((sum,v,i)=>sum+v*b[i],0);
const cross3=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit3=v=>{const length=Math.hypot(...v);return v.map(x=>x/length);};
function clampInsideCamera(){
    const p=insideCamera.position,margin=10,radius=CYLINDER.radius-margin;
    if($('cyl-style').value==='9'){
        const centerY=Math.max(-15000,Math.min(15000,p[1]));
        const delta=[p[0],p[1]-centerY,p[2]],distance=Math.hypot(...delta);
        if(distance>radius)insideCamera.position=delta.map((v,i)=>v*radius/distance+(i===1?centerY:0));
    }else{
        p[1]=Math.max(-CYLINDER.length*.5+margin,Math.min(CYLINDER.length*.5-margin,p[1]));
        const radial=Math.hypot(p[0],p[2]);if(radial>radius){p[0]*=radius/radial;p[2]*=radius/radial;}
    }
}
function restoreInsideCamera(value,legacy={}){
    const vector=v=>Array.isArray(v)&&v.length===3&&v.every(x=>typeof x==='number'&&Number.isFinite(x)&&Math.abs(x)<=1e8);
    if(value&&vector(value.position)&&vector(value.forward)&&vector(value.up)&&Math.hypot(...value.forward)>1e-6&&Math.hypot(...cross3(value.forward,value.up))>1e-6){
        insideCamera.position=value.position.map(x=>Math.max(-1e8,Math.min(1e8,x)));
        insideCamera.forward=unit3(value.forward);
        const right=unit3(cross3(insideCamera.forward,value.up));insideCamera.up=unit3(cross3(right,insideCamera.forward));
    }else{
        const radial=Number.isFinite(legacy['cyl-camera-radial'])?Math.max(0,Math.min(1,legacy['cyl-camera-radial'])):0;
        const axial=Number.isFinite(legacy['cyl-camera-axial'])?Math.max(-1,Math.min(1,legacy['cyl-camera-axial'])):0;
        insideCamera.position=[radial*CYLINDER.radius,axial*CYLINDER.length*.5,0];
        insideCamera.forward=Math.hypot(...insideCamera.position)>0?unit3(insideCamera.position.map(x=>-x)):[0,1,0];
        insideCamera.up=[0,0,1];
    }
    clampInsideCamera();updateCylinderCameraReadouts();
}
function insideCameraBasis(){
    // Camera up is measured against the cylinder, never accumulated yaw/tilt.
    const angle=settings['cyl-camera-roll']*Math.PI/180;
    let reference=[Math.sin(angle),0,Math.cos(angle)];
    let right=cross3(insideCamera.forward,reference);
    // Looking exactly along the up reference leaves roll undefined. The cylinder
    // axis provides a deterministic, perpendicular fallback at that direction.
    if(Math.hypot(...right)<1e-6)right=cross3(insideCamera.forward,[0,1,0]);
    right=unit3(right);
    return {right,up:unit3(cross3(right,insideCamera.forward)),back:insideCamera.forward.map(v=>-v)};
}
function rotateInsideCamera(axis,angle){
    const c=Math.cos(angle),s=Math.sin(angle),v=insideCamera.forward;
    const cross=cross3(axis,v),dot=dot3(axis,v);
    insideCamera.forward=unit3(v.map((x,i)=>x*c+cross[i]*s+axis[i]*dot*(1-c)));
    insideCamera.up=insideCameraBasis().up;
}
function stepInsideCamera(seconds){
    if(!sceneEnabled||exportState.active||$('render-mode').value!=='cylinder'||!$('cyl-inside').checked){cameraKeys.clear();return false;}
    const turn=(cameraKeys.has('a')?1:0)-(cameraKeys.has('d')?1:0);
    const roll=(cameraKeys.has('e')?1:0)-(cameraKeys.has('q')?1:0);
    const radialMove=(cameraKeys.has('r')?1:0)-(cameraKeys.has('f')?1:0);
    const move=(cameraKeys.has('w')?1:0)-(cameraKeys.has('s')?1:0);
    if(!turn&&!roll&&!radialMove&&!move)return false;
    if(roll){
        settings['cyl-camera-roll']=((settings['cyl-camera-roll']+roll*45*seconds)%360+360)%360;
        $('cyl-camera-roll').value=settings['cyl-camera-roll'];
        document.querySelector('output[for="cyl-camera-roll"]').value=controlReadout('cyl-camera-roll');
    }
    if(turn)rotateInsideCamera(insideCameraBasis().up,turn*45*Math.PI/180*seconds);
    const p=insideCamera.position,limit=CYLINDER.radius-10;
    const distance=settings['cyl-camera-move-speed']*seconds;
    const rama=$('cyl-style').value==='9';
    // Clamp each cylindrical coordinate independently: moving into a bowl must
    // never slide the camera along the other movement coordinate.
    if(move){
        const radial=Math.min(limit,Math.hypot(p[0],p[2]));
        const axialLimit=rama?15000+Math.sqrt(Math.max(0,limit*limit-radial*radial)):CYLINDER.length*.5-10;
        p[1]=Math.max(-axialLimit,Math.min(axialLimit,p[1]+move*distance));
    }
    if(radialMove){
        const radial=Math.hypot(p[0],p[2]);
        const bowlOffset=rama?Math.max(0,Math.abs(p[1])-15000):0;
        const radialLimit=Math.sqrt(Math.max(0,limit*limit-bowlOffset*bowlOffset));
        const next=Math.max(0,Math.min(radialLimit,radial+radialMove*distance));
        // On the centerline there is no azimuth: choose cylinder +Z consistently.
        const x=radial>1e-6?p[0]/radial:0,z=radial>1e-6?p[2]/radial:1;
        p[0]=x*next;p[2]=z*next;
    }
    insideCamera.up=insideCameraBasis().up;
    updateCylinderCameraReadouts();return true;
}
function cameraKeyDown(event){
    if(!['w','a','s','d','q','e','r','f'].includes(event.key.toLowerCase()))return;
    if(!sceneEnabled||exportState.active||$('render-mode').value!=='cylinder'||!$('cyl-inside').checked||event.ctrlKey||event.metaKey||event.altKey||event.target?.closest?.('input,select,textarea,button,[contenteditable="true"]'))return;
    event.preventDefault();cameraKeys.add(event.key.toLowerCase());
}
document.addEventListener('keydown',cameraKeyDown);
document.addEventListener('keyup',event=>{if(cameraKeys.delete(event.key.toLowerCase()))window.derelictSaveSettings?.();});
window.addEventListener('blur',()=>{cameraKeys.clear();window.derelictSaveSettings?.();});
document.addEventListener('visibilitychange',()=>{if(document.hidden){cameraKeys.clear();window.derelictSaveSettings?.();}});
const cylinderOrbit={time:0,angle:0,speed:0};
function cylinderOrbitAt(seconds){return cylinderOrbit.angle+(seconds-cylinderOrbit.time)*cylinderOrbit.speed*Math.PI/180;}
function editCylinderOrbit(speed){
    cylinderOrbit.angle=cylinderOrbitAt(music.currentTime);cylinderOrbit.time=music.currentTime;cylinderOrbit.speed=speed;
}
// Interior orbit is relative to the rotating cylinder, anchored to source time.
const cylinderInsideOrbit={time:0,angle:0,speed:0};
function cylinderInsideOrbitAt(seconds){return cylinderInsideOrbit.angle+(seconds-cylinderInsideOrbit.time)*cylinderInsideOrbit.speed*Math.PI/180;}
function editCylinderInsideOrbit(speed=settings['cyl-inside-orbit-speed']){
    cylinderInsideOrbit.angle=cylinderInsideOrbitAt(music.currentTime);
    cylinderInsideOrbit.time=music.currentTime;
    cylinderInsideOrbit.speed=$('cyl-inside-orbit').checked?speed:0;
    $('cyl-inside-orbit-speed').disabled=!$('cyl-inside-orbit').checked;
}
$('cyl-inside-orbit').onchange=()=>editCylinderInsideOrbit();
editCylinderInsideOrbit();
function ramaHabitatMetrics(){
    // A true capsule fits within the unchanged cylindrical outer hull. For very
    // short/wide hulls, reduce the internal radius to leave a short straight barrel.
    return {radius:CYLINDER.radius/CYLINDER.metersPerUnit,barrelHalf:(CYLINDER.length*.5-CYLINDER.radius)/CYLINDER.metersPerUnit};
}
function ramaColumnLayout(column){
    const columns=settings['cyl-rama-columns'],base=Math.floor(columns/3),extra=columns%3;
    const first=base+(extra>0?1:0),second=base+(extra>1?1:0);
    const sector=column<first?0:column<first+second?1:2;
    const start=sector===0?0:sector===1?first:first+second;
    const count=sector===0?first:sector===1?second:base;
    return {angle:(sector+(column-start+.5)/count)*Math.PI*2/3,halfAngle:Math.PI/(3*count)};
}
function ramaHazeExtinction(){return settings['cyl-rama-haze']*.18*CYLINDER.metersPerUnit/1000;}
// Reference molecular scattering coefficients per meter, converted to render units.
function ramaRayleighScattering(){return [5.802e-6,13.558e-6,33.1e-6].map(beta=>beta*CYLINDER.metersPerUnit*settings['cyl-rama-rayleigh']);}
function ramaBlockMetrics(){
    const {radius,barrelHalf}=ramaHabitatMetrics();
    const halfAngle=Math.PI/(3*Math.ceil(settings['cyl-rama-columns']/3));
    const axialPitch=2*barrelHalf/settings['cyl-rama-rings'];
    const gap=Math.min(2*radius*Math.sin(halfAngle),axialPitch)*settings['cyl-rama-trench'];
    // Parallel facing side planes keep the circumferential alley exactly as
    // wide as the axial alley, even when neighboring buildings differ in height.
    const heightLimit=Math.max(0,radius-gap/(2*Math.sin(halfAngle))-radius*.02);
    return {gap,halfAngle,axialWidth:axialPitch-gap,heightLimit};
}
function ramaCityMetrics(){
    const {radius,barrelHalf}=ramaHabitatMetrics(),blocks=ramaBlockMetrics();
    const halfAngle=ramaColumnLayout(0).halfAngle;
    const deckRadius=radius-Math.max(Math.min(settings['cyl-rama-height']/CYLINDER.metersPerUnit,radius*.95),radius*.00001);
    const cityRadius=Math.min(.11,deckRadius*.14);
    const pitchX=2*radius*Math.tan(halfAngle),pitchY=2*barrelHalf/settings['cyl-rama-rings'];
    const widthX=2*(radius*Math.sin(halfAngle)-blocks.gap*.5)/Math.cos(halfAngle);
    const widthY=pitchY-blocks.gap;
    const columns=2*Math.floor(cityRadius/pitchX)+1,rows=2*Math.floor(cityRadius/pitchY)+1;
    return {pitchX,pitchY,widthX,widthY,columns,rows,cityRadius,deckRadius,vertexCount:3*columns*rows*4*36};
}
function cylinderRotateVector(vector,seconds){
    const angles=cylinderAnglesAt(seconds),x=angles[0]+.30,y=angles[1]+.35,z=angles[2]-.28;
    const a=[vector[0],Math.cos(x)*vector[1]-Math.sin(x)*vector[2],Math.sin(x)*vector[1]+Math.cos(x)*vector[2]];
    const b=[Math.cos(y)*a[0]+Math.sin(y)*a[2],a[1],-Math.sin(y)*a[0]+Math.cos(y)*a[2]];
    return [Math.cos(z)*b[0]-Math.sin(z)*b[1],Math.sin(z)*b[0]+Math.cos(z)*b[1],b[2]];
}
function cylinderCameraAt(seconds){
    if($('cyl-inside').checked){
        const near=.0001,basis=insideCameraBasis();
        const target=[settings['cyl-x'],settings['cyl-y'],settings['cyl-z']];
        const angle=cylinderInsideOrbitAt(seconds),c=Math.cos(angle),s=Math.sin(angle);
        // Apply local Y orbit to the complete camera frame before mesh rotation.
        const attached=vector=>cylinderRotateVector([c*vector[0]+s*vector[2],vector[1],-s*vector[0]+c*vector[2]],seconds);
        const localEye=attached(insideCamera.position.map(v=>v/CYLINDER.metersPerUnit));
        return {eye:target.map((value,i)=>value+localEye[i]),
            right:attached(basis.right),up:attached(basis.up),
            back:attached(basis.back),target,inside:true,near,focalScale:settings['cyl-camera-zoom']/Math.tan(settings['cyl-camera-fov']*Math.PI/360)};
    }
    const angle=cylinderOrbitAt(seconds),c=Math.cos(angle),s=Math.sin(angle);
    const target=[settings['cyl-x'],settings['cyl-y'],settings['cyl-z']];
    const offset=[-target[0],-target[1],7-target[2]];
    // Orbit about the translated cylinder while retaining the original framing offset.
    return {eye:[target[0]+c*offset[0]+s*offset[2],0,target[2]-s*offset[0]+c*offset[2]],
        right:[c,0,-s],up:[0,1,0],back:[s,0,c],target,inside:false,near:.1,focalScale:2.4*settings['cyl-camera-zoom']};
}
function updateCylinderBackground(){$('cyl-stars-controls').hidden=$('cyl-background').value!=='stars';}
$('cyl-background').onchange=updateCylinderBackground;
updateCylinderBackground();
// Anchor rotation edits to the current timeline orientation, including zero speed.
const cylinderRotation={time:0,angles:[0,0,0],speed:6,axes:[true,true,false]};
function cylinderAnglesAt(seconds){
    return cylinderRotation.angles.map((angle,i)=>angle+(cylinderRotation.axes[i]?(seconds-cylinderRotation.time)*cylinderRotation.speed*Math.PI/180:0));
}
function editCylinderRotation(speed=cylinderRotation.speed){
    const time=music.currentTime;
    cylinderRotation.angles=cylinderAnglesAt(time);cylinderRotation.time=time;
    cylinderRotation.speed=speed;
    cylinderRotation.axes=['x','y','z'].map(axis=>$('cyl-axis-'+axis).checked);
}
for(const axis of ['x','y','z'])$('cyl-axis-'+axis).onchange=()=>editCylinderRotation();
const renderModes={
    spectrum:{label:'Spectrum tunnel',description:'Neon spectrum tunnel with flowing arc chips or cylinder skyscrapers'},
    cylinder:{label:'Outside Rama',description:'Outside Rama: a three-dimensional cylinder with eight surface shading styles'},
    'inside-rama':{label:'Inside Rama',description:'Inside Rama: free camera within the cylinder'}
};
function updateRenderMode(){
    const cylinder=$('render-mode').value==='cylinder';
    $('spectrum-tabs').hidden=cylinder;$('spectrum-controls').hidden=cylinder;
    $('cylinder-controls').hidden=!cylinder;
    const mode=cylinder&&$('cyl-inside').checked?'inside-rama':$('render-mode').value;
    canvas.setAttribute('aria-label',renderModes[mode].description);
    $('reset').title='Reset '+renderModes[mode].label+' controls';
}
function updateCylinderStyle(){
    const style=+$('cyl-style').value;
    const mesh=style===0||style===6;
    const inside=$('cyl-inside').checked,unlit=inside&&!mesh&&style!==9;
    $('cyl-rama-controls').hidden=style!==9||!inside;
    if(inside)clampInsideCamera();
    $('cyl-columns-control').hidden=!mesh;$('cyl-rings-control').hidden=!mesh;
    $('cyl-flow-control').hidden=style===1||style===3||style===7||style===8||style===9;
    $('cyl-outline-controls').hidden=style!==8||inside;
    $('cyl-glow-control').hidden=style===8||unlit;
    $('cyl-reflectivity-control').hidden=(style!==1&&style!==7)||unlit;
    $('cyl-whiteness-control').hidden=(style!==1&&style!==7)||unlit;
    $('cyl-roughness-control').hidden=style!==7||unlit;
    updateCylinderCameraReadouts();
}
function updateCylinderCameraReadouts(){
    $('cyl-camera-position').textContent=insideCamera.position.map((v,i)=>'XYZ'[i]+': '+(v/1000).toFixed(3)+' km').join(' · ');
}
function updateCylinderCameraMode(){
    $('cyl-inside-controls').hidden=!$('cyl-inside').checked;
    $('cyl-orbit-control').hidden=$('cyl-inside').checked;
    updateCylinderStyle();updateCylinderCameraReadouts();
}
$('cyl-inside').onchange=updateCylinderCameraMode;
$('cyl-style').onchange=updateCylinderStyle;
updateCylinderStyle();
$('render-mode').onchange=updateRenderMode;
updateRenderMode();
updateCylinderCameraMode();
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
$('reset').onclick = () => {
    if($('render-mode').value==='cylinder'){
        cameraKeys.clear();Object.assign(insideCamera,{position:[0,0,0],forward:[0,1,0],up:[0,0,1]});
        $('cyl-rama-reference-grid').checked=false;
        $('cyl-inside-orbit').checked=false;editCylinderInsideOrbit();
        $('cyl-inside').checked=false;updateCylinderCameraMode();
        $('cyl-style').value='0';updateCylinderStyle();
        $('cyl-background').value='none';updateCylinderBackground();
        for(const key of Object.keys(defaults).filter(key=>key.startsWith('cyl-'))){$(key).value=settingToControl(key,defaults[key]);$(key).oninput();}
        for(const axis of ['x','y','z'])$('cyl-axis-'+axis).checked=axis!=='z';
        Object.assign(cylinderOrbit,{time:0,angle:0,speed:defaults['cyl-orbit']});
        Object.assign(cylinderInsideOrbit,{time:0,angle:0,speed:0});
        Object.assign(cylinderRotation,{time:0,angles:[0,0,0],speed:defaults['cyl-speed'],axes:[true,true,false]});
        return;
    }
    $('raster').checked = false; $('raster').onchange();
    $('outer-rim').checked = true; $('palette').value = '0';
    $('geometry').value = 'chips'; $('geometry').onchange();
    $('spire-style').value = '0'; $('flow-mode').value = 'inward'; $('flow-mode').onchange();
    $('echoes').value = '3';
    $('torsion').checked = false; $('torsion').onchange();
    $('laser-color').value = 'palette';
    $('beat-mode').value = 'pulse'; $('beat-mode').onchange();
    for (const key of Object.keys(defaults).filter(key=>!key.startsWith('cyl-'))) { $(key).value = settingToControl(key,defaults[key]); $(key).oninput(); }
};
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

// The cached log-frequency FFT is indexed by the audio element's actual time.
// Frequency runs around the rim. Older spectra shrink inward toward the center.
let spectrum = null;
let samples = null;
const MAX_BANDS=96, ROWS=40;
// Fixed, smoothed per-band calibration avoids automatic-gain pumping while seeking.
// The 90th percentile represents a band's typical loud passages, not one peak.
function calibrateBands(source, data) {
    if(!source || !data) return null;
    const levels=new Float32Array(source.bands);
    for(let band=0;band<source.bands;band++) {
        const histogram=new Uint32Array(256);
        for(let frame=0;frame<source.frames;frame++) histogram[data[frame*source.bands+band]]++;
        let count=0,value=0;
        while(value<255 && (count+=histogram[value])<source.frames*.90) value++;
        levels[band]=value;
    }
    return Float32Array.from(levels,(_,band)=>{
        let sum=0,weight=0;
        for(let offset=-3;offset<=3;offset++) {
            const i=Math.max(0,Math.min(source.bands-1,band+offset)),w=4-Math.abs(offset);
            sum+=levels[i]*w;weight+=w;
        }
        return Math.max(56,sum/weight);
    });
}
let bandLevels=calibrateBands(spectrum,samples);
function magnitudeAt(seconds, frequency) {
    if (!samples || seconds<0 || seconds>=spectrum.frames/spectrum.fps) return 0;
    const frame=seconds*spectrum.fps;
    const first=Math.floor(frame), next=Math.min(first+1,spectrum.frames-1), blend=frame-first;
    const band=frequency*(spectrum.bands-1), lo=Math.floor(band), hi=Math.min(lo+1,spectrum.bands-1), f=band-lo;
    const read = row => samples[row*spectrum.bands+lo]*(1-f)+samples[row*spectrum.bands+hi]*f;
    // Suppress the encoded FFT noise floor. Digital silence produces no chips.
    const level=(read(first)*(1-blend)+read(next)*blend)/255;
    const original=Math.max(0,(level-.24)/.76)**2.2;
    const reference=bandLevels[lo]*(1-f)+bandLevels[hi]*f;
    const balanced=Math.max(0,(level*255-12)/(reference-12))**1.5*.52;
    return Math.min(1, (original*(1-settings.equalization)+balanced*settings.equalization)*settings.gain);
}
// Integrate the whole frequency interval of a display band instead of dropping
// frequencies when the user chooses a small number of bands.
function magnitudeForBand(seconds,band,count){
    const points=Math.max(1,Math.ceil((spectrum?.bands||96)/count));
    let sum=0;
    for(let i=0;i<points;i++){
        const f=(band+(i+.5)/points)/count;
        const value=magnitudeAt(seconds,f);sum+=value*value;
    }
    return Math.sqrt(sum/points);
}
// Each instance stores angle, depth coordinate, amplitude, frequency, and age.
// In sweep modes a longitudinal spoke is one full spectrum at one moment.
function buildHistory(seconds, data, mode='inward') {
    const bands=settings['eq-bands'];
    const step=settings.history/(ROWS-1),newest=Math.floor(seconds/step);
    const sweep=mode==='sweep'||mode==='reverse-sweep';
    let offset=0;
    for(let row=0;row<ROWS;row++) {
        const sampled=(newest-row)*step;
        const age=(seconds-sampled)/settings.history;
        for(let band=0;band<bands;band++) {
            const frequency=band/(bands-1);
            const angle=sweep ? Math.PI/2+(mode==='sweep'?-1:1)*age*Math.PI*2 : Math.PI/2-band/bands*Math.PI*2;
            const radial=sweep ? Math.sqrt(1-.96*frequency) : Math.sqrt(Math.max(0,mode==='outward'?Math.min(1,age):1-age));
            data[offset++]=angle;data[offset++]=radial;
            data[offset++]=magnitudeForBand(sampled,band,bands);data[offset++]=frequency;data[offset++]=age;
        }
    }
}
function readLowEnd(source) {
    const { bands, frames, fps, samples } = source;
    const bass = new Float32Array(frames);
    const attacks = new Float32Array(frames);
    const onsets = new Float32Array(frames);
    const power = Float32Array.from({ length: 256 }, (_, value) => 10 ** ((value / 255 * 58 - 67) / 10));
    const weights = new Float32Array(bands);
    let totalWeight = 0;
    for (let band = 0; band < bands; band++) {
        const position = band / (bands - 1);
        const frequency = 32 * (10000 / 32) ** position;
        // Leave room for the FFT band's width at the 200 Hz cutoff.
        if (frequency < 42 || frequency > 185) continue;
        const emphasis = frequency < 114 ? 1 : 0.19;
        weights[band] = emphasis * 10 ** (-0.9 * position);
        totalWeight += emphasis;
    }

    for (let frame = 0; frame < frames; frame++) {
        let energy = 0;
        for (let band = 0; band < bands; band++) {
            if (weights[band]) energy += power[samples[frame * bands + band]] * weights[band];
        }
        bass[frame] = Math.sqrt(energy / Math.max(1, totalWeight));
        if (frame >= 5) {
            const previous = (bass[frame - 2] + bass[frame - 3] + bass[frame - 4] + bass[frame - 5]) / 4;
            attacks[frame] = Math.max(0, bass[frame] - 1.17 * previous);
        }
    }

    for (let frame = 5; frame < frames - 1; frame++) {
        const attack = attacks[frame];
        if (bass[frame] >= 0.040 && attack >= 0.017
            && attack > attacks[frame - 1] && attack >= attacks[frame + 1]) onsets[frame] = attack;
    }
    return { frames, fps, onsets };
}

// Actual bass attacks drive all aberrations; no free-running BPM oscillator.
function createBeatEffects(low) {
    const hits=[];
    for(let frame=5;frame<low.frames-1;frame++) {
        const attack=low.onsets[frame];
        if(attack<=.021) continue;
        const hit={time:frame/low.fps-.022,strength:Math.min(1,((attack-.021)/.065)**.77)};
        const previous=hits.at(-1);
        if(!previous || hit.time-previous.time>=.14) hits.push(hit);
        else if(hit.strength>previous.strength) hits[hits.length-1]=hit;
    }
    return seconds => {
        let lo=0,hi=hits.length;
        while(lo<hi){const mid=(lo+hi)>>1;if(hits[mid].time<=seconds)lo=mid+1;else hi=mid;}
        if(!lo) return {pulse:0,wave:0,radius:0,id:0,age:0,strength:0};
        const hit=hits[lo-1],age=seconds-hit.time;
        const attack=Math.min(1,age/.035),release=Math.max(0,1-age/.32);
        return {pulse:hit.strength*attack*attack*(3-2*attack)*release**2,
            wave:hit.strength*Math.max(0,1-age/.65)**1.5,
            radius:Math.max(0,1-age/.65),id:lo,age,strength:hit.strength};
    };
}
let beatAt = samples ? createBeatEffects(readLowEnd({...spectrum,samples})) : () => ({pulse:0,wave:0,radius:0,id:0,age:0,strength:0});
// Shared by chips, skyscrapers and rim, so glow and edge echoes inherit the palette.
function laserLane(beatId,seconds,flow,stream=0){
    const sweep=flow==='sweep'||flow==='reverse-sweep';
    const count=angularSlots(flow);
    let hash=Math.imul(beatId+1,0x45d9f3b);hash=Math.imul(hash^(hash>>>16),0x45d9f3b);hash=(hash^(hash>>>16))>>>0;
    let stride=[5,7,11][(hash>>>9)%3];
    const gcd=(a,b)=>{while(b){const next=a%b;a=b;b=next;}return a;};
    while(gcd(stride,count)!==1)stride++;
    const index=(hash+stream*stride)%count;
    const step=settings.history/(ROWS-1);
    const phase=sweep?(seconds/step-Math.floor(seconds/step))/(ROWS-1):0;
    const direction=flow==='reverse-sweep'?1:-1;
    return {angle:Math.PI/2+direction*((index+.5)/count+phase)*Math.PI*2,frequency:index/count};
}
const MAX_LASERS=12;
function buildLaserBursts(beat,seconds,flow,impact,target){
    target.fill(0);
    if(!beat.id || impact<=0 || beat.age>.9) return 0;
    const count=Math.min(MAX_LASERS,angularSlots(flow),Math.ceil(impact*6));
    for(let i=0;i<count;i++){
        const lane=laserLane(beat.id,seconds,flow,i);
        let randomSeed=Math.imul(beat.id+1,0x9e3779b1)^Math.imul(i+11,0x85ebca6b);
        randomSeed=Math.imul(randomSeed^(randomSeed>>>16),0x7feb352d);
        const random=((randomSeed^(randomSeed>>>15))>>>0)/4294967296;
        const delay=i===0?0:(i%4)*.014;
        const lifetime=.48+random*.32+(i%3)*.045;
        const age=beat.age-delay,progress=Math.max(0,Math.min(1,age/lifetime));
        const strength=age<0?0:beat.strength*(1-progress)**.65*Math.min(1,age/.012);
        const k=i*4;
        target[k]=lane.angle;target[k+1]=lane.frequency;
        target[k+2]=(1-progress)**1.45;target[k+3]=strength*impact;
    }
    return count;
}
// A regular polygon with circumradius one; side normals start at the top.
// The same mapping is used by geometry, glow, aberrations, and alley lasers.
const shapeSource = `
uniform int polygonSides;
float shapeRadius(float angle){
    if(polygonSides<3)return 1.;
    float halfAngle=3.14159265359/float(polygonSides);
    float local=mod(angle-1.57079632679+halfAngle,2.*halfAngle)-halfAngle;
    return cos(halfAngle)/cos(local);
}
vec2 shapePoint(float angle){return vec2(cos(angle),sin(angle))*shapeRadius(angle);}
float shapeMetric(vec2 p){float radius=length(p);if(radius<.000001)return 0.;return radius/shapeRadius(atan(p.y,p.x));}
float shapeNormal(float angle){
    if(polygonSides<3)return angle;
    float halfAngle=3.14159265359/float(polygonSides);
    return angle-(mod(angle-1.57079632679+halfAngle,2.*halfAngle)-halfAngle);
}
`;
const paletteSource = `
uniform int palette;
vec3 hue(float h){return clamp(abs(fract(h+vec3(0.,2./3.,1./3.))*6.-3.)-1.,0.,1.);}
vec3 paletteColor(float f){
    f=clamp(f,0.,1.);
    if(palette==1){
        vec3 low=mix(vec3(.19,.34,.32),vec3(.44,.36,.25),smoothstep(0.,.55,f));
        return mix(low,vec3(.39,.25,.34),smoothstep(.45,1.,f));
    }
    if(palette==2) return mix(vec3(.18,.009,.019),vec3(.62,.07,.09),f);
    if(palette==3) return mix(vec3(.018,.035,.14),vec3(.09,.29,.62),f);
    if(palette==4) return mix(vec3(.48,.035,.065),vec3(.045,.16,.48),smoothstep(.15,.85,f));
    if(palette==5) return mix(vec3(.12,.13,.15),vec3(.40,.42,.45),f);
    if(palette==6) return mix(vec3(.34,.37,.41),vec3(.76,.80,.86),f);
    if(palette==7) return mix(vec3(.70,.74,.80),vec3(1.),f);
    if(palette==8) return mix(vec3(.46,.38,.29),vec3(1.,.90,.73),f);
    if(palette==9) return mix(vec3(.68,.02,.075),vec3(1.,.18,.25),f);
    if(palette==10) return mix(vec3(.035,.18,.76),vec3(.20,.60,1.),f);
    if(palette==11) return mix(vec3(.015,.28,.055),vec3(.25,1.,.38),f);
    if(palette==12) return mix(vec3(.36,.12,.008),vec3(1.,.64,.08),f);
    return mix(vec3(.02),hue(.32+f*.66),.98);
}`;
const discFragment = `#version 300 es
precision highp float;
precision highp int;
${shapeSource}
in vec2 uv;
uniform vec2 resolution;
uniform float size;
${paletteSource}
layout(location=0) out vec4 color;
layout(location=1) out vec4 occupied;
void main() {
    vec2 p=(uv-.5)*resolution/(min(resolution.x,resolution.y)*.34*size);
    float r=shapeMetric(p),a=atan(p.y,p.x);
    float pixel=1./(min(resolution.x,resolution.y)*.34*size);
    float edge=1.-smoothstep(pixel*.6,pixel*2.2,abs(r-1.));
    float halo=exp(-abs(r-1.)*95.)*.18;
    vec3 neon=palette==0?mix(vec3(.08,.68,1.),vec3(.55,.12,1.),.5+.5*sin(a+.7)):paletteColor(fract(a/6.283185+.5));
    // A flat black interior; only the perimeter emits light.
    color=vec4(neon*(edge+halo),1.);
    occupied=vec4(0.);
}`;
const chipVertex = `#version 300 es
precision highp float;
precision highp int;
${shapeSource}
layout(location=0) in vec2 local;
layout(location=2) in vec4 instance;
layout(location=3) in float historyAge;
uniform vec2 resolution;
uniform float size,thickness,twist,time,wave,waveRadius,beatId,angularHalfWidth,depthStep;
uniform int motionMode;
out vec2 chipUV;
flat out float energy,frequency,radius,age;
void main() {
    float a=instance.x,r=instance.y,e=instance.z;
    float fusion=smoothstep(1.,2.,thickness);
    float halfWidth=min((.004+e*.010)*sqrt(max(0.,r)),.0048/max(.15,r))*min(thickness,1.);
    float discrete=min(.992,r)+local.y*halfWidth;
    // Exact Voronoi boundaries in age-space close radial gaps at every radius.
    float cellHalfAge=.5*depthStep;
    float inner=sqrt(max(0.,r*r-cellHalfAge));
    float outer=sqrt(min(1.,r*r+cellHalfAge));
    float radial=mix(discrete,mix(inner,outer,local.y*.5+.5),fusion);
    float angle=a+local.x*angularHalfWidth*mix(.78,1.015,fusion);
    // Deform each vertex, keeping the rim anchored and twisting deeper radii.
    angle+=twist*4.*pow(max(0.,1.-radial),1.45)*(1.+.08*sin(time*.45));
    // A traveling, damped compression displaces the mesh itself. No light ring.
    float distanceFromFront=radial-waveRadius;
    float packet=exp(-pow(distanceFromFront/.105,2.))*wave;
    float anchor=smoothstep(.07,.20,radial)*(1.-smoothstep(.92,1.,radial));
    radial+=sin(distanceFromFront*43.)*packet*.075*anchor;
    angle+=cos(distanceFromFront*34.)*packet*.075*anchor*(.7+.3*sin(a*3.+beatId));
    vec2 position=shapePoint(angle)*radial;
    vec2 scale=vec2(min(resolution.x,resolution.y))/resolution*.68*size;
    gl_Position=vec4(position*scale,0.,1.);
    chipUV=local;energy=e;frequency=instance.w;radius=r;age=historyAge;
}`;
const chipFragment = `#version 300 es
precision highp float;
precision highp int;
in vec2 chipUV;
flat in float energy,frequency,radius,age;
uniform int motionMode;
uniform float thickness;
layout(location=0) out vec4 color;
layout(location=1) out vec4 occupied;
${paletteSource}
void main(){
    if(energy<.004 || radius<=0. || age>=1.) discard;
    vec2 distanceToEdge=1.-abs(chipUV);
    vec2 aa=max(fwidth(chipUV),vec2(.001));
    float coverage=smoothstep(0.,aa.x,distanceToEdge.x)*smoothstep(0.,aa.y,distanceToEdge.y);
    float fusion=smoothstep(1.,2.,thickness);
    coverage=mix(coverage,1.,fusion);
    float border=(1.-smoothstep(.06,.30,min(distanceToEdge.x,distanceToEdge.y)))*(1.-fusion);
    float lifecycle=motionMode==0?pow(clamp(radius,0.,1.),.32)*(1.-smoothstep(.965,1.,age)):
        smoothstep(0.,.045,age)*(1.-smoothstep(motionMode==1?.82:.55,1.,age));
    float fade=lifecycle*smoothstep(.004,.09,energy);
    vec3 neon=paletteColor(frequency);
    vec3 c=neon*(.18+fusion*.55+border*.85)*(.35+energy*.9)+vec3(.10)*border*energy;
    color=vec4(c,coverage*fade);
    occupied=vec4(vec3(1.),coverage);
}`;
const spireVertex=`#version 300 es
precision highp float;
precision highp int;
${shapeSource}
layout(location=0) in vec3 local;
layout(location=1) in vec2 faceUV;
layout(location=2) in vec4 instance;
layout(location=3) in float historyAge;
uniform vec2 resolution;
uniform float size,thickness,twist,time,wave,waveRadius,beatId,spireHeight,angularHalfWidth,depthStep;
uniform int motionMode,spireStyle;
out vec3 world;
out vec2 surfaceUV;
flat out float energy,frequency,depthFade;
void main(){
    float r=instance.y,e=instance.z;
    float progress=clamp(1.-r*r,0.,1.);
    float age=clamp(historyAge,0.,1.);
    // History travels down the cylinder; perspective draws it into the center.
    float depth=9.*progress/(1.025-progress);
    float depthHalf=min(.35,.065/(1.025-progress));
    float wallRadius=.985;
    float projectedRadius=4./(4.+depth);
    float delta=projectedRadius-waveRadius;
    float packet=exp(-pow(delta/.105,2.))*wave;
    float angle=instance.x+twist*4.*pow(progress,1.45)*(1.+.08*sin(time*.45));
    angle+=packet*.065*cos(delta*34.)*(.7+.3*sin(instance.x*3.+beatId));
    float normalAngle=shapeNormal(angle);
    vec3 radial=vec3(cos(normalAngle),sin(normalAngle),0.);
    vec3 tangent=vec3(-sin(normalAngle),cos(normalAngle),0.);
    // Straight cuboids grow radially inward from the cylinder's inner wall.
    float growth=smoothstep(0.,.055,age)*min(.86,e*spireHeight*.72);
    growth*=1.+packet*.2*sin(delta*43.);
    vec3 shaped=local;
    if(spireStyle==1) shaped.xz*=mix(1.,.10,local.y);
    if(spireStyle==4){shaped.xz*=mix(1.,.16,local.y);shaped.x+=local.y*.62;shaped.z+=local.y*.35;}
    float width=angularHalfWidth*.75*mix(.65,1.,min(thickness,2.)/2.);
    vec3 wall=vec3(shapePoint(angle)*wallRadius,0.);
    if(polygonSides>=3){
        float halfSide=sin(3.14159265359/float(polygonSides))*wallRadius;
        width=min(width,halfSide*.92);
        float lateral=clamp(dot(wall,tangent),-halfSide+width,halfSide-width);
        wall=radial*dot(wall,radial)+tangent*lateral;
    }
    world=wall-radial*shaped.y*growth+tangent*shaped.x*width;
    world.z=-depth+shaped.z*depthHalf;
    float cameraDepth=4.-world.z;
    vec2 scale=vec2(min(resolution.x,resolution.y))/resolution*.68*size;
    gl_Position=vec4(world.xy*scale*4.,1.00020002*cameraDepth-.2000200,cameraDepth);
    surfaceUV=faceUV;energy=e;frequency=instance.w;
    depthFade=motionMode==0?pow(max(0.,1.-age),.28)*(1.-smoothstep(.965,1.,age)):
        smoothstep(0.,.045,age)*(1.-smoothstep(motionMode==1?.82:.55,1.,age));
    if(motionMode>=2)depthFade*=.70+.30*projectedRadius;
}`;
const spireFragment=`#version 300 es
precision highp float;
precision highp int;
in vec3 world;
in vec2 surfaceUV;
flat in float energy,frequency,depthFade;
uniform float spireHeight;
uniform int spireStyle;
layout(location=0) out vec4 color;
layout(location=1) out vec4 occupied;
${paletteSource}
void main(){
    if(energy<.004 || depthFade<.001 || spireHeight<=0.) discard;
    vec3 normal=normalize(cross(dFdx(world),dFdy(world)));
    vec3 view=normalize(vec3(0,0,4.)-world);
    if(dot(normal,view)<0.) normal=-normal;
    float lighting=.14+.55*max(dot(normal,normalize(vec3(-.5,.7,1.))),0.);
    vec2 distances=(1.-abs(surfaceUV))/max(fwidth(surfaceUV),vec2(.001));
    float edge=1.-smoothstep(.55,1.55,min(distances.x,distances.y));
    vec3 neon=paletteColor(frequency);
    vec3 c=neon*(lighting*.42+edge*(.65+energy*.5));
    if(spireStyle==5){
        vec2 panel=surfaceUV*.5+.5;
        vec2 tile=fract(panel*vec2(4.,14.));
        float window=smoothstep(.12,.24,tile.x)*(1.-smoothstep(.72,.86,tile.x))*
            smoothstep(.12,.24,tile.y)*(1.-smoothstep(.65,.82,tile.y));
        float occupied=step(.35,fract(sin(dot(floor(panel*vec2(4.,14.)),vec2(12.9,78.2))+frequency*93.)*43758.5));
        c=neon*(.035+edge*.8+window*occupied*(.45+energy*.75));
    }
    // Fade the opaque faces and their glowing outlines over the full tunnel depth.
    color=vec4(c*depthFade*smoothstep(.004,.09,energy),1.);
    occupied=vec4(1.);
}`;
const screenVertex=`#version 300 es
precision highp float;
precision highp int;
out vec2 uv;
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);uv=p;gl_Position=vec4(p*2.-1.,0,1);}`;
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
const laserFragment=`#version 300 es
precision highp float;
precision highp int;
${shapeSource}
in vec2 uv;
uniform sampler2D occupancy;
uniform vec2 resolution;
uniform float size,twist,time,beatId;
uniform bool laserTowers,laserWhite;
uniform int burstCount;
uniform vec4 bursts[12];
out vec4 color;
${paletteSource}
float hash(float x){return fract(sin(x*127.1+beatId*63.7)*43758.5453);}
float noise(float x,float seed){float i=floor(x),f=fract(x);return mix(hash(i+seed),hash(i+1.+seed),f*f*(3.-2.*f));}
float openAlley(vec2 q){
    vec2 px=1.2/resolution;
    float solid=texture(occupancy,q).r;
    solid=max(solid,texture(occupancy,q+vec2(px.x,0)).r);
    solid=max(solid,texture(occupancy,q-vec2(px.x,0)).r);
    solid=max(solid,texture(occupancy,q+vec2(0,px.y)).r);
    solid=max(solid,texture(occupancy,q-vec2(0,px.y)).r);
    return 1.-smoothstep(.02,.30,solid);
}
void main(){
    float scale=min(resolution.x,resolution.y)*.34*size;
    vec2 p=(uv-.5)*resolution/scale;
    float r=shapeMetric(p),a=atan(p.y,p.x);
    if(r>1.025 || r<.004){color=vec4(0,0,0,1);return;}
    float passage=openAlley(uv);
    if(passage<.001){color=vec4(0,0,0,1);return;}
    float progress=max(0.,1.-r);
    if(laserTowers){float depth=max(0.,4.*(.985/max(r,.001)-1.));progress=clamp(1.025*depth/(9.+depth),0.,1.);}
    float torsion=twist*4.*pow(progress,1.45)*(1.+.08*sin(time*.45));
    float mouth=(1.-smoothstep(1.,1.025,r))*smoothstep(.004,.022,r);
    vec3 emission=vec3(0.);
    for(int i=0;i<12;i++){
        if(i>=burstCount) break;
        vec4 burst=bursts[i];
        if(burst.w<.001) continue;
        float seed=float(i)*157.+29.;
        float path=burst.x+torsion;
        float distance=atan(sin(a-path),cos(a-path));
        if(abs(distance)>.075) continue;
        float grain=noise(r*165.+time*33.,seed);
        float jitter=(noise(r*83.-time*21.,seed+300.)-.5)*.009;
        jitter+=sin(r*245.+time*97.+seed)*.0015;
        float coreWidth=max(.0017,.80/(scale*max(r,.02)))*(.65+grain*.85);
        float core=exp(-pow((distance-jitter)/coreWidth,2.));
        float branch=(noise(r*59.+time*15.,seed+600.)-.5)*.013;
        float filament=exp(-pow((distance-jitter-branch)/(coreWidth*.55),2.))*.6;
        float corona=exp(-pow((distance-jitter)/(coreWidth*3.2),2.))*.55;
        float spark=exp(-pow((r-burst.z)/(.010+.027*burst.z),2.));
        float tail=step(burst.z,r)*exp(-(r-burst.z)/(.18+.07*grain));
        float fragments=.28+.95*noise(r*350.-time*64.,seed+900.);
        float flicker=.65+.65*hash(floor(time*55.)+seed+1200.);
        float sparks=step(.96,hash(floor(r*420.)+floor(time*47.)*31.+seed));
        float longitudinal=(spark*2.2+tail)*fragments*flicker;
        vec3 neon=laserWhite?vec3(1.):paletteColor(burst.y);
        // Preserve palette hue but give the emission enough energy to drive bloom.
        if(!laserWhite)neon/=max(.25,max(neon.r,max(neon.g,neon.b)));
        vec3 hot=laserWhite?vec3(1.):mix(neon,vec3(1.),.42);
        emission+=(neon*(core+filament+corona)+hot*core*(spark+sparks*.8))*
            longitudinal*burst.w*4.*mouth*passage;
    }
    color=vec4(emission,1.);
}`;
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
${window.derelictStarsSource}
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
    const environmentUniforms=['cameraEye','cameraRight','cameraUp','cameraBack','starCenter','starsEnabled','starDistance','starDensity','starBrightness','starColoration','starGlow','cameraInside','cameraNear','cameraFocalScale'];
    const disc=program(screenVertex,discFragment,['resolution','size','palette','polygonSides']);
    const chip=program(chipVertex,chipFragment,['resolution','size','thickness','twist','time','wave','waveRadius','beatId','palette','motionMode','angularHalfWidth','depthStep','polygonSides']);
    const spire=program(spireVertex,spireFragment,['resolution','size','thickness','twist','time','wave','waveRadius','beatId','spireHeight','palette','motionMode','spireStyle','angularHalfWidth','depthStep','polygonSides']);
    const blur=program(screenVertex,blurFragment,['image','stepSize','extract']);
    const composite=program(screenVertex,compositeFragment,['scene','bloom','laserScene','laserGlow','laserActive','glow','resolution','size','pulse','beatId','pulseScale','echoSpacing','echoes','extraEffects','signalFront','signalStrength','rasterEnabled','rasterDensity','polygonSides','cylinderMode','cylinderMask','blackSilhouette','outlineBrightness','interiorOpaque','highPrecision',...environmentUniforms]);
    const laser=program(screenVertex,laserFragment,['occupancy','resolution','size','twist','time','beatId','laserTowers','laserWhite','burstCount','bursts[0]','palette','polygonSides']);
    const cylinder=program(window.derelictCylinderSources.vertex,window.derelictCylinderSources.fragment,['resolution','time','rotation','objectSize','radius','height','position','flow','grid','style','surfaceRoughness','reflectivity','chromeWhiteness','ramaGrid','ramaCityGrid','ramaCityTile','ramaBuildingCoverage','ramaHull','ramaGeometry','ramaReflectivity','ramaDiffusion','ramaLight','ramaAlleyGlow','ramaEdgeGlow','ramaSpikeGlow','ramaReferenceGrid','ramaHazeExtinction','ramaRayleigh','ramaAirDiffusion','ramaCloudNoise','ramaCloudSparsity','ramaCloudOpacity',...environmentUniforms]);
    // Cached mipmapped 3D noise: cloud density costs texture reads, not repeated
    // procedural hash evaluation at every ray step. No external texture assets.
    const cloudNoiseTexture=gl.createTexture(),noiseSize=64,cloudNoiseData=new Uint8Array(noiseSize**3);
    let cloudNoiseState=0x6d2b79f5;
    for(let i=0;i<cloudNoiseData.length;i++){
        cloudNoiseState^=cloudNoiseState<<13;cloudNoiseState^=cloudNoiseState>>>17;cloudNoiseState^=cloudNoiseState<<5;
        cloudNoiseData[i]=cloudNoiseState>>>24;
    }
    gl.activeTexture(gl.TEXTURE0+5);gl.bindTexture(gl.TEXTURE_3D,cloudNoiseTexture);
    gl.texImage3D(gl.TEXTURE_3D,0,gl.R8,noiseSize,noiseSize,noiseSize,0,gl.RED,gl.UNSIGNED_BYTE,cloudNoiseData);
    for(const axis of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T,gl.TEXTURE_WRAP_R])gl.texParameteri(gl.TEXTURE_3D,axis,gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.generateMipmap(gl.TEXTURE_3D);
    const laserBursts=new Float32Array(MAX_LASERS*4);
    function buffer(attribute,data,size,divisor=0,usage=gl.STATIC_DRAW) {
        const b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,data,usage);
        gl.enableVertexAttribArray(attribute);gl.vertexAttribPointer(attribute,size,gl.FLOAT,false,0,0);gl.vertexAttribDivisor(attribute,divisor);return b;
    }
    const chipVAO=gl.createVertexArray();gl.bindVertexArray(chipVAO);
    const local=[];
    // Subdivided strips keep each chip a curved arc rather than a straight bar.
    for(let segment=0;segment<8;segment++) {
        const a=-1+segment/4,b=a+.25;
        local.push(a,-1,b,-1,a,1,a,1,b,-1,b,1);
    }
    buffer(0,new Float32Array(local),2);
    const historyData=new Float32Array(ROWS*MAX_BANDS*5);
    const instanceBuffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,instanceBuffer);gl.bufferData(gl.ARRAY_BUFFER,historyData,gl.DYNAMIC_DRAW);
    function bindInstances(){
        gl.bindBuffer(gl.ARRAY_BUFFER,instanceBuffer);
        gl.enableVertexAttribArray(2);gl.vertexAttribPointer(2,4,gl.FLOAT,false,20,0);gl.vertexAttribDivisor(2,1);
        gl.enableVertexAttribArray(3);gl.vertexAttribPointer(3,1,gl.FLOAT,false,20,16);gl.vertexAttribDivisor(3,1);
    }
    bindInstances();
    function makeArchitecture(style){
        const vao=gl.createVertexArray();gl.bindVertexArray(vao);
        const box=[],boxUV=[];
        function cuboid(cx,cz,halfX,halfZ,bottom,top){
            const x0=cx-halfX,x1=cx+halfX,z0=cz-halfZ,z1=cz+halfZ;
            const faces=[
                [[x0,bottom,z0],[x1,bottom,z0],[x1,top,z0],[x0,top,z0]],
                [[x1,bottom,z1],[x0,bottom,z1],[x0,top,z1],[x1,top,z1]],
                [[x0,bottom,z1],[x0,bottom,z0],[x0,top,z0],[x0,top,z1]],
                [[x1,bottom,z0],[x1,bottom,z1],[x1,top,z1],[x1,top,z0]],
                [[x0,top,z0],[x1,top,z0],[x1,top,z1],[x0,top,z1]],
                [[x0,bottom,z1],[x1,bottom,z1],[x1,bottom,z0],[x0,bottom,z0]]
            ];
            const square=[[-1,-1],[1,-1],[1,1],[-1,1]];
            for(const face of faces)for(const i of [0,1,2,0,2,3]){box.push(...face[i]);boxUV.push(...square[i]);}
        }
        if(style==2)for(let level=0;level<4;level++)cuboid(0,0,1-level*.21,1-level*.18,level*.25,(level+1)*.25);
        else if(style==3){cuboid(0,0,1,1,0,.5);cuboid(-.53,0,.23,.5,.5,1);cuboid(.53,0,.23,.5,.5,.9);}
        else cuboid(0,0,1,1,0,1);
        buffer(0,new Float32Array(box),3);buffer(1,new Float32Array(boxUV),2);bindInstances();
        return {vao,count:box.length/3};
    }
    const architectures=Array.from({length:6},(_,i)=>makeArchitecture(i));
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
    function geometry(program,vao,width,height) {
        gl.useProgram(program.p);gl.bindVertexArray(vao);gl.uniform2f(program.u.resolution,width,height);gl.uniform1f(program.u.size,settings.size);gl.uniform1i(program.u.palette,+$('palette').value);gl.uniform1i(program.u.polygonSides,polygonSideCount());
    }
    let frames=0,fpsStart=performance.now();
    canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();showError('Graphics context lost. Reload the page to restore the visualizer.');});
    const maxDimension=Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE),gl.getParameter(gl.MAX_RENDERBUFFER_SIZE),...gl.getParameter(gl.MAX_VIEWPORT_DIMS));
    function drawSpectrum(seconds,width,height,beat,flow){
        const motionMode=['inward','outward','sweep','reverse-sweep'].indexOf(flow);
        const sweep=motionMode>=2,bands=settings['eq-bands'];
        buildHistory(seconds,historyData,flow);
        gl.bindBuffer(gl.ARRAY_BUFFER,instanceBuffer);gl.bufferSubData(gl.ARRAY_BUFFER,0,historyData.subarray(0,ROWS*bands*5));
        if($('outer-rim').checked){geometry(disc,screenVAO,width,height);gl.drawArrays(gl.TRIANGLES,0,3);}
        const towers=$('geometry').value==='spires';
        const surface=towers?spire:chip;
        if(towers){gl.clear(gl.DEPTH_BUFFER_BIT);gl.enable(gl.DEPTH_TEST);gl.disable(gl.BLEND);}
        else {gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);}
        const style=+$('spire-style').value,architecture=architectures[style];
        geometry(surface,towers?architecture.vao:chipVAO,width,height);
        gl.uniform1i(surface.u.motionMode,motionMode);
        gl.uniform1f(surface.u.angularHalfWidth,Math.PI/(sweep?ROWS-1:bands));
        gl.uniform1f(surface.u.depthStep,sweep?.96/(bands-1):1/(ROWS-1));
        gl.uniform1f(surface.u.thickness,settings.thickness);gl.uniform1f(surface.u.twist,$('torsion').checked?settings.twist:0);gl.uniform1f(surface.u.time,seconds);
        gl.uniform1f(surface.u.wave,0.);gl.uniform1f(surface.u.waveRadius,beat.radius);gl.uniform1f(surface.u.beatId,beat.id);
        if(towers){gl.uniform1f(spire.u.spireHeight,settings['spire-height']);gl.uniform1i(spire.u.spireStyle,style);}
        gl.drawArraysInstanced(gl.TRIANGLES,0,towers?architecture.count:48,ROWS*bands);
    }
    function cylinderEnvironment(program,seconds){
        const camera=cylinderCameraAt(seconds),u=program.u;
        gl.uniform3fv(u.cameraEye,camera.eye);gl.uniform3fv(u.cameraRight,camera.right);
        gl.uniform3fv(u.cameraUp,camera.up);gl.uniform3fv(u.cameraBack,camera.back);
        gl.uniform3fv(u.starCenter,camera.target);
        gl.uniform1i(u.cameraInside,camera.inside?1:0);gl.uniform1f(u.cameraNear,camera.near);
        gl.uniform1f(u.cameraFocalScale,camera.focalScale);
        gl.uniform1i(u.starsEnabled,$('cyl-background').value==='stars'?1:0);
        gl.uniform1f(u.starDistance,settings['cyl-star-distance']);gl.uniform1f(u.starDensity,settings['cyl-star-density']);
        gl.uniform1f(u.starBrightness,settings['cyl-star-brightness']);gl.uniform1f(u.starColoration,settings['cyl-star-coloration']);
        gl.uniform1f(u.starGlow,settings['cyl-star-glow']);
    }
    function drawCylinder(seconds,width,height){
        gl.useProgram(cylinder.p);gl.bindVertexArray(screenVAO);
        cylinderEnvironment(cylinder,seconds);
        gl.uniform2f(cylinder.u.resolution,width,height);gl.uniform1f(cylinder.u.time,seconds);
        gl.uniform3fv(cylinder.u.rotation,cylinderAnglesAt(seconds));
        gl.uniform1f(cylinder.u.objectSize,1);
        gl.uniform1f(cylinder.u.radius,CYLINDER.radius/CYLINDER.metersPerUnit);gl.uniform1f(cylinder.u.height,CYLINDER.length/CYLINDER.metersPerUnit);
        gl.uniform3f(cylinder.u.position,settings['cyl-x'],settings['cyl-y'],settings['cyl-z']);
        gl.uniform1f(cylinder.u.flow,settings['cyl-flow']);
        const style=+$('cyl-style').value;gl.uniform1i(cylinder.u.style,style);
        gl.uniform2f(cylinder.u.grid,settings['cyl-columns'],settings['cyl-rings']);
        gl.uniform1f(cylinder.u.surfaceRoughness,settings['cyl-roughness']);
        gl.uniform1f(cylinder.u.reflectivity,settings['cyl-reflectivity']);
        gl.uniform1f(cylinder.u.chromeWhiteness,settings['cyl-whiteness']);
        gl.uniform2f(cylinder.u.ramaGrid,settings['cyl-rama-columns'],settings['cyl-rama-rings']);
        gl.uniform1f(cylinder.u.ramaBuildingCoverage,settings['cyl-rama-building-coverage']);
        const habitat=ramaHabitatMetrics();gl.uniform2f(cylinder.u.ramaHull,habitat.radius,habitat.barrelHalf);
        const blocks=ramaBlockMetrics();
        const cities=ramaCityMetrics();
        gl.uniform2f(cylinder.u.ramaCityGrid,cities.columns,cities.rows);
        gl.uniform4f(cylinder.u.ramaCityTile,cities.pitchX,cities.pitchY,cities.widthX,cities.widthY);
        gl.uniform4f(cylinder.u.ramaGeometry,blocks.gap,blocks.heightLimit,settings['cyl-rama-height']/CYLINDER.metersPerUnit,settings['cyl-rama-height-variation']);
        gl.uniform1f(cylinder.u.ramaReflectivity,settings['cyl-rama-reflectivity']);
        gl.uniform1f(cylinder.u.ramaDiffusion,settings['cyl-rama-diffusion']);
        gl.uniform1i(cylinder.u.ramaReferenceGrid,$('cyl-rama-reference-grid').checked?1:0);
        gl.uniform1f(cylinder.u.ramaLight,settings['cyl-rama-light']);
        gl.uniform1f(cylinder.u.ramaAlleyGlow,settings['cyl-rama-alley-glow']);
        gl.uniform1f(cylinder.u.ramaEdgeGlow,settings['cyl-rama-edge-glow']);
        gl.uniform1f(cylinder.u.ramaSpikeGlow,settings['cyl-rama-spike-glow']);
        gl.uniform1f(cylinder.u.ramaHazeExtinction,ramaHazeExtinction());
        gl.uniform3f(cylinder.u.ramaRayleigh,...ramaRayleighScattering());
        gl.uniform1f(cylinder.u.ramaAirDiffusion,settings['cyl-rama-air-diffusion']);
        gl.uniform1f(cylinder.u.ramaCloudSparsity,settings['cyl-rama-cloud-sparsity']);
        gl.uniform1f(cylinder.u.ramaCloudOpacity,settings['cyl-rama-cloud-opacity']);
        gl.activeTexture(gl.TEXTURE0+5);gl.bindTexture(gl.TEXTURE_3D,cloudNoiseTexture);gl.uniform1i(cylinder.u.ramaCloudNoise,5);
        // Transparent styles show both sides; solid materials occlude the far wall.
        if(style===0||style===6){gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE);}
        else {gl.clear(gl.DEPTH_BUFFER_BIT);gl.enable(gl.DEPTH_TEST);gl.disable(gl.BLEND);}
        const rama=style===9&&$('cyl-inside').checked;
        gl.drawArrays(gl.TRIANGLES,0,rama?window.derelictCylinderSources.ramaVertexCount+
            settings['cyl-rama-columns']*settings['cyl-rama-rings']*36+window.derelictCylinderSources.ramaLightVertexCount+window.derelictCylinderSources.ramaIslandVertexCount+cities.vertexCount+window.derelictCylinderSources.ramaSpikeVertexCount:window.derelictCylinderSources.vertexCount);
    }
    const sceneDrawers={spectrum:drawSpectrum,cylinder:drawCylinder};
    function renderSceneFrame(seconds,width,height,output=null) {
        if(!Number.isFinite(seconds)||width<1||height<1||width>maxDimension||height>maxDimension) throw new Error('Requested export dimensions exceed this graphics device’s limit.');
        if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
        if(!sceneEnabled){
            gl.bindFramebuffer(gl.FRAMEBUFFER,output);gl.viewport(0,0,width,height);
            gl.disable(gl.BLEND);gl.clearColor(0,0,0,1);gl.clear(gl.COLOR_BUFFER_BIT);return;
        }
        const highPrecision=configureTargets(width,height);
        const floating=$('render-mode').value==='cylinder';
        const silhouette=floating&&$('cyl-style').value==='8'&&!$('cyl-inside').checked;
        const interiorOpaque=floating&&$('cyl-inside').checked&&!['0','6','9'].includes($('cyl-style').value);
        const beat=floating?{pulse:0,wave:0,radius:0,id:0}:beatAt(seconds),effect=floating?'off':$('beat-mode').value;
        const impact=effect==='off'?0:settings.impact;
        const distortion=effect==='pulse'?0:beat.pulse*impact;
        const flow=$('flow-mode').value;
        gl.bindFramebuffer(gl.FRAMEBUFFER,scene.fbo);gl.viewport(0,0,width,height);
        gl.disable(gl.DEPTH_TEST);gl.disable(gl.BLEND);gl.clearColor(0,0,0,1);gl.clear(gl.COLOR_BUFFER_BIT);
        sceneDrawers[$('render-mode').value](seconds,width,height,beat,flow);
        gl.disable(gl.BLEND);
        gl.disable(gl.DEPTH_TEST);gl.bindVertexArray(screenVAO);gl.useProgram(blur.p);gl.uniform1i(blur.u.image,0);
        gl.bindFramebuffer(gl.FRAMEBUFFER,ping.fbo);gl.viewport(0,0,ping.width,ping.height);
        const diffusion=settings['cyl-outline-diffusion']*Math.min(width,height)/1080;
        bindTexture(silhouette?scene.maskTexture:scene.texture,0);
        gl.uniform2f(blur.u.stepSize,silhouette?diffusion/width:2/width,0);
        gl.uniform1i(blur.u.extract,silhouette?0:1);gl.drawArrays(gl.TRIANGLES,0,3);
        gl.bindFramebuffer(gl.FRAMEBUFFER,pong.fbo);bindTexture(ping.texture,0);
        gl.uniform2f(blur.u.stepSize,0,silhouette?diffusion/height:1/ping.height);gl.uniform1i(blur.u.extract,0);gl.drawArrays(gl.TRIANGLES,0,3);
        const burstCount=effect==='laser'?buildLaserBursts(beat,seconds,flow,impact,laserBursts):0;
        const laserActive=burstCount>0&&laserBursts.some((v,i)=>i%4===3&&v>.001);
        if(laserActive){
            const towers=$('geometry').value==='spires';
            gl.bindFramebuffer(gl.FRAMEBUFFER,laserScene.fbo);gl.viewport(0,0,laserScene.width,laserScene.height);gl.useProgram(laser.p);
            bindTexture(scene.maskTexture,0);gl.uniform1i(laser.u.occupancy,0);
            gl.uniform2f(laser.u.resolution,width,height);gl.uniform1f(laser.u.size,settings.size);
            gl.uniform1f(laser.u.twist,$('torsion').checked?settings.twist:0);gl.uniform1f(laser.u.time,seconds);gl.uniform1f(laser.u.beatId,beat.id);
            gl.uniform1i(laser.u.laserTowers,towers?1:0);gl.uniform1i(laser.u.laserWhite,$('laser-color').value==='white'?1:0);
            gl.uniform1i(laser.u.polygonSides,polygonSideCount());gl.uniform1i(laser.u.palette,+$('palette').value);gl.uniform1i(laser.u.burstCount,burstCount);gl.uniform4fv(laser.u['bursts[0]'],laserBursts);
            gl.drawArrays(gl.TRIANGLES,0,3);
            // Broad, dedicated bloom: laser light can spill onto nearby structures.
            gl.useProgram(blur.p);gl.uniform1i(blur.u.image,0);gl.uniform1i(blur.u.extract,0);
            gl.bindFramebuffer(gl.FRAMEBUFFER,laserPing.fbo);gl.viewport(0,0,laserPing.width,laserPing.height);bindTexture(laserScene.texture,0);
            gl.uniform2f(blur.u.stepSize,4/laserScene.width,0);gl.drawArrays(gl.TRIANGLES,0,3);
            gl.bindFramebuffer(gl.FRAMEBUFFER,laserPong.fbo);bindTexture(laserPing.texture,0);
            gl.uniform2f(blur.u.stepSize,0,2/laserPing.height);gl.drawArrays(gl.TRIANGLES,0,3);
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER,output);gl.viewport(0,0,width,height);gl.useProgram(composite.p);
        gl.uniform1i(composite.u.highPrecision,highPrecision?1:0);
        bindTexture(scene.texture,0);bindTexture(pong.texture,1);gl.uniform1i(composite.u.scene,0);gl.uniform1i(composite.u.bloom,1);gl.uniform1f(composite.u.glow,floating?settings['cyl-glow']:settings.glow);
        gl.uniform1i(composite.u.cylinderMode,floating?1:0);
        gl.uniform1i(composite.u.blackSilhouette,silhouette?1:0);
        gl.uniform1i(composite.u.interiorOpaque,interiorOpaque?1:0);
        gl.uniform1f(composite.u.outlineBrightness,settings['cyl-outline-brightness']);
        // Always bind the mask, including Spectrum frames. The transition pass
        // uses unit 2 too; retaining its outgoing texture here would sample the
        // same image we are writing and leave Spectrum's outgoing frame stale.
        bindTexture(scene.maskTexture,2);gl.uniform1i(composite.u.cylinderMask,2);
        if(floating)cylinderEnvironment(composite,seconds);
        gl.uniform1i(composite.u.polygonSides,polygonSideCount());
        gl.uniform2f(composite.u.resolution,width,height);gl.uniform1f(composite.u.size,settings.size);
        bindTexture(laserScene.texture,3);bindTexture(laserPong.texture,4);
        gl.uniform1i(composite.u.laserScene,3);gl.uniform1i(composite.u.laserGlow,4);gl.uniform1i(composite.u.laserActive,laserActive?1:0);
        gl.uniform1f(composite.u.signalFront,Math.pow(beat.radius,1.65));
        gl.uniform1f(composite.u.signalStrength,Math.sqrt(beat.wave)*impact);
        gl.uniform1f(composite.u.pulse,distortion);gl.uniform1f(composite.u.beatId,beat.id);
        gl.uniform1f(composite.u.pulseScale,effect==='pulse'?1+(.32/.92)*beat.pulse*impact:1);
        gl.uniform3f(composite.u.extraEffects,effect==='vortex'?1:0,effect==='tears'?1:0,effect==='prism'?1:0);
        gl.uniform1i(composite.u.rasterEnabled,$('raster').checked?1:0);gl.uniform1f(composite.u.rasterDensity,settings['raster-density']);
        gl.uniform1i(composite.u.echoes,+$('echoes').value);gl.uniform1f(composite.u.echoSpacing,settings['echo-spacing']);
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
