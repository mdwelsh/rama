'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {page:createEngine,read}=require('./helpers/engine.cjs');

// Restore scene state through the live project adapter, without browser storage.
function page(saved) {
    const engine=createEngine();
    let pluginId=saved?.pluginId??'cylinder';
    engine.run(`studio.applyPlugin(${JSON.stringify(pluginId)},${JSON.stringify(saved?.state??{controls:{}})})`);
    if(saved){
        engine.run(`studio.setOutput(${JSON.stringify(saved.highPrecision??false)})`);
        engine.run(`studio.setEditor(${JSON.stringify({playbackTime:saved.playbackTime??0,clipRange:saved.clipRange??{start:0,end:null}})})`);
    }
    const states=new Map();
    return {...engine,
        get saved(){return {pluginId,...JSON.parse(engine.run('JSON.stringify(studio.capture())'))};},
        change(id,value){
            if(id==='render-mode'||id==='cyl-inside'){
                const state=JSON.parse(engine.run('JSON.stringify(studio.capture().state)'));
                states.set(pluginId,state);
                const next=id==='cyl-inside'?(value?'inside-rama':'cylinder'):value;
                const nextState=id==='cyl-inside'?state:(next===pluginId?state:states.get(next)??{controls:{}});
                pluginId=next;
                engine.run(`studio.applyPlugin(${JSON.stringify(pluginId)},${JSON.stringify(nextState)})`);
            }else engine.change(id,value);
        }
    };
}

test('camera orbit keeps its radius/framing, stops continuously, and restores starscape settings',()=>{
    const current=page();
    current.change('cyl-x',1);current.change('cyl-y',.5);current.change('cyl-z',-1);
    current.change('cyl-background','stars');current.change('cyl-star-distance',200);
    current.change('cyl-star-coloration',0);current.change('cyl-orbit',9);
    const camera=time=>JSON.parse(current.run(`JSON.stringify(cylinderCameraAt(${time}))`));
    const dot=(a,b)=>a.reduce((sum,v,i)=>sum+v*b[i],0);
    const near=(a,b)=>assert(Math.abs(a-b)<1e-10,`${a} != ${b}`);
    const first=camera(0),later=camera(10);
    assert.deepEqual(first.eye,[0,0,7]);
    const offset=p=>p.target.map((v,i)=>v-p.eye[i]);
    near(dot(offset(first),offset(first)),dot(offset(later),offset(later)));
    for(const axis of ['right','up','back']){
        near(dot(first[axis],first[axis]),1);near(dot(later[axis],later[axis]),1);
        near(dot(offset(first),first[axis]),dot(offset(later),later[axis]));
    }
    near(dot(later.right,later.back),0);
    current.music.currentTime=10;current.change('cyl-orbit',0);
    assert.deepEqual(camera(10),later);assert.deepEqual(camera(30),later);
    const reloaded=page(current.saved);
    const restored=JSON.parse(reloaded.run('JSON.stringify(cylinderCameraAt(30))'));
    for(let i=0;i<3;i++)near(restored.eye[i],later.eye[i]);
    assert.equal(reloaded.controls.get('cyl-background').value,'stars');
    assert.equal(reloaded.controls.get('cyl-stars-controls').hidden,false);
    assert.equal(reloaded.run("settings['cyl-star-distance']"),200);
    assert.equal(reloaded.outputs.get('output[for="cyl-orbit"]').value,'0.0°/s');
    assert.equal(reloaded.outputs.get('output[for="cyl-star-coloration"]').value,'0%');
    reloaded.change('render-mode','cylinder');reloaded.controls.get('reset').onclick();
    assert.equal(reloaded.controls.get('cyl-background').value,'none');
    assert.equal(reloaded.controls.get('cyl-stars-controls').hidden,true);
    assert.equal(reloaded.run('cylinderOrbitAt(123)'),0);
});

test('HTML defaults and Vite module assembly include the cylinder environment',()=>{
    const current=page();
    for(const [id,value] of JSON.parse(current.run('JSON.stringify(Object.entries(defaults))'))){
        assert.ok(Math.abs(current.run(`controlToSetting(${JSON.stringify(id)},Number($(${JSON.stringify(id)}).value))`)-value)<1e-12,id);
    }
    const config=read('vite.config.ts');
    assert(config.includes('/src/plugins/shared/cylinder-controller.ts'));
    assert(config.includes('/src/plugins/registry.ts'));
    assert(!config.includes("'settings-storage.js'"));
});

test('rough chrome, reflectivity, and star glow persist with the correct control visibility',()=>{
    const current=page();
    current.change('render-mode','cylinder');current.change('cyl-style',7);
    current.change('cyl-roughness',.7);current.change('cyl-reflectivity',.4);
    current.change('cyl-background','stars');current.change('cyl-star-glow',1.5);
    const restored=page(current.saved);
    assert.equal(restored.controls.get('cyl-style').value,'7');
    assert.equal(restored.controls.get('cyl-roughness-control').hidden,false);
    assert.equal(restored.controls.get('cyl-reflectivity-control').hidden,false);
    assert.equal(restored.controls.get('cyl-flow-control').hidden,true);
    assert.equal(restored.outputs.get('output[for="cyl-roughness"]').value,'70.00%');
    assert.equal(restored.outputs.get('output[for="cyl-reflectivity"]').value,'40%');
    assert.equal(restored.outputs.get('output[for="cyl-star-glow"]').value,'1.50×');
    restored.change('cyl-style',1);
    assert.equal(restored.controls.get('cyl-roughness-control').hidden,true);
    assert.equal(restored.controls.get('cyl-reflectivity-control').hidden,false);
    assert.equal(restored.run("settings['cyl-reflectivity']"),.4);
    restored.change('cyl-style',2);
    assert.equal(restored.controls.get('cyl-reflectivity-control').hidden,true);
    restored.change('cyl-style',7);restored.change('cyl-roughness',0);restored.change('cyl-reflectivity',0);restored.change('cyl-star-glow',0);
    const zero=page(restored.saved);
    assert.equal(zero.run("settings['cyl-roughness']"),0);
    assert.equal(zero.run("settings['cyl-reflectivity']"),0);
    assert.equal(zero.run("settings['cyl-star-glow']"),0);
    zero.controls.get('reset').onclick();zero.controls.get('reset').fire('click');
    const reset=page(zero.saved);
    assert.equal(reset.controls.get('cyl-style').value,'0');
    assert.equal(reset.run("settings['cyl-roughness']"),.35);
    assert.equal(reset.run("settings['cyl-reflectivity']"),1);
    assert.equal(reset.run("settings['cyl-star-glow']"),0);
});

