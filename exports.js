"use strict";
(() => {
    const MIN_CLIP=.1,FPS=60;
    const range={start:0,end:null};
    let job=null;
    const stamp=seconds=>`${Math.floor(seconds/60)}:${(seconds%60).toFixed(2).padStart(5,'0')}`;
    const fileStamp=seconds=>seconds.toFixed(2).replace('.','-');
    function videoSupported(){return typeof VideoEncoder!=='undefined'&&typeof VideoFrame!=='undefined'&&typeof window.DerelictMp4==='function';}
    const yieldToUI=()=>new Promise(resolve=>setTimeout(resolve,0));
    async function encoderConfig(){
        for(const codec of ['avc1.64002a','avc1.4d402a','avc1.42002a']){
            const config={codec,width:1920,height:1080,framerate:FPS,bitrate:16000000,latencyMode:'realtime',avc:{format:'avc'}};
            try{const support=await VideoEncoder.isConfigSupported(config);if(support.supported)return support.config;}catch{/* Try the next H.264 profile. */}
        }
        throw new Error('This browser cannot encode 1080p at 60 FPS. Try a recent version of Chrome.');
    }
    function message(text,progress=null,cancel=false){
        $('export-progress').hidden=false;$('export-message').textContent=text;
        $('export-meter').hidden=progress===null;
        if(progress!==null)$('export-meter').value=progress;
        $('export-cancel').hidden=!cancel;
    }
    function refreshRange(duration){
        const valid=Number.isFinite(duration)&&duration>=MIN_CLIP;
        const view=timelineBounds(duration),span=view.end-view.start;
        if(valid){
            range.end=range.end===null?duration:Math.min(duration,range.end);
            range.start=Math.max(0,Math.min(range.start,range.end-MIN_CLIP));
            range.end=Math.max(range.start+MIN_CLIP,range.end);
        }
        for(const id of ['clip-start','clip-end']){
            $(id).min=view.start;$(id).max=view.end;
            $(id).disabled=exportState.active||!valid;
            const value=id==='clip-start'?range.start:range.end;
            $(id).hidden=valid&&value!==null&&(value<view.start||value>view.end);
        }
        $('clip-start').value=range.start;$('clip-end').value=range.end??0;
        $('clip-start').setAttribute('aria-valuetext','Start '+stamp(range.start));
        $('clip-end').setAttribute('aria-valuetext','End '+stamp(range.end??0));
        $('clip-start').title='Export start: '+stamp(range.start);
        $('clip-end').title='Export end: '+stamp(range.end??0);
        const visibleStart=Math.max(view.start,Math.min(view.end,range.start));
        const visibleEnd=Math.max(visibleStart,Math.min(view.end,range.end??view.end));
        $('clip-selection').style.left=(valid&&span?(visibleStart-view.start)/span*100:0)+'%';
        $('clip-selection').style.width=(valid&&span?(visibleEnd-visibleStart)/span*100:100)+'%';
        $('clip-range').textContent=valid?`In ${stamp(range.start)} · Out ${stamp(range.end)}`:'In — · Out —';
        if(!exportState.active){
            $('export-video').disabled=!renderer||!sceneEnabled||!valid||!videoSupported();
            $('export-png').disabled=!renderer||!sceneEnabled;$('export-png-1080').disabled=!renderer||!sceneEnabled;
        }
    }
    window.derelictRefreshRange=refreshRange;
    // Settings persistence owns serialization; this module owns range validation.
    window.derelictExportRange={
        get:()=>({...range}),
        restore:value=>{
            if(!value||typeof value.start!=='number'||!Number.isFinite(value.start)||value.start<0)return;
            if(value.end!==null&&(typeof value.end!=='number'||!Number.isFinite(value.end)||value.end<value.start+MIN_CLIP-1e-7))return;
            range.start=value.start;range.end=value.end;
            refreshRange(music.duration);
        }
    };
    $('clip-start').oninput=()=>{
        range.start=Math.max(0,Math.min(+$('clip-start').value,(range.end??0)-MIN_CLIP));
        refreshRange(music.duration);
    };
    $('clip-end').oninput=()=>{
        range.end=Math.max(range.start+MIN_CLIP,Math.min(music.duration,+$('clip-end').value));
        refreshRange(music.duration);
    };
    $('timeline').addEventListener('pointerdown',event=>{
        if(exportState.active||event.target.tagName==='INPUT'||event.target.closest?.('[data-cut-controls]')||!Number.isFinite(music.duration))return;
        const rect=$('timeline').getBoundingClientRect();
        const position=Math.max(0,Math.min(1,(event.clientX-rect.left-4.5)/(rect.width-9)));
        const view=timelineBounds();
        music.currentTime=view.start+position*(view.end-view.start);updatePlayer();
    });
    function begin(kind,time){
        if(!sceneEnabled)throw new Error('Add a scene before exporting.');
        if(job||!renderer)throw new Error('The renderer is busy or unavailable.');
        const current={kind,cancelled:false,time:music.currentTime,playing:!music.paused,disabled:new Map(),stop:null};
        window.derelictSaveSettings?.();
        job=current;exportState.active=true;exportState.time=time;
        window.dispatchEvent?.(new CustomEvent('rama-export', {detail:true}));
        music.pause();
        for(const control of window.ramaExportControls?.() ?? $('dock').querySelectorAll('input,select,button')){
            if(control.id==='export-cancel')continue;
            current.disabled.set(control,control.disabled);control.disabled=true;
        }
        updatePlayer();
        return current;
    }
    async function restore(current){
        exportState.active=false;
        for(const [control,disabled] of current.disabled)control.disabled=disabled;
        job=null;window.derelictCancelExport=null;
        window.dispatchEvent?.(new CustomEvent('rama-export', {detail:false}));
        // The source track never advances during silent export.
        if(Math.abs(music.currentTime-current.time)>.02)music.currentTime=current.time;
        try{renderer.preview();}catch(error){showError(error.message);}
        updatePlayer();refreshRange(music.duration);
        $('export-cancel').hidden=true;$('export-meter').hidden=true;
        if(current.playing){try{await music.play();}catch{/* Leave the player ready to resume. */}}
    }
    function download(blob,filename){
        const url=URL.createObjectURL(blob),link=document.createElement('a');
        link.href=url;link.download=filename;link.hidden=true;
        document.body.appendChild(link);link.click();link.remove();
        setTimeout(()=>URL.revokeObjectURL(url),60000);
    }
    function cancel(){
        if(!job)return;
        job.cancelled=true;job.stop?.();
    }
    $('export-cancel').onclick=cancel;
    async function prepareResources(current,start,end){
        if(!window.derelictPrepareExport)return;
        try{await Promise.race([window.derelictPrepareExport(start,end),new Promise(resolve=>{current.stop=resolve;})]);}
        finally{current.stop=null;}
    }
    async function exportPng(width,height){
        if(job)return;
        let current;
        try{
            current=begin('png',music.currentTime);window.derelictCancelExport=cancel;
            message('Preparing scene fonts…',0,true);
            if(window.derelictPrepareExport)await prepareResources(current,exportState.time,exportState.time);
            if(current.cancelled){message('PNG export cancelled.');return;}
            message(`Rendering ${width} × ${height} PNG…`,0,true);
            renderer.render(exportState.time,width,height);
            // Snapshot immediately after drawing, before the default WebGL buffer clears.
            const blob=await new Promise((resolve,reject)=>canvas.toBlob(result=>result?resolve(result):reject(new Error('PNG encoding failed.')),'image/png'));
            if(current.cancelled)message('PNG export cancelled.');
            else{
                download(blob,`Rama-frame-${fileStamp(exportState.time)}-${width}x${height}.png`);
                message(`Saved clean ${width} × ${height} PNG.`);
            }
        }catch(error){message('PNG export failed: '+error.message);}
        finally{if(current)await restore(current);}
    }
    $('export-png').onclick=()=>exportPng(3000,3000);
    $('export-png-1080').onclick=()=>exportPng(1920,1080);
    $('export-video').onclick=async()=>{
        if(job)return;
        const start=range.start,end=range.end,duration=end-start;
        if(!Number.isFinite(duration)||duration<MIN_CLIP){message('Choose a start and end at least 0.1 seconds apart.');return;}
        let current,encoder,encodingError=null;
        try{
            if(!videoSupported())throw new Error('Frame-by-frame video export requires WebCodecs support, such as recent Chrome.');
            current=begin('video',start);window.derelictCancelExport=cancel;
            message('Preparing scene fonts…',0,true);
            if(window.derelictPrepareExport)await prepareResources(current,start,end);
            if(current.cancelled){message('Video export cancelled.');return;}
            message('Preparing frame-by-frame 1080p / 60 FPS export…',0,true);
            await yieldToUI();
            const config=await encoderConfig();
            const frames=Math.ceil(duration*FPS-1e-7);
            const muxer=new window.DerelictMp4({width:1920,height:1080,fps:FPS,frames});
            encoder=new VideoEncoder({
                output:(chunk,metadata)=>{try{muxer.add(chunk,metadata);}catch(error){encodingError=error;}},
                error:error=>{encodingError=error;}
            });
            encoder.configure(config);
            current.stop=()=>{if(encoder.state!=='closed')encoder.close();};
            let lastProgress=-Infinity;
            for(let frame=0;frame<frames;frame++){
                if(current.cancelled)break;
                if(encodingError)throw encodingError;
                // Bound queued GPU frames instead of dropping them to catch up with real time.
                while(encoder.encodeQueueSize>=2&&!current.cancelled&&!encodingError)await yieldToUI();
                if(current.cancelled)break;
                if(encodingError)throw encodingError;
                exportState.time=start+frame/FPS;
                renderer.render(exportState.time,1920,1080);
                const timestamp=Math.round(frame*1e6/FPS),nextTimestamp=Math.round((frame+1)*1e6/FPS);
                const snapshot=new VideoFrame(canvas,{timestamp,duration:nextTimestamp-timestamp});
                try{encoder.encode(snapshot,{keyFrame:frame%(FPS*2)===0});}finally{snapshot.close();}
                if(performance.now()-lastProgress>=150||frame===frames-1){
                    updatePlayer();
                    message(`Rendering MP4 · 1080p / 60 FPS · frame ${frame+1} / ${frames} · ${stamp((frame+1)/FPS)} / ${stamp(frames/FPS)}`,(frame+1)/frames,true);
                    lastProgress=performance.now();
                }
                await yieldToUI();
            }
            if(current.cancelled){message('Video export cancelled.');return;}
            message('Finishing 60 FPS MP4…',1,true);
            await encoder.flush();
            if(current.cancelled){message('Video export cancelled.');return;}
            if(encodingError)throw encodingError;
            const blob=muxer.finish();
            download(blob,`Rama-${fileStamp(start)}-to-${fileStamp(end)}-1080p-60fps.mp4`);
            message(`Saved silent 1920 × 1080 MP4 · 60 FPS · ${frames} frames · ${stamp(frames/FPS)}.`);
        }catch(error){message(current?.cancelled?'Video export cancelled.':'Video export failed: '+error.message);}
        finally{
            if(encoder&&encoder.state!=='closed')encoder.close();
            if(current)await restore(current);
        }
    };
    refreshRange(music.duration);
})();
