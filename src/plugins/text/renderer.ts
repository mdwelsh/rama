import {TEXT_PALETTES} from './colors.js';
import type {Font,Glyph,Point} from './resources.js';
import {googleFontOutlines} from '../shared/google-fonts.js';
type Edge={x:number;y:number;dx:number;dy:number;transfer:boolean;start:number;end:number;distance:number};
export type TextOptions={style:string;color:string;customColor:string;font:string;text:string;size:number;speed:number;jitter:number;brightness:number;glow:number;effect:string;effectAmount:number;effectSpeed:number;scan?:number};
const TAU=Math.PI*2;
const postVertex = `#version 300 es
out vec2 uv;
void main() {
    const vec2 vertices[3] = vec2[3](vec2(0,0), vec2(2,0), vec2(0,2));
    uv = vertices[gl_VertexID];
    gl_Position = vec4(uv * 2.0 - 1.0, 0, 1);
}`;
const dmgFragment = `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D outlineMask;
uniform vec2 resolution;
uniform vec3 laserHead;
uniform float opacity, brightness, glow;
uniform int textStyle, effectMode;
uniform vec3 ink, haloInk;
uniform float effectTime, effectAmount;
out vec4 color;
float scanNoise(vec2 cell){
    vec3 hash=fract(vec3(cell.xyx)*.1031);
    hash+=dot(hash,hash.yzx+33.33);
    return fract((hash.x+hash.y)*hash.z);
}
bool effect(int mode){return effectMode==mode||effectMode==6;}
float maskAt(vec2 point){
    if(any(lessThan(point,vec2(0)))||any(greaterThan(point,vec2(1))))return 0.;
    return texture(outlineMask,point).a;
}
vec2 signalUV(vec2 point){
    if(effect(1)){
        float tick=floor(effectTime*24.);
        float row=floor(point.y*78.);
        float noise=scanNoise(vec2(row,tick));
        float tear=step(.72,noise);
        point.x+=tear*(noise-.86)*.48*effectAmount;
        // A few larger horizontal slips interrupt the smaller strips.
        float block=floor(point.y*13.);
        float jump=scanNoise(vec2(block,floor(effectTime*8.)+51.));
        point.x+=(jump-.5)*step(.89,jump)*.15*effectAmount;
    }
    return point;
}
vec3 aberration(vec3 base,vec2 point){
    if(effectMode==0||effectAmount<=0.)return base;
    float clock=effectTime;
    if(effect(2)){
        float separation=(.002+.009*(.5+.5*sin(clock*6.7)))*effectAmount;
        vec2 offset=vec2(separation,.0015*sin(clock*3.1)*effectAmount);
        // Colored offset ghosts stay visible even with a monochrome palette.
        base+=effectAmount*.9*(vec3(1.,.025,.16)*maskAt(point+offset)
                           +vec3(.025,.6,1.)*maskAt(point-offset));
    }
    if(effect(3)){
        float raster=.5+.5*sin(point.y*540.*6.2831853);
        float roll=exp(-pow(fract(point.y-clock*.12)-.5,2.)/.002);
        float grain=scanNoise(floor(point*resolution)+floor(clock*30.));
        base*=1.-effectAmount*(.34*raster+.16*(1.-grain));
        base+=base*effectAmount*roll*.55;
    }
    if(effect(4)){
        float tick=floor(clock*28.);
        float flicker=scanNoise(vec2(tick,6.2));
        float dim=step(.16,flicker)*(.72+.28*flicker)+.08;
        base*=mix(1.,dim,effectAmount);
    }
    if(effect(5)){
        float drift=(.009+.012*(.5+.5*sin(clock*2.4)))*effectAmount;
        for(int i=1;i<=3;i++){
            float n=float(i);
            vec2 offset=vec2(drift*n,.004*sin(clock*3.+n)*n*effectAmount);
            vec3 tint=mix(haloInk,vec3(.15,.5,1.),n/4.);
            base+=tint*maskAt(point+offset)*effectAmount*.6/(n*n);
        }
    }
    return base;
}
void main(){
    vec2 pixel=1./resolution;
    vec2 point=signalUV(uv);
    float core=maskAt(point);
    if(textStyle==1||textStyle==3){
        color=vec4(aberration(ink*core,point)*brightness,1.);return;
    }
    float halo=0.,diffusion=0.;
    for(int i=0;i<12;i++){
        float angle=6.283185307*float(i)/12.;
        vec2 direction=vec2(cos(angle),sin(angle))*pixel;
        halo+=maskAt(point+direction*2.1);
        halo+=.75*maskAt(point+direction*4.25);
        diffusion+=maskAt(point+direction*7.5);
        diffusion+=.60*maskAt(point+direction*12.);
    }
    vec3 laser=ink*core+haloInk*halo*.078*glow+haloInk*diffusion*.034*glow;
    vec2 headOffset=point*resolution-laserHead.xy;
    float headRange=dot(headOffset,headOffset);
    laser+=laserHead.z*(mix(ink,vec3(1),.8)*exp(-.37*headRange)*1.9
                  +mix(haloInk,ink,.2)*exp(-.028*headRange)*.88);
    color=vec4(aberration(laser,point)*opacity*brightness,1.);
}`;

