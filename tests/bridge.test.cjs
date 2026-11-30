'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {page,read}=require('./helpers/engine.cjs');

const json=value=>JSON.parse(JSON.stringify(value));
test('project adapter isolates plugin instances and restores physical settings, camera and anchors',()=>{
    const p=page();
    const apply=(id,state)=>p.run(`studio.applyPlugin(${JSON.stringify(id)},${JSON.stringify(state)})`);
    apply('cylinder',{controls:{'cyl-style':'7','cyl-roughness':.00013,'cyl-speed':0,'cyl-axis-x':false,'cyl-axis-z':true},
        camera:{position:[100,200,300],forward:[0,1,0],up:[0,0,1]},rotation:{time:10,angles:[1,2,3]},orbit:{time:5,angle:2}});
    const first=json(p.run('studio.capture().state'));
    assert.ok(Math.abs(first.controls['cyl-roughness']-.00013)<1e-10);
    assert.deepEqual(first.camera.position,[100,200,300]);
    assert.deepEqual(first.rotation,{time:10,angles:[1,2,3]});
    assert.equal(p.run('notifications'),0,'restoring must not save intermediate settings');
    apply('cylinder',{controls:{}});
    assert.equal(p.run("settings['cyl-roughness']"),.35);
    assert.equal(p.controls.get('cyl-style').value,'0');
    apply('spectrum',{controls:{sides:5,'eq-bands':16,gain:2,geometry:'spires','beat-mode':'laser'}});
    assert.equal(p.run('settings.gain'),2);
    assert.equal(p.controls.get('eq-bands').value,16);
    assert.equal(p.controls.get('spire-height').disabled,false);
    apply('cylinder',first);
    assert.deepEqual(json(p.run('studio.capture().state')),first);
    p.change('cyl-glow',1.2);
    assert.equal(p.run('notifications'),1,'edits notify the project owner');
    assert.equal(p.store.size,0,'the project adapter never writes localStorage');
});
test('adapter round trips every parameter, including hidden and disabled controls',()=>{
    const p=page();
    for(const mode of p.run('plugins.map(plugin=>plugin.id)')){
        p.run(`studio.applyPlugin('${mode}',{controls:{}})`);
        const original=json(p.run('studio.capture().state'));
        for(const [id,value] of Object.entries(original.controls)){
            const control=p.controls.get(id);
            if(typeof value==='number'){
                const min=Number(control.min),max=Number(control.max);
                p.change(id,id==='cyl-roughness'?.0000003:max);
            }else if(typeof value==='boolean')p.change(id,!value);
            else if(control.options.length>1)p.change(id,control.options.at(-1).value);
        }
        const saved=json(p.run('studio.capture().state'));
        p.run(`studio.applyPlugin('${mode}',{controls:{}})`);
        p.run(`studio.applyPlugin('${mode}',${JSON.stringify(saved)})`);
        const restored=json(p.run('studio.capture().state'));
        assert.deepEqual(restored,saved,mode);
        assert.equal(Object.keys(restored.controls).length,Object.keys(original.controls).length);
    }
});
test('pending audio metadata preserves saved playhead; export frames never dirty project state',()=>{
    const p=page(new Map(),{duration:NaN});
    p.run('studio.setEditor({playbackTime:37,clipRange:{start:2,end:8}})');
    assert.equal(p.run('studio.capture().playbackTime'),37);
    p.music.duration=60;p.music.fire('loadedmetadata');
    assert.equal(p.music.currentTime,37);
    assert.deepEqual(json(p.run('studio.capture().clipRange')),{start:2,end:8});
    p.run('exportState.active=true;exportState.time=123;window.derelictSaveSettings()');
    assert.equal(p.run('notifications'),0);
    assert.equal(p.run('studio.capture().playbackTime'),37);
});

