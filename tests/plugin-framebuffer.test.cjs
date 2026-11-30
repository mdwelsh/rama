'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const source=fs.readFileSync(require('node:path').join(__dirname,'../visualizer.js'),'utf8');
const body=source.slice(source.indexOf('    function renderSceneFrame('),source.indexOf('    let transitionTargets='));
function fixture(){
  const sceneFbo={name:'scene',buffers:[0,1]},makeTarget=name=>({fbo:{name,buffers:[0]},texture:{},width:320,height:180});
  const calls=[];let fbo=null,program=null;
  const gl=new Proxy({FRAMEBUFFER:'framebuffer',COLOR_ATTACHMENT0:0,COLOR_ATTACHMENT1:1,
    bindFramebuffer(_target,value){fbo=value;},
    drawBuffers(buffers){assert.ok(fbo);fbo.buffers=[...buffers];},
    clear(){calls.push({clear:fbo?.name,buffers:[...(fbo?.buffers??[0])]});},
    useProgram(value){program=value;},
    drawArrays(){
      const enabled=fbo?.buffers??[0];
      assert.ok(enabled.every(index=>program.outputs.includes(index)),'Active draw buffers with missing fragment shader outputs');
      calls.push({draw:program.name,buffers:[...enabled]});
    },
  },{get(target,key){return key in target?target[key]:(()=>{});}});
  const defaultFrame={cylinderMode:true,silhouette:false,interiorOpaque:false,writesMask:false,beat:{pulse:0,wave:0,radius:0,id:0},effect:'off',impact:0,flow:'inward',size:1,glow:0,sides:0,outlineBrightness:0,outlineDiffusion:4,echoes:1,echoSpacing:1,raster:false,rasterDensity:360};
  const context=vm.createContext({gl,maxDimension:4096,canvas:{width:320,height:180},sceneEnabled:true,activePluginId:'color',sceneRenderers:new Map(),
    scene:{...makeTarget('scene'),fbo:sceneFbo,maskTexture:{}},ping:makeTarget('ping'),pong:makeTarget('pong'),laserScene:makeTarget('lasers'),laserPing:makeTarget('laserPing'),laserPong:makeTarget('laserPong'),
    configureTargets:()=>false,screenVAO:{},bindTexture(){},
    blur:{p:{name:'blur',outputs:[0]},u:{}},composite:{p:{name:'composite',outputs:[0]},u:{}},
  });
  for(const [name,mask] of [['color',false],['occupancy',true]])context.sceneRenderers.set(name,{
    frame:()=>({...defaultFrame,writesMask:mask}),
    draw(){gl.useProgram({name,outputs:mask?[0,1]:[0]});gl.drawArrays();},
  });
  vm.runInContext(body,context);
  return {calls,draw(name,output=null){context.activePluginId=name;context.output=output;vm.runInContext('renderSceneFrame(1,320,180,output)',context);}};
}

test('color-only plugins render into the shared scene target without a missing-output WebGL error',()=>{
  const f=fixture();f.draw('color');
  assert.deepEqual(f.calls.find(call=>call.draw==='color').buffers,[0]);
  assert.deepEqual(f.calls.find(call=>call.clear==='scene').buffers,[0,1]);
});

test('switching between color and occupancy plugins resets both mask and draw-buffer state, including transition targets',()=>{
  const f=fixture(),transition={name:'transition',buffers:[0]};
  f.draw('occupancy');f.draw('color',transition);f.draw('occupancy',transition);f.draw('color');
  assert.deepEqual(f.calls.filter(call=>['color','occupancy'].includes(call.draw)).map(call=>call.buffers),[[0,1],[0],[0,1],[0]]);
  assert.equal(f.calls.filter(call=>call.clear==='scene'&&call.buffers.length===2).length,4);
});