test('roughness dedicates nearly half its travel to 0–5% and round trips physical values',()=>{
    const current=page({pluginId:'cylinder',state:{controls:{'cyl-roughness':.025}}});
    assert.equal(current.run("settings['cyl-roughness']"),.025);
    assert.equal(current.outputs.get('output[for="cyl-roughness"]').value,'2.50%');
    const rough=current.controls.get('cyl-roughness');
    rough.value=.1;rough.oninput();current.controls.get('dock').fire('input',{target:rough});
    assert.equal(current.run("settings['cyl-roughness']"),.0001);
    assert.equal(current.outputs.get('output[for="cyl-roughness"]').value,'0.01%');
    rough.value=.45;rough.oninput();current.controls.get('dock').fire('input',{target:rough});
    assert.equal(current.run("settings['cyl-roughness']"),.04100625);
    assert.equal(current.outputs.get('output[for="cyl-roughness"]').value,'4.10%');
    const stored=current.saved.state;
    assert.equal(stored.controls['cyl-roughness'],.04100625);
    const reloaded=page(current.saved);
    assert.equal(reloaded.run("settings['cyl-roughness']"),.04100625);
    for(const amount of [0,1]){reloaded.change('cyl-roughness',amount);assert.equal(reloaded.run("settings['cyl-roughness']"),amount);}
});

test('chrome whiteness is shared by both chrome styles, persists, and resets to the mirror finish',()=>{
    const current=page();current.change('render-mode','cylinder');current.change('cyl-style',1);
    current.change('cyl-whiteness',.65);current.change('cyl-reflectivity',.4);
    assert.equal(current.controls.get('cyl-whiteness-control').hidden,false);
    const reloaded=page(current.saved);
    assert.equal(reloaded.outputs.get('output[for="cyl-whiteness"]').value,'65%');
    assert.equal(reloaded.run("settings['cyl-reflectivity']"),.4);
    reloaded.change('cyl-style',7);assert.equal(reloaded.controls.get('cyl-whiteness-control').hidden,false);
    reloaded.change('cyl-style',3);assert.equal(reloaded.controls.get('cyl-whiteness-control').hidden,true);
    reloaded.change('cyl-style',7);
    for(const amount of [0,1]){reloaded.change('cyl-whiteness',amount);assert.equal(page(reloaded.saved).run("settings['cyl-whiteness']"),amount);}
    reloaded.controls.get('reset').onclick();reloaded.controls.get('reset').fire('click');
    assert.equal(page(reloaded.saved).run("settings['cyl-whiteness']"),0);
});

test('black silhouette retains outline controls and hides every surface-lighting control',()=>{
    const current=page();current.change('render-mode','cylinder');current.change('cyl-style',8);
    current.change('cyl-background','stars');current.change('cyl-outline-brightness',.12);
    current.change('cyl-outline-diffusion',12.5);
    const reloaded=page(current.saved);
    assert.equal(reloaded.controls.get('cyl-style').value,'8');
    assert.equal(reloaded.controls.get('cyl-outline-controls').hidden,false);
    for(const id of ['cyl-glow-control','cyl-flow-control','cyl-reflectivity-control','cyl-whiteness-control','cyl-roughness-control','cyl-columns-control','cyl-rings-control']){
        assert.equal(reloaded.controls.get(id).hidden,true,id);
    }
    assert.equal(reloaded.outputs.get('output[for="cyl-outline-brightness"]').value,'0.12×');
    assert.equal(reloaded.outputs.get('output[for="cyl-outline-diffusion"]').value,'12.5 px');
    reloaded.change('cyl-outline-brightness',0);
    assert.equal(page(reloaded.saved).run("settings['cyl-outline-brightness']"),0);
    reloaded.change('cyl-style',1);
    assert.equal(reloaded.controls.get('cyl-outline-controls').hidden,true);
    assert.equal(reloaded.controls.get('cyl-glow-control').hidden,false);
    assert.equal(reloaded.run("settings['cyl-outline-diffusion']"),12.5);
    reloaded.controls.get('reset').onclick();reloaded.controls.get('reset').fire('click');
    const reset=page(reloaded.saved);
    assert.ok(Math.abs(reset.run("settings['cyl-outline-brightness']")-.35)<1e-12);
    assert.equal(reset.run("settings['cyl-outline-diffusion']"),4);
});

test('inside FOV changes angular coverage, persists, resets, and leaves outside framing unchanged',()=>{
    const current=page();current.change('render-mode','cylinder');current.change('cyl-inside',true);
    const eye=current.run('JSON.stringify(cylinderCameraAt(20).eye)');
    for(const degrees of [20,45,90,140]){
        current.change('cyl-camera-fov',degrees);
        const camera=JSON.parse(current.run('JSON.stringify(cylinderCameraAt(20))'));
        // A ray to the short-axis edge must subtend half the selected FOV.
        assert(Math.abs(Math.atan(1/camera.focalScale)*360/Math.PI-degrees)<1e-9);
        assert.equal(JSON.stringify(camera.eye),eye,'FOV must not move the camera');
        assert.equal(current.outputs.get('output[for="cyl-camera-fov"]').value,degrees+'°');
    }
    const restored=page(current.saved);
    assert.equal(restored.run("settings['cyl-camera-fov']"),140);
    assert.equal(restored.controls.get('cyl-inside-controls').hidden,false);
    restored.change('cyl-inside',false);
    assert.equal(restored.run('cylinderCameraAt(20).focalScale'),2.4);
    assert.equal(restored.controls.get('cyl-inside-controls').hidden,true);
    restored.controls.get('reset').onclick();
    assert.equal(restored.run("settings['cyl-camera-fov']"),45);
    const bad=page({pluginId:'cylinder',state:{controls:{'cyl-camera-fov':180}}});
    assert.equal(bad.run("settings['cyl-camera-fov']"),140);
});

test('Camera up readout, save/restore, bounds, and cylinder reset',()=>{
    const current=page();current.change('render-mode','cylinder');current.change('cyl-inside',true);
    current.change('cyl-camera-roll',123);
    assert.equal(current.outputs.get('output[for="cyl-camera-roll"]').value,'123°');
    const restored=page(current.saved);
    assert.equal(restored.run("settings['cyl-camera-roll']"),123);
    assert.equal(restored.run('JSON.stringify(cylinderCameraAt(10))'),current.run('JSON.stringify(cylinderCameraAt(10))'));
    restored.controls.get('reset').onclick();restored.controls.get('reset').fire('click');
    assert.equal(page(restored.saved).run("settings['cyl-camera-roll']"),0);
    const bad=page({pluginId:'cylinder',state:{controls:{'cyl-camera-roll':999}}});
    assert.equal(bad.run("settings['cyl-camera-roll']"),360);
});

