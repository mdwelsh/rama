import type { RenderServices, SceneRenderer, Program, Beat, SceneFrame } from '../types.js';
import { sceneFrame } from '../types.js';
import { screenVertex } from '../shared/shaders.js';
import { discFragment, chipVertex, chipFragment, spireVertex, spireFragment, laserFragment } from './shaders.js';
export function createSpectrumRenderer(services: RenderServices): SceneRenderer {
const {gl,program,screenVAO,settings,$,bindTexture}=services;
const {ROWS,MAX_BANDS,MAX_LASERS,buildHistory,buildLaserBursts,beatAt}=services.spectrum;
const polygonSideCount=()=>settings.sides===33?0:settings.sides;
const buffers: (WebGLBuffer|null)[]=[];
    const disc=program(screenVertex,discFragment,['resolution','size','palette','invertPalette','polygonSides']);
    const chip=program(chipVertex,chipFragment,['resolution','size','thickness','twist','time','wave','waveRadius','beatId','palette','invertPalette','motionMode','angularHalfWidth','depthStep','polygonSides']);
    const spire=program(spireVertex,spireFragment,['resolution','size','thickness','twist','time','wave','waveRadius','beatId','spireHeight','palette','invertPalette','motionMode','spireStyle','angularHalfWidth','depthStep','polygonSides']);
    const laser=program(screenVertex,laserFragment,['occupancy','resolution','size','twist','time','beatId','laserTowers','laserWhite','burstCount','bursts[0]','palette','invertPalette','polygonSides']);
const laserBursts=new Float32Array(MAX_LASERS*4);
    function buffer(attribute: number,data: Float32Array,size: number,divisor=0,usage: number=gl.STATIC_DRAW) {
        const b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,data,usage);
        gl.enableVertexAttribArray(attribute);gl.vertexAttribPointer(attribute,size,gl.FLOAT,false,0,0);gl.vertexAttribDivisor(attribute,divisor);buffers.push(b);return b;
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
    function makeArchitecture(style: number){
        const vao=gl.createVertexArray();gl.bindVertexArray(vao);
        const box: number[]=[],boxUV: number[]=[];
        function cuboid(cx: number,cz: number,halfX: number,halfZ: number,bottom: number,top: number){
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
    function setPalette(program: Program) {
        gl.uniform1i(program.u.palette,+$('palette').value);
        gl.uniform1i(program.u.invertPalette,$('spectrum-invert-palette')?.checked?1:0);
    }
    function geometry(program: Program,vao: WebGLVertexArrayObject|null,width: number,height: number) {
        gl.useProgram(program.p);gl.bindVertexArray(vao);gl.uniform2f(program.u.resolution,width,height);gl.uniform1f(program.u.size,settings.size);setPalette(program);gl.uniform1i(program.u.polygonSides,polygonSideCount());
    }
    function drawSpectrum(seconds: number,width: number,height: number,beat: Beat,flow: string){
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

function frame(time:number):SceneFrame {const effect=String($('beat-mode').value);return sceneFrame({writesMask:true,cylinderMode:false,beat:beatAt(time),effect,impact:effect==='off'?0:settings.impact,flow:String($('flow-mode').value),size:settings.size,glow:settings.glow,sides:polygonSideCount(),echoes:Number($('echoes').value),echoSpacing:settings['echo-spacing'],raster:$('raster').checked,rasterDensity:settings['raster-density']});}
function drawLasers(seconds:number,width:number,height:number,frame:SceneFrame,occupancy:WebGLTexture):boolean {
 const {beat,flow,impact,effect}=frame;
 const burstCount=effect==='laser'?buildLaserBursts(beat,seconds,flow,impact,laserBursts):0;
 if(!burstCount||!laserBursts.some((v,i)=>i%4===3&&v>.001))return false;
            const towers=$('geometry').value==='spires';
            gl.useProgram(laser.p);
            bindTexture(occupancy,0);gl.uniform1i(laser.u.occupancy,0);
            gl.uniform2f(laser.u.resolution,width,height);gl.uniform1f(laser.u.size,settings.size);
            gl.uniform1f(laser.u.twist,$('torsion').checked?settings.twist:0);gl.uniform1f(laser.u.time,seconds);gl.uniform1f(laser.u.beatId,beat.id);
            gl.uniform1i(laser.u.laserTowers,towers?1:0);gl.uniform1i(laser.u.laserWhite,$('laser-color').value==='white'?1:0);
            gl.uniform1i(laser.u.polygonSides,polygonSideCount());setPalette(laser);gl.uniform1i(laser.u.burstCount,burstCount);gl.uniform4fv(laser.u['bursts[0]'],laserBursts);
            gl.drawArrays(gl.TRIANGLES,0,3);

return true;
}
return {frame,draw:(time,width,height,frame)=>drawSpectrum(time,width,height,frame.beat,frame.flow),drawLasers,
 dispose(){for(const buffer of buffers)gl.deleteBuffer(buffer);gl.deleteBuffer(instanceBuffer);gl.deleteVertexArray(chipVAO);for(const item of architectures)gl.deleteVertexArray(item.vao);for(const item of [disc,chip,spire,laser])gl.deleteProgram(item.p);}};
}
