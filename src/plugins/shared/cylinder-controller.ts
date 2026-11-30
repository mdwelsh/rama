import type { PluginState } from '../../shared/project.js';
import type { ControllerHost } from '../types.js';
export function createCylinderController(host: ControllerHost) {
const {settings,$,music,canvas,exportState,controlReadout}=host;
// Render in 10 km units for stable depth/lighting math; saved camera positions are meters.
const CYLINDER={radius:10000,length:50000,metersPerUnit:10000};
const insideCamera={position:[0,0,0],forward:[0,1,0],up:[0,0,1]};
const cameraKeys=new Set<string>();
const dot3=(a: number[],b: number[])=>a.reduce((sum,v,i)=>sum+v*b[i],0);
const cross3=(a: number[],b: number[])=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit3=(v: number[])=>{const length=Math.hypot(...v);return v.map(x=>x/length);};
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
function restoreInsideCamera(value: PluginState["camera"],legacy: Record<string, number>={} ){
    const vector=(v: unknown): v is number[]=>Array.isArray(v)&&v.length===3&&v.every(x=>typeof x==='number'&&Number.isFinite(x)&&Math.abs(x)<=1e8);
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
function rotateInsideCamera(axis: number[],angle: number){
    const c=Math.cos(angle),s=Math.sin(angle),v=insideCamera.forward;
    const cross=cross3(axis,v),dot=dot3(axis,v);
    insideCamera.forward=unit3(v.map((x,i)=>x*c+cross[i]*s+axis[i]*dot*(1-c)));
    insideCamera.up=insideCameraBasis().up;
}
function stepInsideCamera(seconds: number){
    if(!host.isSceneEnabled()||exportState.active||$('render-mode').value!=='cylinder'||!$('cyl-inside').checked){cameraKeys.clear();return false;}
    const turn=(cameraKeys.has('a')?1:0)-(cameraKeys.has('d')?1:0);
    const roll=(cameraKeys.has('e')?1:0)-(cameraKeys.has('q')?1:0);
    const radialMove=(cameraKeys.has('r')?1:0)-(cameraKeys.has('f')?1:0);
    const move=(cameraKeys.has('w')?1:0)-(cameraKeys.has('s')?1:0);
    if(!turn&&!roll&&!radialMove&&!move)return false;
    if(roll){
        settings['cyl-camera-roll']=((settings['cyl-camera-roll']+roll*45*seconds)%360+360)%360;
        $('cyl-camera-roll').value=settings['cyl-camera-roll'];
        (document.querySelector('output[for="cyl-camera-roll"]') as HTMLOutputElement).value=controlReadout('cyl-camera-roll');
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
function cameraKeyDown(event: KeyboardEvent){
    if(!['w','a','s','d','q','e','r','f'].includes(event.key.toLowerCase()))return;
    if(!host.isSceneEnabled()||exportState.active||$('render-mode').value!=='cylinder'||!$('cyl-inside').checked||event.ctrlKey||event.metaKey||event.altKey||(event.target as Element | null)?.closest?.('input,select,textarea,button,[contenteditable="true"]'))return;
    event.preventDefault();cameraKeys.add(event.key.toLowerCase());
}
document.addEventListener('keydown',cameraKeyDown);
document.addEventListener('keyup',event=>{if(cameraKeys.delete(event.key.toLowerCase()))host.notify();});
window.addEventListener('blur',()=>{cameraKeys.clear();host.notify();});
document.addEventListener('visibilitychange',()=>{if(document.hidden){cameraKeys.clear();host.notify();}});
const cylinderOrbit={time:0,angle:0,speed:0};
function cylinderOrbitAt(seconds: number){return cylinderOrbit.angle+(seconds-cylinderOrbit.time)*cylinderOrbit.speed*Math.PI/180;}
function editCylinderOrbit(speed: number){
    cylinderOrbit.angle=cylinderOrbitAt(music.currentTime);cylinderOrbit.time=music.currentTime;cylinderOrbit.speed=speed;
}
// Interior orbit is relative to the rotating cylinder, anchored to source time.
const cylinderInsideOrbit={time:0,angle:0,speed:0};
function cylinderInsideOrbitAt(seconds: number){return cylinderInsideOrbit.angle+(seconds-cylinderInsideOrbit.time)*cylinderInsideOrbit.speed*Math.PI/180;}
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
function ramaColumnLayout(column: number){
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
function cylinderRotateVector(vector: number[],seconds: number){
    const angles=cylinderAnglesAt(seconds),x=angles[0]+.30,y=angles[1]+.35,z=angles[2]-.28;
    const a=[vector[0],Math.cos(x)*vector[1]-Math.sin(x)*vector[2],Math.sin(x)*vector[1]+Math.cos(x)*vector[2]];
    const b=[Math.cos(y)*a[0]+Math.sin(y)*a[2],a[1],-Math.sin(y)*a[0]+Math.cos(y)*a[2]];
    return [Math.cos(z)*b[0]-Math.sin(z)*b[1],Math.sin(z)*b[0]+Math.cos(z)*b[1],b[2]];
}
function cylinderCameraAt(seconds: number){
    if($('cyl-inside').checked){
        const near=.0001,basis=insideCameraBasis();
        const target=[settings['cyl-x'],settings['cyl-y'],settings['cyl-z']];
        const angle=cylinderInsideOrbitAt(seconds),c=Math.cos(angle),s=Math.sin(angle);
        // Apply local Y orbit to the complete camera frame before mesh rotation.
        const attached=(vector: number[])=>cylinderRotateVector([c*vector[0]+s*vector[2],vector[1],-s*vector[0]+c*vector[2]],seconds);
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
function cylinderAnglesAt(seconds: number){
    return cylinderRotation.angles.map((angle,i)=>angle+(cylinderRotation.axes[i]?(seconds-cylinderRotation.time)*cylinderRotation.speed*Math.PI/180:0));
}
function editCylinderRotation(speed=cylinderRotation.speed){
    const time=music.currentTime;
    cylinderRotation.angles=cylinderAnglesAt(time);cylinderRotation.time=time;
    cylinderRotation.speed=speed;
    cylinderRotation.axes=['x','y','z'].map(axis=>$('cyl-axis-'+axis).checked);
}
for(const axis of ['x','y','z'])$('cyl-axis-'+axis).onchange=()=>editCylinderRotation();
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


updateCylinderCameraMode();

return {CYLINDER,insideCamera,cameraKeys,dot3,cross3,unit3,clampInsideCamera,restoreInsideCamera,insideCameraBasis,rotateInsideCamera,stepInsideCamera,cameraKeyDown,cylinderOrbit,cylinderOrbitAt,editCylinderOrbit,cylinderInsideOrbit,cylinderInsideOrbitAt,editCylinderInsideOrbit,ramaHabitatMetrics,ramaColumnLayout,ramaHazeExtinction,ramaRayleighScattering,ramaBlockMetrics,ramaCityMetrics,cylinderRotateVector,cylinderCameraAt,updateCylinderBackground,cylinderRotation,cylinderAnglesAt,editCylinderRotation,updateCylinderStyle,updateCylinderCameraReadouts,updateCylinderCameraMode};
}