test('Rama has independent persisted block controls and resets without changing chrome or mesh settings',()=>{
    const current=page();current.change('render-mode','cylinder');current.change('cyl-style','9');
    current.change('cyl-inside',true);
    assert.equal(current.controls.get('cyl-rama-controls').hidden,false);
    for(const id of ['cyl-columns-control','cyl-rings-control','cyl-flow-control','cyl-reflectivity-control','cyl-whiteness-control','cyl-roughness-control','cyl-outline-controls'])assert.equal(current.controls.get(id).hidden,true,id);
    assert.equal(current.controls.get('cyl-glow-control').hidden,false);
    current.change('cyl-rama-columns',512);current.change('cyl-rama-rings',384);
    current.change('cyl-rama-trench',.4);current.change('cyl-rama-reflectivity',.23);current.change('cyl-rama-light',2.5);
    assert.equal(current.outputs.get('output[for="cyl-rama-columns"]').value,'512');
    assert.equal(current.outputs.get('output[for="cyl-rama-rings"]').value,'384');
    assert.equal(current.outputs.get('output[for="cyl-rama-trench"]').value,'40%');
    assert.equal(current.outputs.get('output[for="cyl-rama-reflectivity"]').value,'23%');
    assert.equal(current.outputs.get('output[for="cyl-rama-light"]').value,'2.50×');
    assert.equal(current.run("settings['cyl-reflectivity']"),1);
    assert.equal(current.run("settings['cyl-columns']"),32);
    const restored=page(current.saved);
    assert.equal(restored.controls.get('cyl-style').value,'9');
    for(const [key,value] of Object.entries({'cyl-rama-columns':512,'cyl-rama-rings':384,'cyl-rama-trench':.4,'cyl-rama-reflectivity':.23,'cyl-rama-light':2.5}))assert.equal(restored.run(`settings['${key}']`),value);
    restored.change('cyl-inside',false);assert.equal(restored.controls.get('cyl-rama-controls').hidden,true);
    restored.change('cyl-style','1');assert.equal(restored.controls.get('cyl-rama-controls').hidden,true);
    restored.change('cyl-style','9');assert.equal(restored.run("settings['cyl-rama-reflectivity']"),.23);
    restored.controls.get('reset').onclick();restored.controls.get('reset').fire('click');
    const reset=page(restored.saved);
    assert.equal(reset.controls.get('cyl-style').value,'0');assert.equal(reset.controls.get('cyl-rama-controls').hidden,true);
    for(const [key,value] of Object.entries({'cyl-rama-columns':32,'cyl-rama-rings':20,'cyl-rama-trench':.2,'cyl-rama-reflectivity':.85,'cyl-rama-light':1}))assert.equal(reset.run(`settings['${key}']`),value);
});

test('Rama alleys have equal physical width in both directions, even between different-height roofs',()=>{
    const current=page();
    for(const columns of [8,32,64,512])for(const rings of [4,48,384])for(const trench of [.05,.6]){
        current.change('cyl-rama-columns',columns);current.change('cyl-rama-rings',rings);current.change('cyl-rama-trench',trench);
        const m=JSON.parse(current.run('JSON.stringify(ramaBlockMetrics())'));
        const habitat=JSON.parse(current.run('JSON.stringify(ramaHabitatMetrics())'));
        const radius=habitat.radius,a=m.halfAngle;
        assert(m.axialWidth>0&&m.heightLimit>=0);
        assert(Math.abs(2*habitat.barrelHalf/rings-m.axialWidth-m.gap)<1e-12);
        for(const h1 of [0,m.heightLimit])for(const h2 of [0,m.heightLimit*.4,m.heightLimit]){
            const q1=radius-h1,q2=radius-h2;
            const w1=(q1*Math.sin(a)-m.gap*.5)/Math.cos(a),w2=(q2*Math.sin(a)-m.gap*.5)/Math.cos(a);
            assert(w1>0&&w2>0,'roofs stay open and clear of the axis');
            // Side walls of adjacent angular sectors, projected onto their shared
            // alley normal. Heights affect position but never their separation.
            const first=[q1,w1];
            const second=[q2*Math.cos(2*a)+w2*Math.sin(2*a),q2*Math.sin(2*a)-w2*Math.cos(2*a)];
            const across=p=>-Math.sin(a)*p[0]+Math.cos(a)*p[1];
            assert(Math.abs(across(second)-across(first)-m.gap)<1e-12);
        }
    }
});

test('Rama block height and variation readouts persist, retain across styles, and reset',()=>{
    const current=page();current.change('render-mode','cylinder');current.change('cyl-style','9');
    current.change('cyl-rama-height',2750);current.change('cyl-rama-height-variation',.8);
    assert.equal(current.outputs.get('output[for="cyl-rama-height"]').value,'2750 m');
    assert.equal(current.outputs.get('output[for="cyl-rama-height-variation"]').value,'80%');
    const restored=page(current.saved);
    assert.equal(restored.run("settings['cyl-rama-height']"),2750);
    assert.equal(restored.run("settings['cyl-rama-height-variation']"),.8);
    restored.change('cyl-style','0');restored.change('cyl-style','9');
    assert.equal(restored.run("settings['cyl-rama-height']"),2750);
    restored.controls.get('reset').onclick();restored.controls.get('reset').fire('click');
    const reset=page(restored.saved);
    assert.equal(reset.run("settings['cyl-rama-height']"),1000);
    assert.equal(reset.run("settings['cyl-rama-height-variation']"),0);
});


test('Rama reserves axial trench boundaries at exact thirds for every column count',()=>{
    const current=page();
    for(const columns of [8,9,10,32,64,511,512]){
        current.change('cyl-rama-columns',columns);
        const layouts=Array.from({length:columns},(_,i)=>JSON.parse(current.run(`JSON.stringify(ramaColumnLayout(${i}))`)));
        const boundaries=layouts.map(cell=>cell.angle-cell.halfAngle);
        for(const angle of [0,2*Math.PI/3,4*Math.PI/3])assert(boundaries.some(v=>Math.abs(v-angle)<1e-12));
        for(let i=0;i<columns-1;i++)assert(Math.abs(layouts[i].angle+layouts[i].halfAngle-boundaries[i+1])<1e-12);
        assert(Math.abs(layouts.at(-1).angle+layouts.at(-1).halfAngle-2*Math.PI)<1e-12);
    }
});