test('spectrum control tabs leave the project Scenes and Audio tabs untouched',()=>{
    const p=page();
    p.run("studio.applyPlugin('spectrum',{controls:{}});selectControlTab($('tab-shape'));");
    assert.equal(p.controls.get('tab-shape').getAttribute('aria-selected'),'true');
    assert.equal(p.controls.get('panel-shape').hidden,false);
    assert.equal(p.foreignTabs[0].getAttribute('aria-selected'),'true');
    assert.equal(p.foreignTabs[1].getAttribute('aria-selected'),null);
});
test('the old dock toggle cannot hide sidebar-mounted scene controls',()=>{
    const p=page();
    p.controls.get('dock').dataset.sidebar='true';
    p.run('toggleDock()');
    assert.equal(p.controls.get('dock').hidden,false);
    p.change('gain',1.5);
    assert.equal(p.run('notifications'),1);
    assert.equal(p.run('settings.gain'),1.5);
});

test('the bottom scrubber and Export precision controls notify project persistence outside the scene dock',()=>{
    const p=page();
    const seek=p.controls.get('music-seek');seek.value='23.5';seek.oninput();
    p.controls.get('player-controls').fire('input',{target:seek});
    assert.equal(p.run('studio.capture().playbackTime'),23.5);
    assert.equal(p.run('notifications'),1);
    const precision=p.controls.get('high-precision');precision.checked=true;
    p.controls.get('export-controls').fire('change',{target:precision});
    assert.equal(p.run('studio.capture().highPrecision'),true);
    assert.equal(p.run('notifications'),2);
    const end=p.controls.get('clip-end');end.value='30';end.oninput();
    p.controls.get('player-controls').fire('input',{target:end});
    assert.equal(p.run('studio.capture().clipRange.end'),30);
    assert.equal(p.run('notifications'),3);
});
test('fullscreen targets the video viewer and toggles out of fullscreen',async()=>{
    const p=page();let enters=0,exits=0;
    const query=p.document.querySelector;
    p.document.querySelector=selector=>selector==='[data-rama-viewer]'?{requestFullscreen:async()=>{enters++;}}:query(selector);
    await p.run('fullscreen()');
    assert.equal(enters,1);
    p.document.fullscreenElement={};p.document.exitFullscreen=async()=>{exits++;};
    await p.run('fullscreen()');
    assert.equal(exits,1);
});
test('the export control registry includes scene, transport and output controls without duplicates',()=>{
    const p=page();
    const groups={dock:['gain','reset'], 'player-controls':['music-play','music-seek','clip-start','clip-end'], 'export-controls':['high-precision','export-png','export-video','export-cancel']};
    for(const [root,ids] of Object.entries(groups))p.controls.get(root).querySelectorAll=()=>ids.map(id=>p.controls.get(id));
    const ids=Array.from(p.window.ramaExportControls(),control=>control.id);
    assert.deepEqual(ids,['gain','reset','high-precision','export-png','export-video','export-cancel','music-play','music-seek','clip-start','clip-end']);
    assert.equal(new Set(ids).size,ids.length);
});

test('export cancellation restores controls moved into the player and Export tab',async()=>{
    const p=page();let controlQueries=0;
    const query=p.window.ramaExportControls;
    p.window.ramaExportControls=()=>{controlQueries++;return query();};
    p.run('renderer={render(){},preview(){}};canvas.toBlob=callback=>{window.pendingPng=callback};');
    p.music.currentTime=23;p.music.paused=false;p.run('studio.setTimelineView(20,30)');
    const exporting=p.controls.get('export-png-1080').onclick();
    assert.equal(controlQueries,1);
    assert.equal(p.controls.get('music-play').disabled,true);
    assert.equal(p.controls.get('music-seek').disabled,true);
    assert.equal(p.controls.get('high-precision').disabled,true);
    assert.equal(p.controls.get('export-cancel').disabled,false);
    p.controls.get('export-cancel').onclick();
    p.window.pendingPng({});await exporting;
    assert.equal(p.controls.get('music-play').disabled,false);
    assert.equal(p.controls.get('music-seek').disabled,false);
    assert.equal(p.controls.get('high-precision').disabled,false);
    assert.equal(p.music.currentTime,23);
    assert.equal(p.music.paused,false);
    assert.match(p.controls.get('export-message').textContent,/cancelled/);
    assert.equal(p.run('studio.timelineState().start'),20);
    assert.equal(p.run('studio.timelineState().end'),30);
});

