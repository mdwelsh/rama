'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(require('node:path').join(__dirname,'../visualizer.js'),'utf8');
const compositor=source.slice(source.indexOf('    let transitionTargets='),source.indexOf('    function renderPreview'));
function fixture(){
  const events=[],allocations=[];let plan,scene='editor',next=0,fail=false;
  const context={exportState:{active:true},maxDimension:4096,
    prepareSceneFrame(time,exporting){events.push(['resolve',time,exporting]);return plan;},
    renderSceneFrame(time,width,height,output=null){events.push(['scene',scene,time,output]);if(fail)throw Error('Render failed');},
    target(){return{fbo:++next,texture:next};},allocate(target,width,height){Object.assign(target,{width,height});allocations.push([width,height]);},
    gl:{bindFramebuffer(_type,fbo){events.push(['target',fbo]);},viewport(){},disable(){},bindVertexArray(){},useProgram(){},uniform1i(){},uniform1f(name,value){if(name==='bloom-strength')events.push(['strength',value]);},uniform2f(){},texParameteri(){},generateMipmap(){events.push(['mipmaps']);},drawArrays(){events.push(['blend']);}},
    screenVAO:{},transition:{p:{},u:{bloomStrength:'bloom-strength'}},transitionLights:{p:{},u:{}},bindTexture(){},
  };
  vm.createContext(context);vm.runInContext(compositor,context);
  return{events,allocations,render:(...args)=>context.renderFrame(...args),setFail(){fail=true;},setPlan(types=['crossfade','swipe-up'],strength){plan={base(){scene='base';},layers:types.map(type=>({type,progress:.5,strength,apply(){scene=type;}})),restore(){scene='editor';events.push(['restore']);}};}};
}
test('transition compositor renders every contributing scene at the same timestamp and reuses targets',()=>{
  const f=fixture();f.render(9,80,48);assert.equal(f.allocations.length,0);
  f.setPlan();f.render(10,80,48);
  assert.deepEqual(f.events.filter(event=>event[0]==='scene').slice(1),[['scene','base',10,1],['scene','crossfade',10,3],['scene','swipe-up',10,3]]);
  assert.deepEqual(f.events.filter(event=>event[0]==='target'),[['target',2],['target',null]]);
  assert.deepEqual(f.events.at(-1),['restore']);assert.equal(f.allocations.length,3);
  f.render(11,80,48);assert.equal(f.allocations.length,3);
  f.render(11,160,96);assert.equal(f.allocations.length,6);
});
test('transition render failures and unsupported sizes always restore the editing scene',()=>{
  const f=fixture();f.setPlan();f.setFail();assert.throws(()=>f.render(10,80,48),/Render failed/);
  assert.deepEqual(f.events.at(-1),['restore']);
  assert.throws(()=>f.render(10,5000,48),/dimensions/);assert.deepEqual(f.events.at(-1),['restore']);
});

test('bloom extracts a temporary highlight texture, reuses it, and leaves other transition allocations alone',()=>{
  const f=fixture();f.setPlan(['bloom']);f.render(10,80,48);
  assert.deepEqual(f.allocations,[[80,48],[80,48],[80,48],[40,24]]);
  assert.deepEqual(f.events.filter(event=>event[0]==='target'),[['target',4],['target',null]]);
  assert.equal(f.events.filter(event=>event[0]==='mipmaps').length,1);
  assert.deepEqual(f.events.at(-1),['restore']);
  f.render(10.5,80,48);assert.equal(f.allocations.length,4);
  f.setPlan(['crossfade']);f.render(10,80,48);assert.equal(f.allocations.length,4);
  assert.equal(f.events.filter(event=>event[0]==='mipmaps').length,2);
  f.setPlan(['bloom']);f.render(10,160,96);assert.deepEqual(f.allocations.at(-1),[80,48]);
});

test('Bloom uploads its per-cut strength, with legacy cuts retaining 1×',()=>{
  const f=fixture();
  for(const strength of [.25,1,4,undefined]){f.setPlan(['bloom'],strength);f.render(10,80,48);assert.deepEqual(f.events.filter(event=>event[0]==='strength').at(-1),['strength',strength??1]);}
});

test('Spectrum rebinds the scene mask after transition passes to prevent outgoing-image feedback',()=>{
  const start=source.indexOf('        gl.bindFramebuffer(gl.FRAMEBUFFER,output);gl.viewport(0,0,width,height);gl.useProgram(composite.p);');
  const finalComposite=source.slice(start,source.indexOf('    let transitionTargets=',start));
  for(const floating of [false,true]){
    const textures=new Map([[2,'outgoing']]),samplers=new Map([['cylinderMask',2]]);
    const gl=new Proxy({}, {get(_target,key){
      if(key==='uniform1i')return(name,unit)=>samplers.set(name,unit);
      if(key==='drawArrays')return()=>{
        for(const name of ['scene','bloom','laserScene','laserGlow','cylinderMask'])assert.notEqual(textures.get(samplers.get(name)),'outgoing',name+' samples the output texture');
        assert.equal(textures.get(2),'mask');
      };
      return()=>{};
    }});
    const context={gl,floating,output:'outgoing-fbo',width:640,height:360,seconds:10,highPrecision:false,
      composite:{p:{},u:new Proxy({},{get:(_target,key)=>key})},frame:{glow:1,outlineBrightness:0,sides:33,size:1,raster:false,rasterDensity:360,echoes:1,echoSpacing:1},sceneRenderer:{},settings:new Proxy({},{get:()=>1}),
      scene:{texture:'scene',maskTexture:'mask'},pong:{texture:'bloom'},laserScene:{texture:'laser'},laserPong:{texture:'laser-glow'},
      silhouette:false,interiorOpaque:false,laserActive:false,beat:{radius:0,wave:0,pulse:0,id:0},impact:0,distortion:0,effect:'off',
      bindTexture(texture,unit){textures.set(unit,texture);},polygonSideCount:()=>33,cylinderEnvironment(){},
      $:()=>({checked:false,value:'1'}),
    };
    vm.runInNewContext('function compositeFrame(){'+finalComposite+';compositeFrame();',context);
  }
});