test('fixed 50 km by 20 km hull uploads render dimensions and round trips a meter-based camera',()=>{
    const current=page({pluginId:'inside-rama',state:{controls:{'cyl-rama-height':1000},camera:{position:[4000,10000,0],forward:[0,1,0],up:[0,0,1]}}});
    assert.equal(current.run('CYLINDER.radius'),10000);assert.equal(current.run('CYLINDER.length'),50000);
    for(const id of ['cyl-size','cyl-diameter','cyl-length','cyl-camera-radial','cyl-camera-axial'])assert.equal(current.controls.has(id),false);
    assert.equal(current.run('JSON.stringify(insideCamera.position)'),'[4000,10000,0]');
    assert.equal(current.run("settings['cyl-rama-height']"),1000);
    current.run(`const uploads={};const gl=new Proxy({},{get:(_,name)=>name==='uniform1f'?((key,value)=>uploads[key]=value):(()=>{})});const cylinder={p:{},u:{radius:'radius',height:'length',objectSize:'scale'}},screenVAO={},cloudNoiseTexture={};`);
    current.run(`const testRenderer=createCylinderRenderer({gl,program:()=>cylinder,screenVAO,settings,$,cylinder:cylinderController},false);function drawCylinder(t,w,h){testRenderer.draw(t,w,h,testRenderer.frame(t));}`);
    current.run('drawCylinder(0,1920,1080)');
    assert.equal(current.run('uploads.radius'),1);assert.equal(current.run('uploads.length'),5);assert.equal(current.run('uploads.scale'),1);
    const restored=page(current.saved);
    assert.equal(restored.run('JSON.stringify(insideCamera.position)'),'[4000,10000,0]');
    assert.equal(restored.run("settings['cyl-rama-height']"),1000);
});

test('W/S move along the cylinder axis while paused regardless of yaw, and pose persists',()=>{
    const current=page();current.change('render-mode','cylinder');current.change('cyl-inside',true);
    const event=key=>({key,target:{closest:()=>null},preventDefault(){this.prevented=true;}});
    current.run('stepInsideCamera(1)'); // No keys, no motion.
    const w=event('w');current.document.fire('keydown',w);current.run('stepInsideCamera(2)');
    assert.equal(current.run('JSON.stringify(insideCamera.position)'),'[0,2000,0]');
    current.document.fire('keyup',event('w'));
    assert.equal(current.saved.state.camera.position[1],2000);
    current.document.fire('keydown',event('d'));current.run('stepInsideCamera(2)');current.document.fire('keyup',event('d'));
    const forward=JSON.parse(current.run('JSON.stringify(insideCamera.forward)'));
    assert(Math.abs(forward[0]-1)<1e-9&&Math.abs(forward[1])<1e-9);
    current.document.fire('keydown',event('w'));current.run('stepInsideCamera(1)');current.document.fire('keyup',event('w'));
    const position=JSON.parse(current.run('JSON.stringify(insideCamera.position)'));
    assert(Math.abs(position[0])<1e-9&&Math.abs(position[1]-3000)<1e-9);
    current.document.fire('keydown',event('s'));current.run('stepInsideCamera(1)');current.document.fire('keyup',event('s'));
    assert(Math.abs(current.run('insideCamera.position[0]'))<1e-9);
    const restored=page(current.saved);
    assert.equal(restored.run('JSON.stringify(insideCamera)'),current.run('JSON.stringify(insideCamera)'));
    assert.equal(restored.music.paused,true);
    restored.controls.get('reset').onclick();restored.controls.get('reset').fire('click');
    assert.equal(page(restored.saved).run('JSON.stringify(insideCamera.position)'),'[0,0,0]');
});

test('free camera bounds, roll, orbit and input guards preserve usable camera frames',()=>{
    const current=page();current.change('render-mode','cylinder');current.change('cyl-inside',true);current.change('cyl-style','9');
    for(const position of [[1e6,1e6,1e6],[0,25000,0],[10000,-20000,0],[-1e6,0,0]]){
        current.run(`insideCamera.position=${JSON.stringify(position)};clampInsideCamera();`);
        const p=JSON.parse(current.run('JSON.stringify(insideCamera.position)'));
        const nearest=Math.max(-15000,Math.min(15000,p[1]));
        assert(Math.hypot(p[0],p[1]-nearest,p[2])<=9990.000001);
    }
    current.run('restoreInsideCamera({position:[1000,3000,500],forward:[0,1,0],up:[0,0,1]})');
    const eye=current.run('JSON.stringify(cylinderCameraAt(10).eye)');
    current.change('cyl-camera-roll',90);
    assert.equal(current.run('JSON.stringify(cylinderCameraAt(10).eye)'),eye);
    assert(Math.abs(current.run('dot3(insideCameraBasis().up,[1,0,0])')-1)<1e-9);
    current.change('cyl-inside-orbit',true);
    assert.notEqual(current.run('JSON.stringify(cylinderCameraAt(0).eye)'),current.run('JSON.stringify(cylinderCameraAt(30).eye)'));
    current.change('cyl-inside-orbit',false);
    const before=current.run('JSON.stringify(insideCamera)');
    current.document.fire('keydown',{key:'w',target:{closest:()=>true},preventDefault(){throw Error('input consumed');}});
    current.run('stepInsideCamera(1)');assert.equal(current.run('JSON.stringify(insideCamera)'),before);
    current.run("cameraKeys.add('w');exportState.active=true;stepInsideCamera(1)");
    assert.equal(current.run('JSON.stringify(insideCamera)'),before);assert.equal(current.run('cameraKeys.size'),0);
    current.run("exportState.active=false;cameraKeys.add('w')");current.window.fire('blur');assert.equal(current.run('cameraKeys.size'),0);
});