test('waveform progress follows source seeking and restores after export timestamps',()=>{
    const p=page(),properties=new Map();
    p.controls.get('timeline').style.setProperty=(name,value)=>properties.set(name,value);
    p.music.duration=100;p.music.currentTime=25;
    p.run('updatePlayer()');assert.equal(properties.get('--playhead'),'25%');
    p.run('exportState.active=true;exportState.time=60;updatePlayer()');
    assert.equal(properties.get('--playhead'),'60%');
    assert.equal(p.run('studio.capture().playbackTime'),25);
    p.run('exportState.active=false;updatePlayer()');
    assert.equal(properties.get('--playhead'),'25%');
});

test('zoomed seeking maps timeline clicks and slider values to absolute audio time',()=>{
    const p=page(new Map(),{duration:100});p.music.currentTime=40;
    p.run('studio.setTimelineView(25,50)');
    assert.equal(p.controls.get('music-seek').min,25);assert.equal(p.controls.get('music-seek').max,50);
    const slider=p.controls.get('music-seek');slider.value=32.5;slider.oninput();
    assert.equal(p.music.currentTime,32.5);
    p.controls.get('timeline').getBoundingClientRect=()=>({left:0,width:109});
    p.controls.get('timeline').fire('pointerdown',{target:{tagName:'DIV'},clientX:54.5});
    assert.equal(p.music.currentTime,37.5);
    assert.equal(p.run('studio.capture().playbackTime'),37.5);
});
test('zoom clips the selection visually while retaining global export endpoints',()=>{
    const p=page(new Map(),{duration:100});
    p.run('window.derelictExportRange.restore({start:10,end:80});studio.setTimelineView(25,50)');
    assert.equal(p.controls.get('clip-start').hidden,true);assert.equal(p.controls.get('clip-end').hidden,true);
    assert.deepEqual(json(p.run('studio.capture().clipRange')),{start:10,end:80});
    assert.equal(p.controls.get('clip-selection').style.left,'0%');assert.equal(p.controls.get('clip-selection').style.width,'100%');
    p.run('studio.setTimelineView(0,100)');
    assert.equal(p.controls.get('clip-start').hidden,false);assert.equal(p.controls.get('clip-end').hidden,false);
    assert.equal(p.controls.get('clip-selection').style.left,'10%');assert.equal(p.controls.get('clip-selection').style.width,'70%');
});
test('zoom is editor-only, keeps offscreen playheads offscreen, and freezes during exports',()=>{
    const p=page(new Map(),{duration:100});p.music.currentTime=10;
    p.run('studio.setTimelineView(25,50)');
    assert.equal(p.controls.get('music-seek').style.visibility,'hidden');
    assert.equal(p.run('notifications'),0);assert.equal(p.music.currentTime,10);
    p.run('exportState.active=true;studio.setTimelineView(0,100)');
    assert.equal(p.run('studio.timelineState().start'),25);
    assert.equal(p.run('studio.timelineState().end'),50);
    assert.equal(p.run('studio.capture().playbackTime'),10);
});

test('scrubber zoom and scroll controls do not create project edits',()=>{
    const p=page();
    p.controls.get('player-controls').fire('input',{target:{closest:()=>({})}});
    assert.equal(p.run('notifications'),0);
});

test('empty-scene mode disables exports, clears held camera input and preserves the scene state',()=>{
    const p=page();
    p.run('renderer={};cameraKeys.add("w");studio.setSceneEnabled(false)');
    assert.equal(p.run('sceneEnabled'),false);
    assert.equal(p.run('cameraKeys.size'),0);
    for(const id of ['export-video','export-png','export-png-1080'])assert.equal(p.controls.get(id).disabled,true);
    const before=json(p.run('studio.capture().state'));
    p.run('studio.setSceneEnabled(true)');
    assert.deepEqual(json(p.run('studio.capture().state')),before);
    assert.equal(p.controls.get('export-png').disabled,false);
});

test('export scene restores keep dependent controls locked and suppress project notifications',()=>{
    const p=page();
    p.run('exportState.active=true;studio.applyPlugin("spectrum",{controls:{}})');
    for(const control of p.window.ramaExportControls())if(control.id!=='export-cancel')assert.equal(control.disabled,true,control.id);
    assert.equal(p.run('notifications'),0);
    p.run('studio.applyPlugin("cylinder",{controls:{"cyl-inside":true,"cyl-style":"9"}})');
    for(const control of p.window.ramaExportControls())if(control.id!=='export-cancel')assert.equal(control.disabled,true,control.id);
    assert.equal(p.run('notifications'),0);
});

