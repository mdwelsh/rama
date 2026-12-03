function createStudioBridge(onChange) {
// Runs in the same lexical scope as the renderer. No browser storage is read or
// written: the studio owns project state and persists it through the local API.
const numericControls = Object.keys(defaults);
const controlRoots = [$('dock'), $('export-controls'), $('player-controls')].filter(Boolean);
const allControls = selector => [...new Set(controlRoots.flatMap(root => [...(root.querySelectorAll?.(selector) ?? [])]))];
const optionControls = allControls('select,input[type="checkbox"],input[type="color"],input[type="text"],textarea');
window.ramaExportControls = () => allControls('input,select,textarea,button');
let applyingProject = false, pendingPlayback = null, currentPluginId = $('render-mode').value;
const emptyBeat = () => ({pulse:0,wave:0,radius:0,id:0,age:0,strength:0});

function capturePlugin(pluginId) {
    const definition=pluginFor(pluginId);
    if(!definition)return structuredClone(unavailableState);
    const declared = (plugin,id) => plugin.parameters.some(parameter=>parameter.id===id)||Object.hasOwn(plugin.defaults??{},id)||Object.hasOwn(plugin.numericDefaults??{},id);
    const owns = id => declared(definition,id) || (!plugins.some(plugin=>plugin.family!==definition.family&&declared(plugin,id)) &&
        (definition.family==='cylinder'?id.startsWith('cyl-'):definition.family==='spectrum'?!id.startsWith('cyl-'):false));
    const controls = {};
    for (const id of numericControls) if (owns(id)) controls[id] = settings[id];
    for (const control of optionControls) {
        if (['render-mode','high-precision'].includes(control.id) || !owns(control.id)) continue;
        controls[control.id] = control.type === 'checkbox' ? control.checked : control.value;
    }
    if (definition.family !== 'cylinder') return {controls,...definition.captureState?.()};
    controls['cyl-inside'] = definition.defaults?.['cyl-inside']??false;
    return {controls,
        camera: {position:[...insideCamera.position],forward:[...insideCamera.forward],up:[...insideCamera.up]},
        rotation: {time:cylinderRotation.time,angles:[...cylinderRotation.angles]},
        orbit: {time:cylinderOrbit.time,angle:cylinderOrbit.angle},
        insideOrbit: {time:cylinderInsideOrbit.time,angle:cylinderInsideOrbit.angle}};
}
// Capture HTML/numeric defaults once; missing fields in a new instance never
// inherit values from the previously selected instance.
let unavailableState={controls:{}};
const initialStates=Object.fromEntries(plugins.map(plugin=>{const state=capturePlugin(plugin.id);Object.assign(state.controls,plugin.defaults??{});return [plugin.id,state];}));
// The retained renderer shares one cylinder branch; scene identity fixes its view.
$('reset').onclick=()=>applyPlugin(currentPluginId,initialStates[currentPluginId]??{controls:{}});
function applyPlugin(pluginId, state) {
    applyingProject = true;
    try {
        cameraKeys.clear();automationCurves={};
        const definition=pluginFor(pluginId);
        activePluginId=currentPluginId=pluginId;
        if(!definition){unavailableState=structuredClone(state);updateRenderMode();return;}
        definition.updateControls?.(sceneControlContext());
        const baseline = structuredClone(initialStates[pluginId]);
        const values = {...baseline.controls,...state.controls,...(definition.family==='cylinder'?{'cyl-inside':definition.defaults?.['cyl-inside']??false}:{})};
        currentPluginId = pluginId;
        $('render-mode').value = definition.family;
        const owns = id => Object.hasOwn(baseline.controls,id);
        // Set all values before dependencies and use physical roughness units.
        for (const id of numericControls.filter(owns)) {
            const control = $(id), value = values[id];
            if (typeof value !== 'number' || !Number.isFinite(value)) continue;
            const minimum = id === 'eq-bands' ? 3 : Number(control.min);
            const maximum = Number(control.max), step = Number(control.step);
            let bounded = Math.max(minimum,Math.min(maximum,value));
            if (step > 0) bounded = Number((minimum + Math.round((bounded-minimum)/step)*step).toPrecision(12));
            control.value = settingToControl(id,Math.max(minimum,Math.min(maximum,bounded)));
            settings[id] = controlToSetting(id,Number(control.value));
        }
        for (const control of optionControls.filter(control => owns(control.id))) {
            const value = values[control.id];
            if (control.type === 'checkbox' && typeof value === 'boolean') control.checked = value;
            else if (typeof value === 'string' && (control.tagName !== 'SELECT' || [...control.options].some(option => option.value === value))) control.value = value;
        }
        if(definition.family==='cylinder') $('cyl-inside').checked=definition.defaults?.['cyl-inside']??false;
        for (const id of numericControls.filter(owns)) $(id).oninput();
        for (const control of optionControls.filter(control => owns(control.id))) control.onchange?.();
        if (definition.family==='cylinder') {
            Object.assign(cylinderRotation, structuredClone(state.rotation ?? baseline.rotation), {speed:settings['cyl-speed'],axes:['x','y','z'].map(axis=>$('cyl-axis-'+axis).checked)});
            Object.assign(cylinderOrbit, structuredClone(state.orbit ?? baseline.orbit), {speed:settings['cyl-orbit']});
            Object.assign(cylinderInsideOrbit, structuredClone(state.insideOrbit ?? baseline.insideOrbit), {speed:$('cyl-inside-orbit').checked?settings['cyl-inside-orbit-speed']:0});
            restoreInsideCamera(state.camera ?? baseline.camera);
        }
        updateRenderMode();
        definition.updateControls?.(sceneControlContext());
        definition.restoreState?.(state,sceneControlContext());
        // Scene changes during offline export must not unlock dependent controls.
        if(exportState.active)for(const control of allControls('input,select,textarea,button'))if(control.id!=='export-cancel')control.disabled=true;
    } finally { applyingProject = false; }
}
function notifyProject(event) { pluginFor(currentPluginId)?.updateControls?.(sceneControlContext()); if(event?.target?.closest?.('[data-timeline-view]'))return; if (!applyingProject && !exportState.active) onChange(event?.target?.id); }
window.derelictSaveSettings = notifyProject;
for (const root of controlRoots) for (const event of ['input','change']) root.addEventListener(event,notifyProject);
$('reset').addEventListener('click',notifyProject);
for (const event of ['pause','seeked']) music.addEventListener(event,notifyProject);
music.addEventListener('loadedmetadata', () => {
    if (pendingPlayback === null) return;
    music.currentTime = Math.max(0,Math.min(pendingPlayback, music.duration || 0));
    pendingPlayback = null;
    updatePlayer();
});
function applyAutomation(values, motion = {}, curves = {}) {
        automationCurves=curves;
        applyingProject=true;
        try {
            for(const [id,value] of Object.entries(values)){
                if(!numericControls.includes(id)||!Number.isFinite(value)||settings[id]===value)continue;
                settings[id]=value;
                $(id).value=settingToControl(id,value);
                document.querySelector(`output[for="${id}"]`).value=controlReadout(id);
            }
            if('sides' in values||'eq-bands' in values)updateBandBounds();
            if(motion.rotation)Object.assign(cylinderRotation,structuredClone(motion.rotation),{speed:settings['cyl-speed']});
            if(motion.orbit)Object.assign(cylinderOrbit,structuredClone(motion.orbit),{speed:settings['cyl-orbit']});
            if(motion.insideOrbit)Object.assign(cylinderInsideOrbit,structuredClone(motion.insideOrbit),{speed:$('cyl-inside-orbit').checked?settings['cyl-inside-orbit-speed']:0});
        } finally { applyingProject=false; }
    }
return {
    capture: () => ({state:capturePlugin(currentPluginId),playbackTime:pendingPlayback??music.currentTime,
        clipRange:window.derelictExportRange.get(),highPrecision:$('high-precision').checked}),
    applyPlugin,
    beginTransition() {
        const pluginId=currentPluginId,state=capturePlugin(pluginId),keys=[...cameraKeys],curves=automationCurves;
        const disabled=allControls('input,select,textarea,button').map(control=>[control,control.disabled]);
        return {state,apply:applyPlugin,restore(){
            applyPlugin(pluginId,state);
            applyAutomation(Object.fromEntries(Object.entries(state.controls).filter(([id,value])=>numericControls.includes(id)&&typeof value==='number')),state,curves);
            if(pluginFor(pluginId)?.family==='cylinder'){
                cylinderRotation.speed=settings['cyl-speed'];cylinderOrbit.speed=settings['cyl-orbit'];
                cylinderInsideOrbit.speed=$('cyl-inside-orbit').checked?settings['cyl-inside-orbit-speed']:0;
            }
            if(!exportState.active)for(const key of keys)cameraKeys.add(key);
            for(const [control,value] of disabled)control.disabled=value;
        }};
    },
    applyAutomation,
    setExportPreparation(prepare){window.derelictPrepareExport=prepare;},
    setSceneResolver(resolve) { prepareSceneFrame=resolve; },
    pause() { music.pause(); },
    async setPlaying(playing) {
        if(exportState.active)throw new Error('Playback is locked during export.');
        if(playing)await music.play();else music.pause();
        updatePlayer();
    },
    seek(time) {
        if(exportState.active)throw new Error('Seeking is locked during export.');
        if(!Number.isFinite(music.duration)||time<0||time>music.duration)throw new Error('Seek time is outside the loaded audio.');
        pendingPlayback=null;music.currentTime=time;updatePlayer();
    },
    describeControls() {
        const definition=pluginFor(currentPluginId),state=capturePlugin(currentPluginId);
        if(!definition)return [];
        return Object.entries(state.controls).flatMap(([id,value])=>{
            const control=document.getElementById(id);if(!control)return [];
            const parameter=definition?.parameters.find(parameter=>parameter.id===id);
            const numeric=numericControls.includes(id);
            return [{id,name:parameter?.name??(control.closest?.('label')?.textContent?.trim().slice(0,120)||id),
                type:numeric?'number':control.type==='checkbox'?'boolean':control.type==='color'?'color':control.tagName==='SELECT'?'select':'string',
                value,disabled:control.disabled||id==='cyl-inside',
                ...(numeric?{min:parameter?.min??Number(control.min),max:parameter?.max??Number(control.max),step:parameter?.step??Number(control.step)}:{}),
                ...(control.tagName==='SELECT'?{options:[...control.options].map(option=>({value:option.value,label:option.textContent??option.value}))}:{})}];
        });
    },
    setParameters(values) {
        if(exportState.active)throw new Error('Parameters are locked during export.');
        const controls=new Map(this.describeControls().map(control=>[control.id,control]));
        // Validate the complete batch before triggering any UI handlers.
        for(const [id,value] of Object.entries(values)){
            const control=controls.get(id);
            if(!control||control.disabled)throw new Error('Control is unavailable or disabled: '+id);
            if(control.type==='number'){
                if(typeof value!=='number'||!Number.isFinite(value)||value<control.min||value>control.max)throw new Error('Numeric value is outside control bounds: '+id);
                if(control.step>=1&&Math.abs((value-control.min)/control.step-Math.round((value-control.min)/control.step))>1e-6)throw new Error('Control requires a discrete step: '+id);
            }else if(control.type==='boolean'){
                if(typeof value!=='boolean')throw new Error('Control requires a boolean: '+id);
            }else{
                if(typeof value!=='string'||value.length>2000)throw new Error('Control requires a string: '+id);
                if(control.type==='select'&&!control.options.some(option=>option.value===value))throw new Error('Invalid selector option: '+id);
                if(control.type==='color'&&!/^#[0-9a-f]{6}$/i.test(value))throw new Error('Control requires a six-digit hex color: '+id);
            }
        }
        for(const [id,value] of Object.entries(values)){
            const control=$(id),numeric=numericControls.includes(id);
            if(control.type==='checkbox')control.checked=value;
            else control.value=numeric?settingToControl(id,value):value;
            if(control.dispatchEvent)control.dispatchEvent(new Event(numeric?'input':'change',{bubbles:true}));
            else{ // Minimal controller-test DOMs have no native event dispatcher.
                if(numeric)control.oninput?.();else control.onchange?.();
                notifyProject({target:control});
            }
        }
    },
    setSceneEnabled(enabled) { sceneEnabled=enabled;cameraKeys.clear();updatePlayer(); },
    timelineState: () => ({...timelineBounds(),duration:Number.isFinite(music.duration)?music.duration:0,
        time:exportState.active?exportState.time:music.currentTime,paused:music.paused,exporting:exportState.active}),
    setTimelineView: applyTimelineView,
    setOutput(highPrecision) { $('high-precision').checked = highPrecision; },
    setEditor(editor) {
        pendingPlayback = editor.playbackTime;
        if (Number.isFinite(music.duration)) { music.currentTime = Math.min(pendingPlayback,music.duration); pendingPlayback=null; }
        window.derelictExportRange.restore(editor.clipRange); updatePlayer();
    },
    setAudio(url) {
        applyingProject=true;
        try {
            music.pause(); pendingPlayback=null;Object.assign(timelineView,{start:0,end:null});
            if (url) music.src=url; else music.removeAttribute('src');
            music.load(); $('music-message').hidden=true;
            window.derelictExportRange.restore({start:0,end:null});
        } finally { applyingProject=false; }
    },
    setAnalysis(analysis) {
        spectrumRuntime.setAnalysis(analysis);
    },
    get ready() { return renderer !== null; },
    get exporting() { return exportState.active; },
};

}
