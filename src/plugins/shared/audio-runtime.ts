import type { Analysis, Beat } from '../types.js';
export function createSpectrumRuntime(settings: Record<string, number>, polygonSideCount: ()=>number) {
// The cached log-frequency FFT is indexed by the audio element's actual time.
// Frequency runs around the rim. Older spectra shrink inward toward the center.
let spectrum: Analysis | null = null;
let samples: Uint8Array | null = null;
const MAX_BANDS=96, ROWS=40;
// Fixed, smoothed per-band calibration avoids automatic-gain pumping while seeking.
// The 90th percentile represents a band's typical loud passages, not one peak.
function calibrateBands(source: Analysis | null, data: Uint8Array | null) {
    if(!source || !data) return null;
    const levels=new Float32Array(source.bands);
    for(let band=0;band<source.bands;band++) {
        const histogram=new Uint32Array(256);
        for(let frame=0;frame<source.frames;frame++) histogram[data[frame*source.bands+band]]++;
        let count=0,value=0;
        while(value<255 && (count+=histogram[value])<source.frames*.90) value++;
        levels[band]=value;
    }
    return Float32Array.from(levels,(_,band)=>{
        let sum=0,weight=0;
        for(let offset=-3;offset<=3;offset++) {
            const i=Math.max(0,Math.min(source.bands-1,band+offset)),w=4-Math.abs(offset);
            sum+=levels[i]*w;weight+=w;
        }
        return Math.max(56,sum/weight);
    });
}
let bandLevels=calibrateBands(spectrum,samples);
function magnitudeAt(seconds: number, frequency: number) {
    if (!samples || !spectrum || !bandLevels || seconds<0 || seconds>=spectrum.frames/spectrum.fps) return 0;
    const frame=seconds*spectrum.fps;
    const first=Math.floor(frame), next=Math.min(first+1,spectrum.frames-1), blend=frame-first;
    const band=frequency*(spectrum.bands-1), lo=Math.floor(band), hi=Math.min(lo+1,spectrum.bands-1), f=band-lo;
    const data=samples,bands=spectrum.bands;
    const read = (row: number) => data[row*bands+lo]*(1-f)+data[row*bands+hi]*f;
    // Suppress the encoded FFT noise floor. Digital silence produces no chips.
    const level=(read(first)*(1-blend)+read(next)*blend)/255;
    const original=Math.max(0,(level-.24)/.76)**2.2;
    const reference=bandLevels[lo]*(1-f)+bandLevels[hi]*f;
    const balanced=Math.max(0,(level*255-12)/(reference-12))**1.5*.52;
    return Math.min(1, (original*(1-settings.equalization)+balanced*settings.equalization)*settings.gain);
}
// Integrate the whole frequency interval of a display band instead of dropping
// frequencies when the user chooses a small number of bands.
function magnitudeForBand(seconds: number,band: number,count: number){
    const points=Math.max(1,Math.ceil((spectrum?.bands||96)/count));
    let sum=0;
    for(let i=0;i<points;i++){
        const f=(band+(i+.5)/points)/count;
        const value=magnitudeAt(seconds,f);sum+=value*value;
    }
    return Math.sqrt(sum/points);
}
// Each instance stores angle, depth coordinate, amplitude, frequency, and age.
// In sweep modes a longitudinal spoke is one full spectrum at one moment.
function buildHistory(seconds: number, data: Float32Array, mode='inward') {
    const bands=settings['eq-bands'];
    const step=settings.history/(ROWS-1),newest=Math.floor(seconds/step);
    const sweep=mode==='sweep'||mode==='reverse-sweep';
    let offset=0;
    for(let row=0;row<ROWS;row++) {
        const sampled=(newest-row)*step;
        const age=(seconds-sampled)/settings.history;
        for(let band=0;band<bands;band++) {
            const frequency=band/(bands-1);
            const angle=sweep ? Math.PI/2+(mode==='sweep'?-1:1)*age*Math.PI*2 : Math.PI/2-band/bands*Math.PI*2;
            const radial=sweep ? Math.sqrt(1-.96*frequency) : Math.sqrt(Math.max(0,mode==='outward'?Math.min(1,age):1-age));
            data[offset++]=angle;data[offset++]=radial;
            data[offset++]=magnitudeForBand(sampled,band,bands);data[offset++]=frequency;data[offset++]=age;
        }
    }
}
function readLowEnd(source: Analysis) {
    const { bands, frames, fps, samples } = source;
    const bass = new Float32Array(frames);
    const attacks = new Float32Array(frames);
    const onsets = new Float32Array(frames);
    const power = Float32Array.from({ length: 256 }, (_, value) => 10 ** ((value / 255 * 58 - 67) / 10));
    const weights = new Float32Array(bands);
    let totalWeight = 0;
    for (let band = 0; band < bands; band++) {
        const position = band / (bands - 1);
        const frequency = 32 * (10000 / 32) ** position;
        // Leave room for the FFT band's width at the 200 Hz cutoff.
        if (frequency < 42 || frequency > 185) continue;
        const emphasis = frequency < 114 ? 1 : 0.19;
        weights[band] = emphasis * 10 ** (-0.9 * position);
        totalWeight += emphasis;
    }

    for (let frame = 0; frame < frames; frame++) {
        let energy = 0;
        for (let band = 0; band < bands; band++) {
            if (weights[band]) energy += power[samples[frame * bands + band]] * weights[band];
        }
        bass[frame] = Math.sqrt(energy / Math.max(1, totalWeight));
        if (frame >= 5) {
            const previous = (bass[frame - 2] + bass[frame - 3] + bass[frame - 4] + bass[frame - 5]) / 4;
            attacks[frame] = Math.max(0, bass[frame] - 1.17 * previous);
        }
    }

    for (let frame = 5; frame < frames - 1; frame++) {
        const attack = attacks[frame];
        if (bass[frame] >= 0.040 && attack >= 0.017
            && attack > attacks[frame - 1] && attack >= attacks[frame + 1]) onsets[frame] = attack;
    }
    return { frames, fps, onsets };
}

// Actual bass attacks drive all aberrations; no free-running BPM oscillator.
function createBeatEffects(low: ReturnType<typeof readLowEnd>) {
    const hits: {time:number;strength:number}[]=[];
    for(let frame=5;frame<low.frames-1;frame++) {
        const attack=low.onsets[frame];
        if(attack<=.021) continue;
        const hit={time:frame/low.fps-.022,strength:Math.min(1,((attack-.021)/.065)**.77)};
        const previous=hits.at(-1);
        if(!previous || hit.time-previous.time>=.14) hits.push(hit);
        else if(hit.strength>previous.strength) hits[hits.length-1]=hit;
    }
    return (seconds: number) => {
        let lo=0,hi=hits.length;
        while(lo<hi){const mid=(lo+hi)>>1;if(hits[mid].time<=seconds)lo=mid+1;else hi=mid;}
        if(!lo) return {pulse:0,wave:0,radius:0,id:0,age:0,strength:0};
        const hit=hits[lo-1],age=seconds-hit.time;
        const attack=Math.min(1,age/.035),release=Math.max(0,1-age/.32);
        return {pulse:hit.strength*attack*attack*(3-2*attack)*release**2,
            wave:hit.strength*Math.max(0,1-age/.65)**1.5,
            radius:Math.max(0,1-age/.65),id:lo,age,strength:hit.strength};
    };
}
let beatAt = samples ? createBeatEffects(readLowEnd(spectrum!)) : () => ({pulse:0,wave:0,radius:0,id:0,age:0,strength:0});
// Shared by chips, skyscrapers and rim, so glow and edge echoes inherit the palette.
function angularSlots(flow:string){return flow==='sweep'||flow==='reverse-sweep'?ROWS-1:settings['eq-bands'];}
function laserLane(beatId: number,seconds: number,flow: string,stream=0){
    const sweep=flow==='sweep'||flow==='reverse-sweep';
    const count=angularSlots(flow);
    let hash=Math.imul(beatId+1,0x45d9f3b);hash=Math.imul(hash^(hash>>>16),0x45d9f3b);hash=(hash^(hash>>>16))>>>0;
    let stride=[5,7,11][(hash>>>9)%3];
    const gcd=(a:number,b:number)=>{while(b){const next=a%b;a=b;b=next;}return a;};
    while(gcd(stride,count)!==1)stride++;
    const index=(hash+stream*stride)%count;
    const step=settings.history/(ROWS-1);
    const phase=sweep?(seconds/step-Math.floor(seconds/step))/(ROWS-1):0;
    const direction=flow==='reverse-sweep'?1:-1;
    return {angle:Math.PI/2+direction*((index+.5)/count+phase)*Math.PI*2,frequency:index/count};
}
const MAX_LASERS=12;
function buildLaserBursts(beat: Beat,seconds: number,flow: string,impact: number,target: Float32Array){
    target.fill(0);
    if(!beat.id || impact<=0 || (beat.age??0)>.9) return 0;
    const count=Math.min(MAX_LASERS,angularSlots(flow),Math.ceil(impact*6));
    for(let i=0;i<count;i++){
        const lane=laserLane(beat.id,seconds,flow,i);
        let randomSeed=Math.imul(beat.id+1,0x9e3779b1)^Math.imul(i+11,0x85ebca6b);
        randomSeed=Math.imul(randomSeed^(randomSeed>>>16),0x7feb352d);
        const random=((randomSeed^(randomSeed>>>15))>>>0)/4294967296;
        const delay=i===0?0:(i%4)*.014;
        const lifetime=.48+random*.32+(i%3)*.045;
        const age=(beat.age??0)-delay,progress=Math.max(0,Math.min(1,age/lifetime));
        const strength=age<0?0:(beat.strength??0)*(1-progress)**.65*Math.min(1,age/.012);
        const k=i*4;
        target[k]=lane.angle;target[k+1]=lane.frequency;
        target[k+2]=(1-progress)**1.45;target[k+3]=strength*impact;
    }
    return count;
}
// A regular polygon with circumradius one; side normals start at the top.
// The same mapping is used by geometry, glow, aberrations, and alley lasers.

return {getAnalysis:()=>spectrum,ROWS,MAX_BANDS,MAX_LASERS,buildHistory,buildLaserBursts,calibrateBands,magnitudeAt,magnitudeForBand,readLowEnd,createBeatEffects,laserLane,
 beatAt:(seconds:number):Beat=>beatAt(seconds),
 setAnalysis(analysis:Analysis|null){spectrum=analysis;samples=analysis?.samples??null;bandLevels=calibrateBands(spectrum,samples);beatAt=analysis?createBeatEffects(readLowEnd(analysis)):()=>({pulse:0,wave:0,radius:0,id:0,age:0,strength:0});}};
}
