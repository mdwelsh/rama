'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../visualizer.js'),'utf8');
const allocation=source.slice(source.indexOf('    function allocate(target,'),source.indexOf('    function bindTexture(texture,unit)'));
function renderer({supported=true,rejectFloat=false}={}){
    const controls={'high-precision':{checked:false},'precision-status':{hidden:true}};
    const calls=[];let texture=null,framebuffer=null;
    const gl={RGBA8:'RGBA8',RGBA16F:'RGBA16F',RGBA:'RGBA',HALF_FLOAT:'HALF_FLOAT',UNSIGNED_BYTE:'BYTE',FRAMEBUFFER_COMPLETE:'COMPLETE',
        bindTexture(target,value){texture=value;},
        texImage2D(target,level,format,width,height,border,channels,type){Object.assign(texture,{format,width,height,type});calls.push({format,width,height,type});},
        bindFramebuffer(target,value){framebuffer=value;},
        checkFramebufferStatus(){return rejectFloat&&framebuffer.texture.format==='RGBA16F'?'UNSUPPORTED':'COMPLETE';}};
    const context=vm.createContext({gl,$:id=>controls[id]});
    vm.runInContext(`function target(mask=false){const texture={};return {texture,fbo:{texture},maskTexture:mask?{}:null,z:null};}
        const scene=target(true),ping=target(),pong=target(),laserScene=target(),laserPing=target(),laserPong=target();
        let floatTargetsSupported=${supported},allocatedHighPrecision=null;
        ${allocation}`,context);
    return {controls,calls,run:code=>vm.runInContext(code,context)};
}

test('higher precision switches every color buffer while preserving byte masks and avoiding repeated allocations',()=>{
    const current=renderer();
    assert.equal(current.run('configureTargets(1920,1080)'),false);
    assert.equal(current.calls.filter(c=>c.format==='RGBA8').length,7);
    current.controls['high-precision'].checked=true;
    assert.equal(current.run('configureTargets(1920,1080)'),true);
    assert.equal(current.calls.slice(7).filter(c=>c.format==='RGBA16F'&&c.type==='HALF_FLOAT').length,6);
    assert.equal(current.calls.slice(7).filter(c=>c.format==='RGBA8'&&c.type==='BYTE').length,1);
    const allocations=current.calls.length;
    current.run('configureTargets(1920,1080)');assert.equal(current.calls.length,allocations);
    current.run('configureTargets(3000,3000)');assert.equal(current.calls.length,allocations+7);
    current.controls['high-precision'].checked=false;
    assert.equal(current.run('configureTargets(3000,3000)'),false);
    assert.equal(current.calls.slice(-7).filter(c=>c.format==='RGBA8').length,7);
});

test('unsupported and rejected float framebuffers fall back without repeated float allocation attempts',()=>{
    for(const options of [{supported:false},{rejectFloat:true}]){
        const current=renderer(options);current.controls['high-precision'].checked=true;
        assert.equal(current.run('configureTargets(1920,1080)'),false);
        assert.equal(current.controls['precision-status'].hidden,false);
        assert.equal(current.calls.slice(-7).filter(c=>c.format==='RGBA8').length,7);
        const allocations=current.calls.length;
        current.run('configureTargets(1920,1080)');assert.equal(current.calls.length,allocations);
        current.run('configureTargets(3000,3000)');
        assert.equal(current.calls.slice(-7).filter(c=>c.format==='RGBA8').length,7);
        current.controls['high-precision'].checked=false;
        current.run('configureTargets(3000,3000)');assert.equal(current.controls['precision-status'].hidden,true);
    }
});


test('assembled composite owns its display helper and precision uniform; laser shader stays independent',()=>{
    const context=vm.createContext({});
    vm.runInContext(require('./helpers/engine.cjs').runtimeCode,context);
    vm.runInContext('const {shapeSource,starsSource}=PluginRuntime',context);
    const definitions=source.slice(source.indexOf('const blurFragment='),source.indexOf('function startRenderer()'));
    vm.runInContext(definitions,context);
    const composite=vm.runInContext('compositeFragment',context);
    const laser=fs.readFileSync(path.join(__dirname,'../src/plugins/spectrum/shaders.ts'),'utf8').split('export const laserFragment=')[1];
    assert.match(composite,/uniform bool [^;]*\bhighPrecision\b/);
    assert.match(composite,/vec3 displayColor\(vec3 radiance\)/);
    assert.ok(composite.indexOf('vec3 displayColor(')<composite.indexOf('void main()'));
    assert.equal([...composite.matchAll(/vec3 displayColor\(/g)].length,1);
    assert.equal([...composite.matchAll(/vec4\(displayColor\(/g)].length,3);
    assert.doesNotMatch(laser,/\b(?:displayColor|highPrecision)\b/);
});
