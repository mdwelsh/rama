import type { RenderServices, SceneRenderer, Program } from '../types.js';
import { sceneFrame } from '../types.js';
import { screenVertex } from './shaders.js';
import { cylinderSources } from './cylinder-shaders.js';
export const environmentUniforms=['cameraEye','cameraRight','cameraUp','cameraBack','starCenter','starsEnabled','starDistance','starDensity','starBrightness','starColoration','starGlow','cameraInside','cameraNear','cameraFocalScale'];
export function createCylinderRenderer(services: RenderServices, inside: boolean): SceneRenderer {
const {gl,program,screenVAO,settings,$}=services;
const {cylinderCameraAt,cylinderAnglesAt,CYLINDER,ramaHabitatMetrics,ramaBlockMetrics,ramaCityMetrics,ramaHazeExtinction,ramaRayleighScattering}=services.cylinder;
    const cylinder=program(cylinderSources.vertex,cylinderSources.fragment,['resolution','time','rotation','objectSize','radius','height','position','flow','grid','style','surfaceRoughness','reflectivity','chromeWhiteness','ramaGrid','ramaCityGrid','ramaCityTile','ramaBuildingCoverage','ramaHull','ramaGeometry','ramaReflectivity','ramaDiffusion','ramaLight','ramaAlleyGlow','ramaEdgeGlow','ramaSpikeGlow','ramaReferenceGrid','ramaHazeExtinction','ramaRayleigh','ramaAirDiffusion','ramaCloudNoise','ramaCloudSparsity','ramaCloudOpacity',...environmentUniforms]);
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
    function cylinderEnvironment(program: Program,seconds: number){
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
    function drawCylinder(seconds: number,width: number,height: number){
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
        gl.uniform3fv(cylinder.u.ramaRayleigh,ramaRayleighScattering());
        gl.uniform1f(cylinder.u.ramaAirDiffusion,settings['cyl-rama-air-diffusion']);
        gl.uniform1f(cylinder.u.ramaCloudSparsity,settings['cyl-rama-cloud-sparsity']);
        gl.uniform1f(cylinder.u.ramaCloudOpacity,settings['cyl-rama-cloud-opacity']);
        gl.activeTexture(gl.TEXTURE0+5);gl.bindTexture(gl.TEXTURE_3D,cloudNoiseTexture);gl.uniform1i(cylinder.u.ramaCloudNoise,5);
        // Transparent styles show both sides; solid materials occlude the far wall.
        if(style===0||style===6){gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE);}
        else {gl.clear(gl.DEPTH_BUFFER_BIT);gl.enable(gl.DEPTH_TEST);gl.disable(gl.BLEND);}
        const rama=style===9&&$('cyl-inside').checked;
        gl.drawArrays(gl.TRIANGLES,0,rama?cylinderSources.ramaVertexCount+
            settings['cyl-rama-columns']*settings['cyl-rama-rings']*36+cylinderSources.ramaLightVertexCount+cylinderSources.ramaIslandVertexCount+cities.vertexCount+cylinderSources.ramaSpikeVertexCount:cylinderSources.vertexCount);
    }

return {frame:()=>sceneFrame({writesMask:true,silhouette:!inside&&$('cyl-style').value==='8',interiorOpaque:inside&&!['0','6','9'].includes(String($('cyl-style').value)),glow:settings['cyl-glow'],outlineBrightness:settings['cyl-outline-brightness'],outlineDiffusion:settings['cyl-outline-diffusion']}),
 draw:drawCylinder,environment:cylinderEnvironment,dispose(){gl.deleteTexture(cloudNoiseTexture);gl.deleteProgram(cylinder.p);}};
}