test('actual render entry resolves every offline frame timestamp and preview restoration',async()=>{
    const p=page(new Map(),{duration:1}),controller=read('visualizer.js');
    const start=controller.indexOf('    function renderFrame(seconds,width,height) {');
    const end=controller.indexOf('    function renderPreview',start);
    p.run(`
      const resolved=[],maxDimension=4096,sceneRenderers=new Map();
      const gl={bindFramebuffer(){},viewport(){},disable(){},clearColor(){},clear(){}};
      ${controller.slice(controller.indexOf('    function renderSceneFrame('),controller.indexOf('        const highPrecision=configureTargets'))} }
      ${controller.slice(start,end)}
      studio.setSceneResolver((time,exporting)=>{resolved.push([time,exporting]);sceneEnabled=false;});
      renderer={render:renderFrame,preview(){renderFrame(music.currentTime,2,2)}};
      var VideoFrame=class{constructor(canvas,options){this.options=options;}close(){}};
      var VideoEncoder=class{
        static async isConfigSupported(config){return {supported:true,config};}
        constructor(callbacks){this.callbacks=callbacks;this.state='configured';this.encodeQueueSize=0;}
        configure(){} encode(frame){this.callbacks.output(frame,{});}async flush(){} close(){this.state='closed';}
      };
      window.DerelictMp4=class{add(){}finish(){return {};}};
      var URL={createObjectURL(){return 'test:';},revokeObjectURL(){}};
      document.createElement=()=>({click(){},remove(){}});document.body={appendChild(){}};
      const actualTimeout=setTimeout;setTimeout=(fn,ms)=>ms===60000?0:actualTimeout(fn,ms);
      window.derelictExportRange.restore({start:0,end:.1});
    `);
    p.music.currentTime=.7;
    await p.controls.get('export-video').onclick();
    const frames=json(p.run('resolved'));
    assert.equal(frames.length,7);
    for(let i=0;i<6;i++){assert.equal(frames[i][0],i/60);assert.equal(frames[i][1],true);}
    assert.deepEqual(frames[6],[.7,false]);
    assert.equal(p.music.currentTime,.7);
    assert.match(p.controls.get('export-message').textContent,/6 frames/);
});


test('cut flag and handle pointer events never seek the underlying audio',()=>{
    const p=page(new Map(),{duration:100});
    p.music.currentTime=23;
    p.controls.get('timeline').getBoundingClientRect=()=>({left:0,width:109});
    for(const tagName of ['BUTTON','SPAN'])p.controls.get('timeline').fire('pointerdown',{target:{tagName,closest:()=>({})},clientX:54.5});
    assert.equal(p.music.currentTime,23);
});

test('automation applies physical numeric values and motion without notifications or unlocking exports',()=>{
    const p=page();
    p.run('studio.applyPlugin("cylinder",{controls:{}});exportState.active=true;studio.applyAutomation({"cyl-flow":.731,"cyl-roughness":.0016,"cyl-speed":12},{rotation:{time:5,angles:[1,2,3]}})');
    assert.equal(p.run('settings["cyl-flow"]'),.731);
    assert.equal(p.run('settings["cyl-roughness"]'),.0016);
    assert.ok(Math.abs(Number(p.controls.get('cyl-roughness').value)-.2)<1e-10);
    assert.deepEqual(json(p.run('cylinderAnglesAt(5)')),[1,2,3]);
    assert.equal(p.run('notifications'),0);
});


