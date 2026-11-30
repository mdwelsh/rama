"use strict";
// Small, video-only ISO BMFF writer for AVC samples from WebCodecs.
// All samples have explicit 60 Hz presentation times; encoding speed is irrelevant.
(() => {
    const bytes=(...parts)=>{
        const length=parts.reduce((sum,p)=>sum+p.byteLength,0),result=new Uint8Array(length);
        let offset=0;for(const part of parts){result.set(part,offset);offset+=part.byteLength;}
        return result;
    };
    const text=value=>new TextEncoder().encode(value);
    const uint=(value,size=4)=>{
        const result=new Uint8Array(size);let n=BigInt(value);
        for(let i=size-1;i>=0;i--){result[i]=Number(n&255n);n>>=8n;}
        return result;
    };
    const zeros=n=>new Uint8Array(n);
    const box=(type,...parts)=>{
        const payload=bytes(...parts);
        return bytes(uint(payload.length+8),text(type),payload);
    };
    const full=(type,version,flags,...parts)=>box(type,uint(version,1),uint(flags,3),...parts);
    const matrix=bytes(uint(0x10000),uint(0),uint(0),uint(0),uint(0x10000),uint(0),uint(0),uint(0),uint(0x40000000));
    class DerelictMp4 {
        constructor({width,height,fps,frames}){
            this.width=width;this.height=height;this.fps=fps;this.frames=frames;
            this.samples=[];this.configuration=null;this.size=0;
        }
        add(chunk,metadata){
            const description=metadata?.decoderConfig?.description;
            if(description){
                const data=ArrayBuffer.isView(description)?new Uint8Array(description.buffer,description.byteOffset,description.byteLength):new Uint8Array(description);
                if(this.configuration && (data.length!==this.configuration.length||data.some((v,i)=>v!==this.configuration[i])))throw new Error('The encoder changed its AVC configuration during export.');
                this.configuration=data.slice();
            }
            const data=new Uint8Array(chunk.byteLength);chunk.copyTo(data);
            this.samples.push({data,timestamp:chunk.timestamp,key:chunk.type==='key'});this.size+=data.length;
        }
        finish(){
            if(!this.configuration)throw new Error('The encoder did not supply an AVC configuration.');
            if(this.samples.length!==this.frames)throw new Error(`Expected ${this.frames} frames; encoder returned ${this.samples.length}.`);
            const count=this.samples.length,timescale=this.fps*1000,ticks=1000,duration=count*ticks;
            const presentation=this.samples.map(sample=>Math.round(sample.timestamp*this.fps/1e6));
            if(new Set(presentation).size!==count||presentation.some(frame=>frame<0||frame>=count))throw new Error('The encoder returned missing or duplicate frame timestamps.');
            const ftyp=box('ftyp',text('isom'),uint(512),text('isomiso2avc1mp41'));
            const mvhd=full('mvhd',0,0,uint(0),uint(0),uint(timescale),uint(duration),uint(0x10000),uint(0x100,2),zeros(10),matrix,zeros(24),uint(2));
            const tkhd=full('tkhd',0,7,uint(0),uint(0),uint(1),uint(0),uint(duration),zeros(8),zeros(8),matrix,uint(this.width*65536),uint(this.height*65536));
            const mdhd=full('mdhd',0,0,uint(0),uint(0),uint(timescale),uint(duration),uint(0x55c4,2),uint(0,2));
            const hdlr=full('hdlr',0,0,uint(0),text('vide'),zeros(12),text('Derelict Video\0'));
            const vmhd=full('vmhd',0,1,zeros(8));
            const dinf=box('dinf',full('dref',0,0,uint(1),full('url ',0,1)));
            const avc1=box('avc1',zeros(6),uint(1,2),zeros(16),uint(this.width,2),uint(this.height,2),uint(72*65536),uint(72*65536),uint(0),uint(1,2),zeros(32),uint(24,2),uint(65535,2),box('avcC',this.configuration));
            const stsd=full('stsd',0,0,uint(1),avc1);
            const stts=full('stts',0,0,uint(1),uint(count),uint(ticks));
            // Composition offsets preserve presentation order if an encoder uses B-frames.
            const offsets=presentation.map((frame,index)=>(frame-index)*ticks);
            const groups=[];for(const offset of offsets){const last=groups[groups.length-1];if(last&&last.offset===offset)last.count++;else groups.push({offset,count:1});}
            const ctts=offsets.some(n=>n!==0)?full('ctts',1,0,uint(groups.length),...groups.map(g=>bytes(uint(g.count),uint(BigInt.asUintN(32,BigInt(g.offset)))))):zeros(0);
            const stsc=full('stsc',0,0,uint(1),uint(1),uint(count),uint(1));
            const stsz=full('stsz',0,0,uint(0),uint(count),...this.samples.map(s=>uint(s.data.length)));
            const keys=this.samples.flatMap((sample,i)=>sample.key?[i+1]:[]);
            if(keys[0]!==1)throw new Error('The first video frame must be a keyframe.');
            const stss=full('stss',0,0,uint(keys.length),...keys.map(i=>uint(i)));
            const movie=offset=>box('moov',mvhd,box('trak',tkhd,box('mdia',mdhd,hdlr,box('minf',vmhd,dinf,box('stbl',stsd,stts,ctts,stsc,stsz,full('co64',0,0,uint(1),uint(offset,8)),stss)))));
            const provisional=movie(0),moov=movie(ftyp.length+provisional.length+16);
            // Extended-size mdat and 64-bit chunk offsets also support long exports.
            const mdat=bytes(uint(1),text('mdat'),uint(BigInt(this.size)+16n,8));
            return new Blob([ftyp,moov,mdat,...this.samples.map(s=>s.data)],{type:'video/mp4'});
        }
    }
    window.DerelictMp4=DerelictMp4;
})();
