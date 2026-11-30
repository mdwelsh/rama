export type Point=[number,number];
export type Glyph=Point[][];
export type Font=[Record<string,number>,Record<number,[number,Glyph]>];
const aliases:Record<string,string>={geo:'Geo',sixtyfour:'Sixtyfour',tiny5:'Tiny5',cute:'Cute Font',zen:'Zen Dots',anta:'Anta',silkscreen:'Silkscreen',monomaniac:'Monomaniac One',pressstart:'Press Start 2P',bungee:'Bungee Hairline',doto:'Doto'};
export const originalFontFamilies=Object.values(aliases);
export const fontFamily=(name:string)=>aliases[name]??name.trim().slice(0,100);
type Status={state:'idle'|'loading'|'ready'|'error';error?:string};
const idle:Status={state:'idle'},states=new Map<string,Status>(),pending=new Map<string,Promise<void>>();
const listeners=new Set<()=>void>();
export const subscribeFonts=(listener:()=>void)=>{listeners.add(listener);return()=>{listeners.delete(listener);};};
export const fontStatus=(name:string):Status=>states.get(fontFamily(name))??idle;
function status(family:string,value:Status){states.set(family,value);for(const listener of listeners)listener();}
export function ensureGoogleFont(name:string,retry=false):Promise<void>{
  const family=fontFamily(name)||'Geo';
  if(typeof document==='undefined'||!document.fonts)return Promise.reject(new Error('The browser Font Loading API is unavailable.'));
  if(states.get(family)?.state==='ready')return Promise.resolve();
  if(pending.has(family))return pending.get(family)!;
  if(states.get(family)?.state==='error'&&!retry)return Promise.reject(new Error(states.get(family)!.error));
  status(family,{state:'loading'});
  const promise=(async()=>{
    const link=document.createElement('link');link.rel='stylesheet';
    link.href=`https://fonts.googleapis.com/css2?family=${encodeURIComponent(family)}&display=swap`;
    try{
      await new Promise<void>((resolve,reject)=>{
        const timeout=setTimeout(()=>reject(new Error('Google Fonts did not respond. Check your connection and retry.')),15000);
        link.onload=()=>{clearTimeout(timeout);resolve();};
        link.onerror=()=>{clearTimeout(timeout);reject(new Error(`Could not load ${family} from Google Fonts. Check your connection and retry.`));};
        try{document.head.append(link);}catch(error){clearTimeout(timeout);reject(error);}
      });
      let timer:ReturnType<typeof setTimeout>|undefined;
      const loaded=await Promise.race([document.fonts.load(`400 256px ${JSON.stringify(family)}`,'Rama'),new Promise<never>((_resolve,reject)=>{timer=setTimeout(()=>reject(new Error(`Downloading ${family} timed out. Check your connection and retry.`)),15000);})]).finally(()=>clearTimeout(timer));
      if(!loaded.length)throw new Error(`Google Fonts did not provide ${family}. Choose another font.`);
      status(family,{state:'ready'});
    }catch(error){
      link.remove();
      const message=error instanceof Error?error.message:String(error);
      status(family,{state:'error',error:message});throw new Error(message);
    }finally{pending.delete(family);}
  })();
  pending.set(family,promise);return promise;
}

const glyphCharacters=new Map<string,Set<string>>(),glyphRequests=new Map<string,Promise<void>>();
export async function prepareGoogleText(name:string,text:string):Promise<void>{
  const family=fontFamily(name)||'Geo';
  await ensureGoogleFont(family);
  const known=glyphCharacters.get(family)??new Set<string>();
  const missing=[...new Set(text.normalize('NFC'))].filter(char=>!known.has(char));
  if(!missing.length)return;
  const pending=glyphRequests.get(family);
  if(pending){await pending;return prepareGoogleText(family,text);}
  const request=(async()=>{
    let timer:ReturnType<typeof setTimeout>|undefined;
    try{
      // Await every unicode-range subset used by the actual text, not just Latin.
      await Promise.race([document.fonts.load(`400 256px ${JSON.stringify(family)}`,missing.join('')),new Promise<never>((_resolve,reject)=>{timer=setTimeout(()=>reject(new Error(`Downloading ${family} glyphs timed out. Retry the font.`)),15000);})]);
      for(const char of missing)known.add(char);
      glyphCharacters.set(family,known);cached.delete(family);
    }catch(error){status(family,{state:'error',error:error instanceof Error?error.message:String(error)});throw error;}
    finally{clearTimeout(timer);glyphRequests.delete(family);}
  })();
  glyphRequests.set(family,request);return request;
}