test('Inside and Outside Rama force their view, retain settings, and reset only the active mode',()=>{
    const p=page();
    p.run('studio.applyPlugin("inside-rama",{controls:{}})');
    assert.equal(p.controls.get('cyl-inside').checked,true);
    assert.equal(p.controls.get('cyl-style').value,'9');
    assert.equal(p.controls.get('cyl-inside-controls').hidden,false);
    assert.equal(p.controls.get('cyl-orbit-control').hidden,true);
    assert.equal(p.controls.get('cyl-rama-controls').hidden,false);
    assert.match(p.controls.get('reset').title,/Inside Rama/);
    p.change('cyl-rama-haze',.65);
    const inside=json(p.run('studio.capture().state'));
    p.run('studio.applyPlugin("cylinder",{controls:{"cyl-inside":true,"cyl-flow":1.2}})');
    assert.equal(p.controls.get('cyl-inside').checked,false);
    assert.equal(p.controls.get('cyl-style').value,'0');
    assert.equal(p.controls.get('cyl-inside-controls').hidden,true);
    assert.equal(p.controls.get('cyl-orbit-control').hidden,false);
    assert.equal(p.controls.get('cyl-rama-controls').hidden,true);
    assert.match(p.controls.get('reset').title,/Outside Rama/);
    const outside=json(p.run('studio.capture().state'));
    p.run(`studio.applyPlugin("inside-rama",${JSON.stringify(inside)})`);
    assert.equal(p.run('settings["cyl-rama-haze"]'),.65);
    p.controls.get('reset').onclick();p.controls.get('reset').fire('click');
    assert.equal(p.controls.get('cyl-inside').checked,true);
    assert.equal(p.controls.get('cyl-style').value,'9');
    assert.equal(p.controls.get('cyl-rama-controls').hidden,false);
    assert.equal(p.run('settings["cyl-rama-haze"]'),.15);
    p.run(`studio.applyPlugin("cylinder",${JSON.stringify(outside)})`);
    assert.ok(Math.abs(p.run('settings["cyl-flow"]')-1.2)<1e-10);
    assert.equal(p.controls.get('cyl-inside').checked,false);
});

test('temporary transition scenes restore camera keys, fractional automation and disabled controls without saving',()=>{
    const p=page();
    p.run(`studio.applyPlugin('inside-rama',{controls:{'cyl-style':'9'}});
      studio.applyAutomation({'cyl-flow':.731,'cyl-speed':12.345},{rotation:{time:5,angles:[1,2,3]}});
      cameraKeys.add('KeyW');
      var before=JSON.stringify(studio.capture());
      var disabledBefore=window.ramaExportControls().map(control=>control.disabled);
      var scope=studio.beginTransition();
      scope.apply('spectrum',{controls:{gain:2}});
      scope.apply('cylinder',{controls:{'cyl-flow':.2}});
      scope.restore();`);
    assert.equal(p.run('JSON.stringify(studio.capture())'),p.run('before'));
    assert.deepEqual(json(p.run('[...cameraKeys]')),['KeyW']);
    assert.deepEqual(json(p.run('window.ramaExportControls().map(control=>control.disabled)')),json(p.run('disabledBefore')));
    assert.equal(p.run('notifications'),0);
});

test('Space toggles playback globally once per press, including focused buttons, but respects editing and exports',()=>{
    const p=page();
    function press({editable=false,repeat=false,ctrlKey=false}={}){
      let prevented=false;
      p.document.fire('keydown',{key:' ',code:'Space',repeat,ctrlKey,target:{closest:selector=>editable&&selector.includes('input')?{}:null},preventDefault(){prevented=true;}});
      return prevented;
    }
    assert.equal(press(),true);assert.equal(p.music.paused,false);
    press({repeat:true});assert.equal(p.music.paused,false);
    press();assert.equal(p.music.paused,true);
    assert.equal(press({editable:true}),false);assert.equal(p.music.paused,true);
    press({ctrlKey:true});assert.equal(p.music.paused,true);
    p.run('exportState.active=true');press();assert.equal(p.music.paused,true);
    p.run('exportState.active=false;studio.setSceneEnabled(false)');press();assert.equal(p.music.paused,true);
});

test('Text restores multiline content and custom color and keeps them locked during transitions',()=>{
    const p=page(),text='Rama\nStudio '+ 'x'.repeat(150);
    p.run(`studio.applyPlugin('text',{controls:{'text-content':${JSON.stringify(text)},'text-custom-color':'#12abef','text-color':'custom','text-style':'flat'}})`);
    assert.equal(p.controls.get('text-content').value,text);
    assert.equal(p.controls.get('text-custom-color').value,'#12abef');
    assert.equal(p.controls.get('text-speed').label.hidden,true);
    assert.equal(p.controls.get('text-flat-color').label.hidden,false);
    assert.equal(p.controls.get('text-flat-color').value,'#12abef');
    p.run("const textTransition=studio.beginTransition();textTransition.apply('hypercube',{controls:{}});textTransition.restore()");
    assert.equal(p.controls.get('text-content').value,text);
    assert.equal(p.run('studio.capture().state.controls["text-custom-color"]'),'#12abef');
});