function link(gl:WebGL2RenderingContext, vertexSource:string, fragmentSource:string){
    const program=gl.createProgram()!;
    for(const [type,source] of [[gl.VERTEX_SHADER,vertexSource],[gl.FRAGMENT_SHADER,fragmentSource]] as const){
        const shader=gl.createShader(type)!;gl.shaderSource(shader,source);gl.compileShader(shader);
        if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(shader)??'Shader compilation failed');
        gl.attachShader(program,shader);gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(program)??'Program linking failed');
    return program;
}
function dmgBounds(glyphs:Glyph[]) {
    let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
    for (const glyph of glyphs) {
        for (const contour of glyph) {
            for (const [x, y] of contour) {
                left = Math.min(left, x);
                right = Math.max(right, x);
                top = Math.min(top, y);
                bottom = Math.max(bottom, y);
            }
        }
    }
    return { left, right, top, bottom };
}

const dmgMaxLines = 5;

export function layoutDmgText(font:Font, text:string):Glyph[][] {
    if (!font) return [];
    const [characterMap, glyphMap] = font;
    return text.normalize("NFC").split("\n").slice(0, dmgMaxLines).map((line, row) => {
        const glyphs:Glyph[] = [];
        let offset = 0;
        for (const char of line) {
            const key = char === "\t" ? " " : char;
            const [advance, contours] = glyphMap[characterMap[key] ?? characterMap["?"]];
            if (contours.length) {
                glyphs.push(contours.map(contour => contour.map(([x, y]) => [x + offset, y + row * 1200] as Point)));
            }
            offset += char === "\t" ? advance * 4 : advance;
        }
        if (!glyphs.length) return glyphs;
        const { left, right } = dmgBounds(glyphs);
        const center = (left + right) / 2;
        return glyphs.map(glyph => glyph.map(contour => contour.map(([x, y]) => [x - center, y] as Point)));
    });
}

function createDmgTrace(lines:Glyph[][]) {
    const glyphs = lines.flat();
    const contours = glyphs.flat();
    const bounds = glyphs.length ? dmgBounds(glyphs) : { left: 0, right: 0, top: 0, bottom: 0 };
    let length = 0;
    const edges:Edge[] = [];
    const outline = new Path2D();
    const transfers = new Path2D();

    function corner(glyph:Glyph, rightSide:boolean) {
        const points = glyph.flat();
        const { left, right, top, bottom } = dmgBounds([glyph]);
        const targetX = rightSide ? right : left;
        const targetY = rightSide ? top : bottom;
        const distance = (point:Point) => ((point[0] - targetX) / Math.max(right - left, 1)) ** 2
                                + ((point[1] - targetY) / Math.max(bottom - top, 1)) ** 2;
        return points.reduce((best, point) => distance(point) < distance(best) ? point : best);
    }

    function addScan(points:Point[], transfer = false) {
        for (let i = 1; i < points.length; i++) {
            const previous = points[i - 1], next = points[i];
            const dx = next[0] - previous[0], dy = next[1] - previous[1];
            const distance = Math.hypot(dx, dy);
            if (!distance) continue;
            edges.push({ x: previous[0], y: previous[1], dx, dy, transfer,
                start: length, end: length + distance, distance });
            length += distance;
        }
    }

    for (const line of lines) {
        if (!line.length) continue;
        let previousExit:Point|null = null;
        for (const [index, glyph] of line.entries()) {
            const entry = index === 0 ? glyph[0][0] : corner(glyph, false);
            const exit = index === line.length - 1 ? null : corner(glyph, true);
            const first = glyph.find(contour => contour.includes(entry))!;
            const last = exit ? glyph.find(contour => contour.includes(exit!)) : undefined;
            const ordered = [first, ...glyph.filter(contour => contour !== first && contour !== last)];
            if (last && last !== first) ordered.push(last);

            if (previousExit) {
                addScan([previousExit, entry], true);
                transfers.moveTo(...previousExit);
                transfers.lineTo(...entry);
            }
            let departure:Point[]|null = null;
            for (const [contourIndex, contour] of ordered.entries()) {
                if (contourIndex > 0) length += 63; // Blank jumps inside a letter.
                const ring = contour.slice(0, -1);
                const start = contour === first ? ring.indexOf(entry) : contour === last ? ring.indexOf(exit!) : 0;
                const circuit = ring.slice(start).concat(ring.slice(0, start));
                circuit.push(circuit[0]);
                addScan(circuit);

                if (contour === first && first === last && entry !== exit) {
                    departure = circuit.slice(0, circuit.indexOf(exit!) + 1);
                }
            }
            if (departure || (first === last && ordered.length > 1)) {
                if (ordered.length > 1) length += 63;
                if (departure) addScan(departure);
            }
            previousExit = exit;
        }
        length += 63; // Blank the beam when it moves to the next line or restarts.
    }
    for (const points of contours) {
        outline.moveTo(...points[0]);
        for (let i = 1; i < points.length - 1; i++) outline.lineTo(...points[i]);
        outline.closePath();
    }

    return { ...bounds, outline, transfers, edges, length };
}