test('shared zoom spans 0.01x to 4x inside/outside without moving the camera and persists',()=>{
    const current=page();current.change('render-mode','cylinder');
    for(const inside of [false,true]){
        current.change('cyl-inside',inside);current.change('cyl-camera-zoom',1);
        const base=JSON.parse(current.run('JSON.stringify(cylinderCameraAt(12))'));
        for(const zoom of [.01,.1,1,4]){
            current.change('cyl-camera-zoom',zoom);
            const camera=JSON.parse(current.run('JSON.stringify(cylinderCameraAt(12))'));
            assert(Math.abs(camera.focalScale/base.focalScale-zoom)<1e-12);
            for(const key of ['eye','right','up','back'])assert.deepEqual(camera[key],base[key]);
            assert.equal(current.outputs.get('output[for="cyl-camera-zoom"]').value,zoom.toFixed(2)+'×');
        }
    }
    const restored=page(current.saved);assert.equal(restored.run("settings['cyl-camera-zoom']"),4);
    assert.equal(restored.run('cylinderCameraAt(12).focalScale'),current.run('cylinderCameraAt(12).focalScale'));
    restored.controls.get('reset').onclick();assert.equal(restored.run("settings['cyl-camera-zoom']"),1);
});

test('Rama inner-surface diffusion persists independently of block reflectance and resets',()=>{
    const current=page();current.change('render-mode','cylinder');current.change('cyl-style','9');
    current.change('cyl-rama-reflectivity',.27);current.change('cyl-rama-diffusion',.81);
    assert.equal(current.run("settings['cyl-rama-reflectivity']"),.27);
    assert.equal(current.outputs.get('output[for="cyl-rama-diffusion"]').value,'81%');
    const restored=page(current.saved);
    assert.equal(restored.run("settings['cyl-rama-diffusion']"),.81);
    assert.equal(restored.run("settings['cyl-rama-reflectivity']"),.27);
    restored.change('cyl-style','0');restored.change('cyl-style','9');
    assert.equal(restored.run("settings['cyl-rama-diffusion']"),.81);
    restored.controls.get('reset').onclick();assert.equal(restored.run("settings['cyl-rama-diffusion']"),.35);
});

test('Q/E changes cylinder-referenced up; R/F moves radially without changing heading or axial position',()=>{
    const current=page();current.change('render-mode','cylinder');current.change('cyl-inside',true);
    current.run('var fullscreenCalls=0;fullscreen=()=>fullscreenCalls++');
    const event=key=>({key,target:{closest:()=>null},preventDefault(){this.defaultPrevented=true;}});
    const hold=(key,seconds)=>{current.document.fire('keydown',event(key));current.run(`stepInsideCamera(${seconds})`);current.document.fire('keyup',event(key));};
    const near=(a,b)=>assert(Math.abs(a-b)<1e-9,`${a} != ${b}`);
    hold('q',.5);near(current.run("settings['cyl-camera-roll']"),337.5);
    assert.equal(+current.controls.get('cyl-camera-roll').value,337.5);
    hold('e',.5);near(current.run("settings['cyl-camera-roll']"),0);
    hold('r',2);
    assert.equal(current.run('JSON.stringify(insideCamera.position)'),'[0,0,2000]');
    assert.equal(current.run('JSON.stringify(insideCamera.forward)'),'[0,1,0]');
    hold('f',2);assert.equal(current.run('JSON.stringify(insideCamera.position)'),'[0,0,0]');
    assert.equal(current.run('fullscreenCalls'),0);
    current.change('cyl-camera-roll',90);hold('r',2);
    assert.equal(current.run('JSON.stringify(insideCamera.position)'),'[0,0,2000]');
    near(current.run('insideCameraBasis().up[0]'),1);
    current.change('cyl-inside',false);current.document.fire('keydown',event('f'));
    assert.equal(current.run('fullscreenCalls'),1,'outside F retains the fullscreen shortcut');
});

test('combined camera-up/yaw/radial input stays orthonormal, persists, and ignores forms/export',()=>{
    const current=page();current.change('render-mode','cylinder');current.change('cyl-inside',true);
    const event=key=>({key,target:{closest:()=>null},preventDefault(){this.defaultPrevented=true;}});
    for(const key of ['e','r','a'])current.document.fire('keydown',event(key));
    for(let i=0;i<600;i++)current.run('stepInsideCamera(.016)');
    for(const key of ['e','r','a'])current.document.fire('keyup',event(key));
    const basis=JSON.parse(current.run('JSON.stringify(insideCameraBasis())'));
    const dot=(a,b)=>a.reduce((sum,v,i)=>sum+v*b[i],0);
    for(const name of ['right','up','back'])assert(Math.abs(dot(basis[name],basis[name])-1)<1e-10);
    assert(Math.abs(dot(basis.right,basis.up))<1e-10);assert(Math.abs(dot(basis.up,basis.back))<1e-10);
    const restored=page(current.saved),copy=JSON.parse(restored.run('JSON.stringify(insideCameraBasis())'));
    for(const key of ['right','up','back'])for(let i=0;i<3;i++)assert(Math.abs(copy[key][i]-basis[key][i])<1e-9);
    const before=current.run('JSON.stringify(insideCamera)');
    for(const key of ['q','e','r','f'])current.document.fire('keydown',{key,target:{closest:()=>true},preventDefault(){throw Error('form input consumed');}});
    current.run('stepInsideCamera(1)');assert.equal(current.run('JSON.stringify(insideCamera)'),before);
    current.run("cameraKeys.add('r');cameraKeys.add('e');exportState.active=true;stepInsideCamera(1)");
    assert.equal(current.run('JSON.stringify(insideCamera)'),before);assert.equal(current.run('cameraKeys.size'),0);
});

test('Rama reference grid defaults off, persists across reload/style changes, and resets independently',()=>{
    const current=page();assert.equal(current.controls.get('cyl-rama-reference-grid').checked,false);
    current.change('render-mode','cylinder');current.change('cyl-style','9');current.change('cyl-inside',true);
    current.change('cyl-rama-reference-grid',true);current.change('cyl-rama-columns',35);current.change('cyl-rama-rings',24);
    const restored=page(current.saved);
    assert.equal(restored.controls.get('cyl-rama-reference-grid').checked,true);
    assert.equal(restored.run("settings['cyl-rama-columns']"),35);assert.equal(restored.run("settings['cyl-rama-rings']"),24);
    restored.change('cyl-style','1');assert.equal(restored.controls.get('cyl-rama-controls').hidden,true);
    restored.change('cyl-style','9');assert.equal(restored.controls.get('cyl-rama-reference-grid').checked,true);
    restored.controls.get('reset').onclick();restored.controls.get('reset').fire('click');
    assert.equal(page(restored.saved).controls.get('cyl-rama-reference-grid').checked,false);
});