test('Slowness cube spin edits hold orientation at zero and survive scene switches',()=>{
    const p=page();p.music.currentTime=0;
    p.run("studio.applyPlugin('concrete',{controls:{'sl-cube-rotation':true,'sl-rotation-speed':10}})");
    p.music.currentTime=5;p.change('sl-rotation-speed',0);
    const saved=json(p.run('studio.capture().state'));
    assert.deepEqual(saved.rotation,{time:5,angles:[50,0,0]});
    p.run("studio.applyPlugin('sphere',{controls:{}})");
    p.run(`studio.applyPlugin('concrete',${JSON.stringify(saved)})`);
    assert.deepEqual(json(p.run('studio.capture().state')).rotation,saved.rotation);
    p.music.currentTime=10;p.change('sl-rotation-speed',20);
    assert.deepEqual(json(p.run('studio.capture().state')).rotation,{time:10,angles:[50,0,0]});
});

test('generic phase integrals follow automation and are restored after compositing',()=>{
    const p=page();
    p.run("studio.applyPlugin('hypercube',{controls:{}});studio.applyAutomation({'dp-cube-speed':2},{},{'dp-cube-speed':{base:1,points:[{time:0,value:0},{time:4,value:2}]}})");
    assert.equal(p.run("integrateControl('dp-cube-speed',0,4)"),4);
    p.run("const phases=studio.beginTransition();phases.apply('text',{controls:{}});phases.restore()");
    assert.equal(p.run("integrateControl('dp-cube-speed',0,4)"),4);
});

test('export cancellation during font preparation promptly restores playback and controls',async()=>{
    const p=page();
    p.run('renderer={render(){window.draws=(window.draws??0)+1},preview(){}};studio.setSceneEnabled(true);window.derelictPrepareExport=()=>new Promise(()=>{});');
    const exporting=p.controls.get('export-png').onclick();
    assert.equal(p.run('exportState.active'),true);
    p.controls.get('export-cancel').onclick();await exporting;
    assert.equal(p.run('exportState.active'),false);assert.equal(p.window.draws,undefined);
    assert.match(p.controls.get('export-message').textContent,/cancelled/);
    assert.equal(p.controls.get('text-content').disabled,false);
});


test('Text style color pickers are independent, restore with scenes/transitions, and reset to defaults',()=>{
    const p=page();p.run("studio.applyPlugin('text',{controls:{'text-color':'cyan'}})");
    const styles=['laser','flat','neon','outline'],colors=['#112233','#aabbcc','#123abc','#aa11ee'];
    for(const [index,style] of styles.entries()){
        p.change('text-style',style);
        for(const candidate of styles)assert.equal(p.controls.get(`text-${candidate}-color`).label.hidden,candidate!==style);
        const control=p.controls.get(`text-${style}-color`);control.value=colors[index];control.oninput();
        p.controls.get('dock').fire('input',{target:control});
    }
    const saved=json(p.run('studio.capture().state'));
    p.run("studio.applyPlugin('text',{controls:{}})");
    p.run(`studio.applyPlugin('text',${JSON.stringify(saved)})`);
    p.run("const colorTransition=studio.beginTransition();colorTransition.apply('cylinder',{controls:{}});colorTransition.restore()");
    for(const [index,style] of styles.entries()){
        p.change('text-style',style);
        assert.equal(p.controls.get(`text-${style}-color`).value,colors[index]);
        assert.equal(p.controls.get(`text-${style}-color-enabled`).checked,true);
    }
    p.controls.get('reset').onclick();
    for(const style of styles){assert.equal(p.controls.get(`text-${style}-color`).value,'#ff231c');assert.equal(p.controls.get(`text-${style}-color-enabled`).checked,false);}
    p.run("studio.applyPlugin('text',{controls:{'text-color':'custom','text-custom-color':'#334455'}})");
    for(const style of styles){assert.equal(p.controls.get(`text-${style}-color`).value,'#334455');assert.equal(p.controls.get(`text-${style}-color-enabled`).checked,false);}
});
