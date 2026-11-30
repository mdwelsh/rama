function createStudioBridge(onChange) {
// Runs in the same lexical scope as the renderer. No browser storage is read or
// written: the studio owns project state and persists it through the local API.
const numericControls = Object.keys(defaults);
const controlRoots = [$('dock'), $('export-controls'), $('player-controls')].filter(Boolean);
const allControls = selector => [...new Set(controlRoots.flatMap(root => [...(root.querySelectorAll?.(selector) ?? [])]))];
const optionControls = allControls('select,input[type="checkbox"]');
window.ramaExportControls = () => allControls('input,select,button');
let applyingProject = false, pendingPlayback = null, currentPluginId = $('render-mode').value;
const emptyBeat = () => ({pulse:0,wave:0,radius:0,id:0,age:0,strength:0});

function capturePlugin(pluginId) {
    const owns = id => pluginId !== 'spectrum' ? id.startsWith('cyl-') : !id.startsWith('cyl-');
    const controls = {};
    for (const id of numericControls) if (owns(id)) controls[id] = settings[id];
    for (const control of optionControls) {
        if (['render-mode','high-precision'].includes(control.id) || !owns(control.id)) continue;
        controls[control.id] = control.type === 'checkbox' ? control.checked : control.value;
    }
    if (pluginId === 'spectrum') return {controls};
    controls['cyl-inside'] = pluginId === 'inside-rama';
    return {controls,
        camera: {position:[...insideCamera.position],forward:[...insideCamera.forward],up:[...insideCamera.up]},
        rotation: {time:cylinderRotation.time,angles:[...cylinderRotation.angles]},
        orbit: {time:cylinderOrbit.time,angle:cylinderOrbit.angle},
        insideOrbit: {time:cylinderInsideOrbit.time,angle:cylinderInsideOrbit.angle}};
}
// Capture HTML/numeric defaults once; missing fields in a new instance never
// inherit values from the previously selected instance.
const initialStates = {spectrum:capturePlugin('spectrum'),cylinder:capturePlugin('cylinder')};
initialStates['inside-rama'] = structuredClone(initialStates.cylinder);
initialStates['inside-rama'].controls['cyl-inside'] = true;
initialStates['inside-rama'].controls['cyl-style'] = '9';
// The retained renderer shares one cylinder branch; scene identity fixes its view.
const resetControls = $('reset').onclick;
$('reset').onclick = () => {
    resetControls();
    if(currentPluginId === 'inside-rama') {
        $('cyl-inside').checked = true;
        $('cyl-style').value = '9';
        updateCylinderCameraMode();
    }
    updateRenderMode();
};
function applyPlugin(pluginId, state) {
    applyingProject = true;
    try {
        cameraKeys.clear();
        const baseline = structuredClone(initialStates[pluginId]);
        const values = {...baseline.controls,...state.controls};
        currentPluginId = pluginId;
        $('render-mode').value = pluginId === 'spectrum' ? 'spectrum' : 'cylinder';
        const owns = id => Object.hasOwn(baseline.controls,id);
        // Set all values before dependencies and use physical roughness units.
        for (const id of numericControls.filter(owns)) {
            const control = $(id), value = values[id];
            if (typeof value !== 'number' || !Number.isFinite(value)) continue;
            const minimum = id === 'eq-bands' ? 3 : Number(control.min);
            const maximum = Number(control.max), step = Number(control.step);
            let bounded = Math.max(minimum,Math.min(maximum,value));
            if (step > 0) bounded = minimum + Math.round((bounded-minimum)/step)*step;
            control.value = settingToControl(id,Math.max(minimum,Math.min(maximum,bounded)));
            settings[id] = controlToSetting(id,Number(control.value));
        }
        for (const control of optionControls.filter(control => owns(control.id))) {
            const value = values[control.id];
            if (control.type === 'checkbox' && typeof value === 'boolean') control.checked = value;
            else if (typeof value === 'string' && [...control.options].some(option => option.value === value)) control.value = value;
        }
        if(pluginId !== 'spectrum') $('cyl-inside').checked = pluginId === 'inside-rama';
        for (const id of numericControls.filter(owns)) $(id).oninput();
        for (const control of optionControls.filter(control => owns(control.id))) control.onchange?.();
        if (pluginId !== 'spectrum') {
            Object.assign(cylinderRotation, structuredClone(state.rotation ?? baseline.rotation), {speed:settings['cyl-speed'],axes:['x','y','z'].map(axis=>$('cyl-axis-'+axis).checked)});
            Object.assign(cylinderOrbit, structuredClone(state.orbit ?? baseline.orbit), {speed:settings['cyl-orbit']});
            Object.assign(cylinderInsideOrbit, structuredClone(state.insideOrbit ?? baseline.insideOrbit), {speed:$('cyl-inside-orbit').checked?settings['cyl-inside-orbit-speed']:0});
            restoreInsideCamera(state.camera ?? baseline.camera);
        }
        updateRenderMode();
        // Scene changes during offline export must not unlock dependent controls.
        if(exportState.active)for(const control of allControls('input,select,button'))if(control.id!=='export-cancel')control.disabled=true;
    } finally { applyingProject = false; }
}
function notifyProject(event) { if(event?.target?.closest?.('[data-timeline-view]'))return; if (!applyingProject && !exportState.active) onChange(event?.target?.id); }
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
function applyAutomation(values, motion = {}) {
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
        const pluginId=currentPluginId,state=capturePlugin(pluginId),keys=[...cameraKeys];
        const disabled=allControls('input,select,button').map(control=>[control,control.disabled]);
        return {state,apply:applyPlugin,restore(){
            applyPlugin(pluginId,state);
            applyAutomation(Object.fromEntries(Object.entries(state.controls).filter(([id,value])=>numericControls.includes(id)&&typeof value==='number')),state);
            if(pluginId!=='spectrum'){
                cylinderRotation.speed=settings['cyl-speed'];cylinderOrbit.speed=settings['cyl-orbit'];
                cylinderInsideOrbit.speed=$('cyl-inside-orbit').checked?settings['cyl-inside-orbit-speed']:0;
            }
            if(!exportState.active)for(const key of keys)cameraKeys.add(key);
            for(const [control,value] of disabled)control.disabled=value;
        }};
    },
    applyAutomation,
    setSceneResolver(resolve) { prepareSceneFrame=resolve; },
    pause() { music.pause(); },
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
        spectrum = analysis;
        samples = analysis?.samples ?? null;
        bandLevels = calibrateBands(spectrum,samples);
        beatAt = samples ? createBeatEffects(readLowEnd({...spectrum,samples})) : emptyBeat;
    },
    get ready() { return renderer !== null; },
    get exporting() { return exportState.active; },
};

}