test('Rama atmosphere extinction uses physical path distance and restores clear view at zero haze',()=>{
    const current=page();
    current.change('cyl-rama-haze',0);assert.equal(current.run('ramaHazeExtinction()'),0);
    let previous=1;
    for(const haze of [.15,.5,1]){
        current.change('cyl-rama-haze',haze);
        const coefficient=current.run('ramaHazeExtinction()');
        const at10km=Math.exp(-coefficient),at50km=Math.exp(-coefficient*5);
        assert(Math.abs(coefficient-haze*1.8)<1e-12);
        assert(at50km<at10km&&at10km<previous);previous=at10km;
    }
});

test('Rama atmosphere controls persist independently of surface diffusion and reset',()=>{
    const current=page();current.change('render-mode','cylinder');current.change('cyl-style','9');
    current.change('cyl-rama-diffusion',.25);current.change('cyl-rama-haze',.63);current.change('cyl-rama-air-diffusion',.87);
    assert.equal(current.outputs.get('output[for="cyl-rama-haze"]').value,'63%');
    assert.equal(current.outputs.get('output[for="cyl-rama-air-diffusion"]').value,'87%');
    const restored=page(current.saved);
    assert.equal(restored.run("settings['cyl-rama-haze']"),.63);
    assert.equal(restored.run("settings['cyl-rama-air-diffusion']"),.87);
    assert.equal(restored.run("settings['cyl-rama-diffusion']"),.25);
    restored.change('cyl-style','0');restored.change('cyl-style','9');
    assert.equal(restored.run("settings['cyl-rama-haze']"),.63);
    restored.controls.get('reset').onclick();restored.controls.get('reset').fire('click');
    const reset=page(restored.saved);
    assert.equal(reset.run("settings['cyl-rama-haze']"),.15);
    assert.equal(reset.run("settings['cyl-rama-air-diffusion']"),.5);
});

test('Rama cloud sparsity and opacity persist independently of haze and reset',()=>{
    const current=page();current.change('render-mode','cylinder');current.change('cyl-style','9');
    current.change('cyl-rama-cloud-sparsity',.72);current.change('cyl-rama-cloud-opacity',.34);current.change('cyl-rama-haze',.19);
    assert.equal(current.outputs.get('output[for="cyl-rama-cloud-sparsity"]').value,'72%');
    assert.equal(current.outputs.get('output[for="cyl-rama-cloud-opacity"]').value,'34%');
    const restored=page(current.saved);
    assert.equal(restored.run("settings['cyl-rama-cloud-sparsity']"),.72);
    assert.equal(restored.run("settings['cyl-rama-cloud-opacity']"),.34);
    assert.equal(restored.run("settings['cyl-rama-haze']"),.19);
    restored.change('cyl-rama-cloud-opacity',0);assert.equal(page(restored.saved).run("settings['cyl-rama-cloud-opacity']"),0);
    restored.change('cyl-rama-cloud-sparsity',1);assert.equal(page(restored.saved).run("settings['cyl-rama-cloud-sparsity']"),1);
    restored.controls.get('reset').onclick();restored.controls.get('reset').fire('click');
    const reset=page(restored.saved);
    assert.equal(reset.run("settings['cyl-rama-cloud-sparsity']"),.45);
    assert.equal(reset.run("settings['cyl-rama-cloud-opacity']"),.5);
});


test('Rama blue alley glow persists independently of trench lights and resets',()=>{
    const current=page();
    current.change('render-mode','cylinder');current.change('cyl-style','9');
    current.change('cyl-rama-alley-glow',.73);current.change('cyl-rama-light',0);
    assert.equal(current.outputs.get('output[for="cyl-rama-alley-glow"]').value,'0.73×');
    const restored=page(current.saved);
    assert.equal(restored.run("settings['cyl-rama-alley-glow']"),.73);
    assert.equal(restored.run("settings['cyl-rama-light']"),0);
    restored.change('cyl-style','1');restored.change('cyl-style','9');
    assert.equal(restored.run("settings['cyl-rama-alley-glow']"),.73);
    for(const endpoint of [0,2]){
        restored.change('cyl-rama-alley-glow',endpoint);
        assert.equal(page(restored.saved).run("settings['cyl-rama-alley-glow']"),endpoint);
    }
    restored.controls.get('reset').onclick();restored.controls.get('reset').fire('click');
    assert.equal(page(restored.saved).run("settings['cyl-rama-alley-glow']"),.15);
});


test('Rama white building edges persist independently of alley glow and reset',()=>{
    const current=page();current.change('render-mode','cylinder');current.change('cyl-style','9');
    current.change('cyl-rama-edge-glow',.63);current.change('cyl-rama-alley-glow',.24);
    assert.equal(current.outputs.get('output[for="cyl-rama-edge-glow"]').value,'0.63×');
    const restored=page(current.saved);
    assert.equal(restored.run("settings['cyl-rama-edge-glow']"),.63);
    assert.equal(restored.run("settings['cyl-rama-alley-glow']"),.24);
    for(const endpoint of [0,2]){
        restored.change('cyl-rama-edge-glow',endpoint);
        assert.equal(page(restored.saved).run("settings['cyl-rama-edge-glow']"),endpoint);
    }
    restored.controls.get('reset').onclick();restored.controls.get('reset').fire('click');
    assert.equal(page(restored.saved).run("settings['cyl-rama-edge-glow']"),.15);
});

test('Rayleigh strength persists separately from haze, retains across views, and resets',()=>{
    const current=page();current.change('render-mode','cylinder');current.change('cyl-style','9');
    current.change('cyl-rama-rayleigh',2.35);current.change('cyl-rama-haze',0);
    assert.equal(current.outputs.get('output[for="cyl-rama-rayleigh"]').value,'2.35×');
    const restored=page(current.saved);
    assert.equal(restored.run("settings['cyl-rama-rayleigh']"),2.35);
    assert.equal(restored.run("settings['cyl-rama-haze']"),0);
    restored.change('cyl-inside',true);restored.change('cyl-inside',false);
    assert.equal(restored.run("settings['cyl-rama-rayleigh']"),2.35);
    for(const endpoint of [0,4]){
        restored.change('cyl-rama-rayleigh',endpoint);
        assert.equal(page(restored.saved).run("settings['cyl-rama-rayleigh']"),endpoint);
    }
    restored.controls.get('reset').onclick();restored.controls.get('reset').fire('click');
    assert.equal(page(restored.saved).run("settings['cyl-rama-rayleigh']"),1);
});