function createDmgRenderer(gl:WebGL2RenderingContext) {
    const program = link(gl, postVertex, dmgFragment);
    const vao = gl.createVertexArray();
    const texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE6);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.useProgram(program);
    gl.uniform1i(gl.getUniformLocation(program, "outlineMask"), 6);
    const resolution = gl.getUniformLocation(program, "resolution");
    const laserHead = gl.getUniformLocation(program, "laserHead");
    const opacity = gl.getUniformLocation(program, "opacity");
    const mask = document.createElement("canvas");
    const ctx = mask.getContext("2d")!;

    function strokeRange(edges:Edge[], start:number, end:number) {
        const bright = new Path2D();
        const dim = new Path2D();
        for (const edge of edges) {
            if (edge.end <= start) continue;
            if (edge.start >= end) break;
            const from = (Math.max(start, edge.start) - edge.start) / edge.distance;
            const to = (Math.min(end, edge.end) - edge.start) / edge.distance;
            const path = edge.transfer ? dim : bright;
            path.moveTo(edge.x + edge.dx * from, edge.y + edge.dy * from);
            path.lineTo(edge.x + edge.dx * to, edge.y + edge.dy * to);
        }
        const alpha = ctx.globalAlpha;
        ctx.stroke(bright);
        ctx.globalAlpha = 0.34 * alpha;
        ctx.stroke(dim);
        ctx.globalAlpha = alpha;
    }

    const trails = [
        { from: 0.36, to: 0.24, alpha: 0.11 },
        { from: 0.24, to: 0.13, alpha: 0.27 },
        { from: 0.13, to: 0.055, alpha: 0.52 },
        { from: 0.055, to: 0, alpha: 0.88 },
    ];
    let lastTime = -1, lastJitter = -1, lastSweep = -1, lastStyle = -1;
    let headX = 0, headY = 0, headIntensity = 0;

    let lastFont:Font|undefined, lastText:string|undefined, lastSize:number|undefined, trace:ReturnType<typeof createDmgTrace>;
    return (width:number, height:number, time:number, sweep:number, jitter:number, font:Font, text:string, size:number, pulse:number, brightness:number, glow:number, style:number, ink:number[], haloInk:number[], effectMode:number, effectAmount:number, effectSpeed:number) => {
        const animated=style===0;
        if(!animated)jitter=0;
        const textChanged = !trace || font !== lastFont || text !== lastText;
        if (textChanged) {
            lastFont = font;
            lastText = text;
            trace = createDmgTrace(layoutDmgText(font, text));
        }
        const { left, right, top, bottom, outline, transfers, edges, length } = trace;
        const scan = sweep + jitter * 0.075 * (1 - Math.cos(time * 4.7));
        const progress = (scan % 1) * length;
        const tick = Math.floor(time * 32);
        const noise = (seed:number) => {
            const value = Math.sin(tick * 91.719 + seed) * 43758.5453;
            return 2 * (value - Math.floor(value)) - 1;
        };
        const offsetX = jitter * (5.5 * noise(1.7) + 1.7 * Math.sin(time * 83));
        const offsetY = jitter * (3.9 * noise(7.3) + 1.2 * Math.sin(time * 59));
        const shimmer = animated ? 0.90 + jitter * (0.25 * noise(13.9) + 0.20 * Math.sin(time * TAU * 16.7)
                                     + 0.15 * Math.sin(time * TAU * 27.3 + 0.7)) : 1;
        
        gl.viewport(0, 0, width, height);
        gl.disable(gl.BLEND);
        gl.disable(gl.DEPTH_TEST);
        gl.activeTexture(gl.TEXTURE6);
        gl.bindTexture(gl.TEXTURE_2D, texture);

        const resized = mask.width !== width || mask.height !== height || lastTime < 0;
        if (resized || textChanged || size !== lastSize || style !== lastStyle || (animated && (time !== lastTime || jitter !== lastJitter || sweep !== lastSweep))) {
            if (resized) {
                mask.width = width;
                mask.height = height;
            }
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, width, height);
            const scale = size * Math.min(width * 0.83 / Math.max(right - left, 1),
                                          height * 0.64 / Math.max(bottom - top, 1));
            const x = (width - (left + right) * scale) * 0.5 + offsetX;
            const y = (height - (top + bottom) * scale) * 0.5 + offsetY;
            ctx.setTransform(scale, 0, 0, scale, x, y);
            ctx.strokeStyle = "#fff";
            ctx.lineCap = ctx.lineJoin = "round";
            ctx.lineWidth = Math.max(1.2, Math.min(width, height) * 0.0024) / scale;

            ctx.globalCompositeOperation='source-over';ctx.globalAlpha=1;ctx.fillStyle='#fff';
            if(!animated){
                if(style===3)ctx.stroke(outline);
                else ctx.fill(outline,'nonzero');
                headIntensity=0;
            }else{
            // A dim trace from earlier scans keeps the complete mark visible.
            ctx.globalCompositeOperation = "source-over";
            ctx.globalAlpha = 0.30 + jitter * 0.10 * Math.sin(time * TAU * 9.1);
            ctx.stroke(outline);
            ctx.globalAlpha *= 0.24;
            ctx.stroke(transfers);

            ctx.globalCompositeOperation = "lighter";
            for (const trail of trails) {
                ctx.globalAlpha = trail.alpha;
                const start = progress - trail.from * length;
                const end = progress - trail.to * length;
                if (start < 0) strokeRange(edges, start + length, Math.min(0, end) + length);
                if (end > 0) strokeRange(edges, Math.max(0, start), end);
            }
            ctx.globalAlpha = 1;

            const edge = edges.find(edge => edge.start <= progress && progress < edge.end);
            headIntensity = edge ? (edge.transfer ? 0.42 : 1) : 0;
            if (edge) {
                const along = (progress - edge.start) / edge.distance;
                headX = x + (edge.x + edge.dx * along) * scale;
                headY = height - (y + (edge.y + edge.dy * along) * scale);
            }

            }
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
            if (resized) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, mask);
            else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, mask);
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
            lastTime = time;
            lastStyle = style;
            lastSweep = sweep;
            lastJitter = jitter;
            lastSize = size;
        }
        gl.useProgram(program);
        gl.bindVertexArray(vao);
        gl.uniform2f(resolution, width, height);
        gl.uniform3f(laserHead, headX, headY, headIntensity);
        gl.uniform1f(opacity, shimmer);
        gl.uniform1i(gl.getUniformLocation(program,'effectMode'),effectMode);
        gl.uniform1f(gl.getUniformLocation(program,'effectAmount'),effectAmount);
        gl.uniform1f(gl.getUniformLocation(program,'effectTime'),time*effectSpeed);
        gl.uniform1i(gl.getUniformLocation(program,'textStyle'),style);
        gl.uniform3fv(gl.getUniformLocation(program,'ink'),ink);
        gl.uniform3fv(gl.getUniformLocation(program,'haloInk'),haloInk);
        gl.uniform1f(gl.getUniformLocation(program,"brightness"), brightness);
        gl.uniform1f(gl.getUniformLocation(program,"glow"), glow);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
}

export function createTextDraw(gl:WebGL2RenderingContext){
    // Trace cached masks from the selected downloaded Google font.

    const draw=createDmgRenderer(gl);
    return (width:number,height:number,time:number,options:TextOptions)=>{
        const style=['laser','flat','neon','outline'].indexOf(options.style);
        const custom=[1,3,5].map(offset=>parseInt(options.customColor.slice(offset,offset+2),16)/255);
        const [ink,halo]=options.color==='custom'?[custom,custom]:(TEXT_PALETTES[options.color]??TEXT_PALETTES.red);
        return draw(width,height,time,options.scan??time*options.speed,options.jitter,
        googleFontOutlines(options.font,options.text),options.text,options.size/100,0,options.brightness,options.glow,style,ink,halo,['none','tears','rgb','crt','flicker','echo','meltdown'].indexOf(options.effect),options.effectAmount,options.effectSpeed);
    };
};