// Trace the boundary of the browser's actual Google Font glyph mask. Clockwise
// outer contours and counterclockwise holes preserve nonzero fill winding.
export function bitmapContours(alpha:Uint8Array,width:number,height:number):Glyph{
  const edges=new Map<number,number[]>(),stride=width+1;
  const key=(x:number,y:number)=>y*stride+x;
  const add=(x:number,y:number,xx:number,yy:number)=>{const from=key(x,y),to=key(xx,yy),list=edges.get(from)??[];list.push(to);edges.set(from,list);};
  const filled=(x:number,y:number)=>x>=0&&y>=0&&x<width&&y<height&&alpha[y*width+x]>=128;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)if(filled(x,y)){
    if(!filled(x,y-1))add(x,y,x+1,y);
    if(!filled(x+1,y))add(x+1,y,x+1,y+1);
    if(!filled(x,y+1))add(x+1,y+1,x,y+1);
    if(!filled(x-1,y))add(x,y+1,x,y);
  }
  const point=(n:number):Point=>[n%stride,Math.floor(n/stride)];
  const contours:Glyph=[];
  while(edges.size){
    const start=edges.keys().next().value as number,ring:Point[]=[];
    let node=start,previous=-1;
    do{
      ring.push(point(node));
      const next=edges.get(node);if(!next?.length)break;
      // At a diagonal contact, prefer a right turn to keep each island separate.
      let index=0;
      if(next.length>1&&previous>=0){
        const [px,py]=point(previous),[x,y]=point(node),dx=x-px,dy=y-py;
        let best=-Infinity;
        for(let i=0;i<next.length;i++){const [nx,ny]=point(next[i]),cross=dx*(ny-y)-dy*(nx-x),dot=dx*(nx-x)+dy*(ny-y),score=cross>0?3:dot>0?2:cross<0?1:0;if(score>best){best=score;index=i;}}
      }
      const to=next.splice(index,1)[0];if(!next.length)edges.delete(node);
      previous=node;node=to;
    }while(node!==start);
    if(node!==start||ring.length<4)continue;
    const reduced=ring.filter((b,i)=>{const a=ring[(i+ring.length-1)%ring.length],c=ring[(i+1)%ring.length];return (b[0]-a[0])*(c[1]-b[1])!==(b[1]-a[1])*(c[0]-b[0]);});
    if(reduced.length>=3){reduced.push(reduced[0]);contours.push(reduced);}
  }
  return contours;
}
const cached=new Map<string,Font>();
let canvas:HTMLCanvasElement|undefined;
export function googleFontOutlines(name:string,text:string):Font{
  const selected=fontFamily(name);
  if(fontStatus(selected).state==='ready')void prepareGoogleText(selected,text).catch(()=>{});
  const family=fontStatus(selected).state==='ready'?selected:'sans-serif';
  let font=cached.get(family);
  if(!font){font=[{},{}];cached.set(family,font);}
  canvas??=document.createElement('canvas');
  const ctx=canvas.getContext('2d',{willReadFrequently:true})!;
  const size=512,scale=1000/size,padding=3;
  for(const character of new Set([...text.normalize('NFC'),' ','?'])){
    const char=character==='\t'?' ':character;
    if(char==='\n'||char==='\r'||font[0][char]!==undefined)continue;
    ctx.font=`400 ${size}px ${family==='sans-serif'?'sans-serif':JSON.stringify(family)}`;
    const measure=ctx.measureText(char),left=Math.ceil(Math.max(0,measure.actualBoundingBoxLeft)),top=Math.ceil(Math.max(0,measure.actualBoundingBoxAscent));
    canvas.width=Math.max(1,Math.ceil(left+Math.max(measure.width,measure.actualBoundingBoxRight))+padding*2);
    canvas.height=Math.max(1,Math.ceil(top+Math.max(0,measure.actualBoundingBoxDescent))+padding*2);
    ctx.font=`400 ${size}px ${(family==='sans-serif'?'sans-serif':JSON.stringify(family))}`;ctx.fillStyle='#fff';ctx.textBaseline='alphabetic';
    ctx.fillText(char,padding+left,padding+top);
    const rgba=ctx.getImageData(0,0,canvas.width,canvas.height).data;
    const alpha=Uint8Array.from({length:canvas.width*canvas.height},(_,i)=>rgba[i*4+3]);
    const contours=bitmapContours(alpha,canvas.width,canvas.height).map(contour=>contour.map(([x,y])=>[(x-padding-left)*scale,(y-padding-top)*scale] as Point));
    const id=char.codePointAt(0)!;font[0][char]=id;font[1][id]=[measure.width*scale,contours];
  }
  return font;
}