test('Rayleigh coefficients use physical meters and give wavelength-dependent extinction',()=>{
    const current=page();current.change('cyl-rama-haze',0);
    current.change('cyl-rama-rayleigh',1);
    const beta=Array.from(current.run('ramaRayleighScattering()'));
    for(const [i,expected] of [5.802e-6,13.558e-6,33.1e-6].entries())
        assert.ok(Math.abs(beta[i]/10000-expected)<1e-12);
    const transmission=beta.map(b=>Math.exp(-b*2)); // 20 km eye-to-surface path.
    assert.ok(transmission[0]>transmission[1]&&transmission[1]>transmission[2]);
    current.change('cyl-rama-rayleigh',2);
    for(const [i,b] of Array.from(current.run('ramaRayleighScattering()')).entries())assert.equal(b,beta[i]*2);
    current.change('cyl-rama-rayleigh',0);
    assert.deepEqual(Array.from(current.run('ramaRayleighScattering()')),[0,0,0]);
});

test('Rayleigh phase is normalized and symmetric with stronger forward/backward scattering',()=>{
    const shader=read('src/plugins/shared/cylinder-shaders.ts');
    const expression=shader.match(/float ramaRayleighPhase\(float cosine\)\{return ([^;]+);\}/)[1];
    const phase=cosine=>vm.runInNewContext(expression,{cosine});
    assert.equal(phase(-1),phase(1));assert.equal(phase(1),2*phase(0));
    let integral=0;const samples=10000;
    for(let i=0;i<samples;i++)integral+=phase(-1+(i+.5)*2/samples)*2/samples*2*Math.PI;
    assert.ok(Math.abs(integral-1)<1e-7);
});

test('both PNG sizes render at source time and restore playback; cancellation/failure save no file',async()=>{
    const current=page();current.music.currentTime=12.5;current.music.paused=false;
    current.run(`var pngFrames=[],pngDownloads=[],pngPreviews=0,pngResult='ok';
        renderer={render:(...args)=>pngFrames.push(args),preview:()=>pngPreviews++};
        canvas.toBlob=(callback,type)=>{if(pngResult==='cancel')window.derelictCancelExport();callback(pngResult==='fail'?null:{type});};
        document.body={appendChild:()=>{}};
        document.createElement=()=>({click(){pngDownloads.push(this.download);},remove(){}});
        globalThis.URL={createObjectURL:()=>'',revokeObjectURL:()=>{}};
        const realTimeout=setTimeout;setTimeout=(callback,delay)=>delay===60000?0:realTimeout(callback,delay);`);
    for(const [button,w,h] of [['export-png-1080',1920,1080],['export-png',3000,3000]]){
        await current.controls.get(button).onclick();
        assert.equal(current.run('JSON.stringify(pngFrames.at(-1))'),JSON.stringify([12.5,w,h]));
        assert.match(current.run('pngDownloads.at(-1)'),new RegExp(`${w}x${h}\\.png$`));
        assert.equal(current.run('exportState.active'),false);
        assert.equal(current.music.currentTime,12.5);assert.equal(current.music.paused,false);
        assert.equal(current.controls.get('export-png-1080').disabled,false);
    }
    for(const result of ['cancel','fail']){
        current.run(`pngResult='${result}'`);
        await current.controls.get('export-png-1080').onclick();
        assert.equal(current.run('pngDownloads.length'),2);
        assert.equal(current.run('exportState.active'),false);
        assert.equal(current.music.paused,false);assert.equal(current.run('window.derelictCancelExport'),null);
    }
    assert.equal(current.run('pngPreviews'),4);
});

test('Rama draws the island deck and walls only inside, retaining the exterior hull count',()=>{
    const current=page();current.change('render-mode','cylinder');current.change('cyl-style','9');
    current.run(`var drawnVertices=[];const gl=new Proxy({},{get:(_,name)=>name==='drawArrays'?((mode,start,count)=>drawnVertices.push(count)):(()=>{})});const cylinder={p:{},u:{}},screenVAO={},cloudNoiseTexture={};`);
    current.run(`const testRenderer=createCylinderRenderer({gl,program:()=>cylinder,screenVAO,settings,$,cylinder:cylinderController},false);function drawCylinder(t,w,h){testRenderer.draw(t,w,h,testRenderer.frame(t));}`);
    current.run('drawCylinder(0,1920,1080)');assert.equal(current.run('drawnVertices.at(-1)'),74496);
    current.change('cyl-inside',true);current.run('drawCylinder(0,1920,1080)');
    assert.equal(current.run('cylinderSources.ramaIslandVertexCount'),27648);
    assert.equal(current.run('drawnVertices.at(-1)'),122880+32*20*36+18720+27648+3*4*36+44352);
});

test('building coverage saves, restores, and resets independently of block height/reflectance',()=>{
    const current=page();current.change('render-mode','cylinder');current.change('cyl-style','9');
    current.change('cyl-rama-building-coverage',.37);current.change('cyl-rama-height',2500);current.change('cyl-rama-reflectivity',.44);
    assert.equal(current.outputs.get('output[for="cyl-rama-building-coverage"]').value,'37%');
    const restored=page(current.saved);
    assert.equal(restored.run("settings['cyl-rama-building-coverage']"),.37);
    assert.equal(restored.run("settings['cyl-rama-height']"),2500);
    assert.equal(restored.run("settings['cyl-rama-reflectivity']"),.44);
    for(const endpoint of [0,1]){
        restored.change('cyl-rama-building-coverage',endpoint);
        assert.equal(page(restored.saved).run("settings['cyl-rama-building-coverage']"),endpoint);
    }
    restored.controls.get('reset').onclick();restored.controls.get('reset').fire('click');
    assert.equal(page(restored.saved).run("settings['cyl-rama-building-coverage']"),1);
});

test('higher precision defaults off, persists globally across modes and survives scene resets',()=>{
    const current=page();assert.equal(current.controls.get('high-precision').checked,false);
    current.change('high-precision',true);
    const restored=page(current.saved);assert.equal(restored.controls.get('high-precision').checked,true);
    for(const mode of ['cylinder','spectrum']){
        restored.change('render-mode',mode);
        restored.controls.get('reset').onclick();restored.controls.get('reset').fire('click');
        assert.equal(page(restored.saved).controls.get('high-precision').checked,true);
    }
    restored.change('high-precision',false);
    assert.equal(page(restored.saved).controls.get('high-precision').checked,false);
});

test('axial and radial navigation preserves the other cylindrical coordinates near Rama bowls',()=>{
    const current=page();current.change('render-mode','cylinder');current.change('cyl-inside',true);current.change('cyl-style','9');
    const hold=(key,time)=>current.run(`cameraKeys.add('${key}');stepInsideCamera(${time});cameraKeys.clear();`);
    current.run('insideCamera.position=[3600,21000,4800]');
    hold('w',30);
    assert.equal(current.run('insideCamera.position[0]'),3600);assert.equal(current.run('insideCamera.position[2]'),4800);
    assert.ok(Math.abs(current.run('insideCamera.position[1]')-(15000+Math.sqrt(9990**2-6000**2)))<1e-7);
    current.run('insideCamera.position=[3600,21000,4800]');hold('r',30);
    assert.equal(current.run('insideCamera.position[1]'),21000);
    assert.ok(Math.abs(current.run('insideCamera.position[0]/insideCamera.position[2]')-.75)<1e-10);
    assert.ok(Math.abs(current.run('Math.hypot(insideCamera.position[0],insideCamera.position[2])')-Math.sqrt(9990**2-6000**2))<1e-7);
    hold('f',30);assert.equal(current.run('JSON.stringify(insideCamera.position)'),'[0,21000,0]');
});

test('cylinder-referenced up is independent of saved camera roll frame and yaw stays in the camera horizontal plane',()=>{
    const current=page();current.change('render-mode','cylinder');current.change('cyl-inside',true);
    current.run('insideCamera.forward=unit3([.2,1,.3]);insideCamera.up=[1,0,0]');
    current.change('cyl-camera-roll',30);
    const expected=current.run('JSON.stringify(insideCameraBasis())');
    current.run('insideCamera.up=[0,0,1]');assert.equal(current.run('JSON.stringify(insideCameraBasis())'),expected);
    current.run("var priorUp=insideCameraBasis().up;cameraKeys.add('a');stepInsideCamera(.5);cameraKeys.clear()");
    assert.ok(Math.abs(current.run('dot3(insideCamera.forward,priorUp)'))<1e-10);
    current.change('cyl-camera-roll',0);current.run('insideCamera.forward=[0,0,1]');
    for(const value of JSON.parse(current.run('JSON.stringify(insideCameraBasis())')).up)assert.ok(Number.isFinite(value));
    assert.ok(Math.abs(current.run('dot3(insideCameraBasis().up,insideCamera.forward)'))<1e-10);
});

test('island cities use mainland tile dimensions and adapt their lattice to column/ring controls',()=>{
    const current=page();
    for(const columns of [8,32,128,512])for(const rings of [4,20,96,384]){
        current.change('cyl-rama-columns',columns);current.change('cyl-rama-rings',rings);
        const metrics=JSON.parse(current.run('JSON.stringify(ramaCityMetrics())'));
        const blocks=JSON.parse(current.run('JSON.stringify(ramaBlockMetrics())'));
        const angle=current.run('ramaColumnLayout(0).halfAngle');
        assert.ok(Math.abs(metrics.widthX-2*(Math.sin(angle)-blocks.gap*.5)/Math.cos(angle))<1e-12);
        assert.ok(Math.abs(metrics.widthY-blocks.axialWidth)<1e-12);
        assert.equal(metrics.columns%2,1);assert.equal(metrics.rows%2,1);
        assert.equal(metrics.vertexCount,3*metrics.columns*metrics.rows*4*36);
        assert.ok(metrics.widthX>0&&metrics.widthY>0);
    }
    current.change('cyl-rama-columns',512);current.change('cyl-rama-rings',384);
    assert.ok(current.run('ramaCityMetrics().columns')>1);assert.ok(current.run('ramaCityMetrics().rows')>1);
});

test('south-spike blue glow has independent saved brightness, endpoints and reset',()=>{
    const current=page();current.change('render-mode','cylinder');current.change('cyl-style','9');
    current.change('cyl-rama-spike-glow',1.73);current.change('cyl-rama-edge-glow',.23);
    assert.equal(current.outputs.get('output[for="cyl-rama-spike-glow"]').value,'1.73×');
    const restored=page(current.saved);
    assert.equal(restored.run("settings['cyl-rama-spike-glow']"),1.73);
    assert.equal(restored.run("settings['cyl-rama-edge-glow']"),.23);
    for(const endpoint of [0,3]){
        restored.change('cyl-rama-spike-glow',endpoint);
        assert.equal(page(restored.saved).run("settings['cyl-rama-spike-glow']"),endpoint);
    }
    restored.controls.get('reset').onclick();restored.controls.get('reset').fire('click');
    assert.equal(page(restored.saved).run("settings['cyl-rama-spike-glow']"),.3);
});

test('Spectrum plugin checkbox additions persist per scene and reset to plugin defaults',()=>{
    const current=page({pluginId:'spectrum',state:{controls:{}}});
    assert.equal(current.controls.get('spectrum-invert-palette').checked,false);
    current.change('spectrum-invert-palette',true);
    assert.equal(current.saved.state.controls['spectrum-invert-palette'],true);
    const restored=page(current.saved);
    assert.equal(restored.controls.get('spectrum-invert-palette').checked,true);
    restored.controls.get('reset').onclick();
    restored.controls.get('reset').fire('click');
    assert.equal(restored.controls.get('spectrum-invert-palette').checked,false);
    assert.equal(restored.saved.state.controls['spectrum-invert-palette'],false);
});

test('application control API uses physical values and validates a whole batch before changing settings',()=>{
    const current=page();
    const descriptions=JSON.parse(current.run('JSON.stringify(studio.describeControls())'));
    assert.ok(descriptions.some(control=>control.id==='cyl-roughness'&&control.type==='number'));
    const set=values=>current.run(`studio.setParameters(${JSON.stringify(values)})`);
    set({'cyl-style':'7','cyl-roughness':.0002});
    assert.equal(current.saved.state.controls['cyl-roughness'],.0002);
    assert.throws(()=>set({'cyl-x':.1,'cyl-style':'999'}),/selector option/);
    assert.equal(current.saved.state.controls['cyl-x'],0,'invalid batch must not partially apply');
    assert.throws(()=>set({'render-mode':'spectrum'}),/unavailable/);
    assert.throws(()=>set({'cyl-inside':true}),/unavailable/);
    assert.throws(()=>set({'cyl-roughness':-1}),/bounds/);
    assert.throws(()=>set({'cyl-axis-x':'false'}),/boolean/);
    set({'cyl-axis-x':false});
    assert.equal(current.saved.state.controls['cyl-axis-x'],false);
    current.change('render-mode','spectrum');
    set({'spectrum-invert-palette':true});
    assert.equal(current.saved.state.controls['spectrum-invert-palette'],true);
});
