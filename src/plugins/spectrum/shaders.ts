import { shapeSource, paletteSource } from '../shared/shaders.js';
const spectrumPaletteSource = `
${paletteSource}
uniform bool invertPalette;
vec3 applyPaletteInversion(vec3 tint) {
    return invertPalette ? vec3(1.) - tint : tint;
}
`;
export const discFragment = `#version 300 es
precision highp float;
precision highp int;
${shapeSource}
in vec2 uv;
uniform vec2 resolution;
uniform float size;
${spectrumPaletteSource}
layout(location=0) out vec4 color;
layout(location=1) out vec4 occupied;
void main() {
    vec2 p=(uv-.5)*resolution/(min(resolution.x,resolution.y)*.34*size);
    float r=shapeMetric(p),a=atan(p.y,p.x);
    float pixel=1./(min(resolution.x,resolution.y)*.34*size);
    float edge=1.-smoothstep(pixel*.6,pixel*2.2,abs(r-1.));
    float halo=exp(-abs(r-1.)*95.)*.18;
    vec3 neon=palette==0?mix(vec3(.08,.68,1.),vec3(.55,.12,1.),.5+.5*sin(a+.7)):paletteColor(fract(a/6.283185+.5));
    neon=applyPaletteInversion(neon);
    // A flat black interior; only the perimeter emits light.
    color=vec4(neon*(edge+halo),1.);
    occupied=vec4(0.);
}`;
export const chipVertex = `#version 300 es
precision highp float;
precision highp int;
${shapeSource}
layout(location=0) in vec2 local;
layout(location=2) in vec4 instance;
layout(location=3) in float historyAge;
uniform vec2 resolution;
uniform float size,thickness,twist,time,wave,waveRadius,beatId,angularHalfWidth,depthStep;
uniform int motionMode;
out vec2 chipUV;
flat out float energy,frequency,radius,age;
void main() {
    float a=instance.x,r=instance.y,e=instance.z;
    float fusion=smoothstep(1.,2.,thickness);
    float halfWidth=min((.004+e*.010)*sqrt(max(0.,r)),.0048/max(.15,r))*min(thickness,1.);
    float discrete=min(.992,r)+local.y*halfWidth;
    // Exact Voronoi boundaries in age-space close radial gaps at every radius.
    float cellHalfAge=.5*depthStep;
    float inner=sqrt(max(0.,r*r-cellHalfAge));
    float outer=sqrt(min(1.,r*r+cellHalfAge));
    float radial=mix(discrete,mix(inner,outer,local.y*.5+.5),fusion);
    float angle=a+local.x*angularHalfWidth*mix(.78,1.015,fusion);
    // Deform each vertex, keeping the rim anchored and twisting deeper radii.
    angle+=twist*4.*pow(max(0.,1.-radial),1.45)*(1.+.08*sin(time*.45));
    // A traveling, damped compression displaces the mesh itself. No light ring.
    float distanceFromFront=radial-waveRadius;
    float packet=exp(-pow(distanceFromFront/.105,2.))*wave;
    float anchor=smoothstep(.07,.20,radial)*(1.-smoothstep(.92,1.,radial));
    radial+=sin(distanceFromFront*43.)*packet*.075*anchor;
    angle+=cos(distanceFromFront*34.)*packet*.075*anchor*(.7+.3*sin(a*3.+beatId));
    vec2 position=shapePoint(angle)*radial;
    vec2 scale=vec2(min(resolution.x,resolution.y))/resolution*.68*size;
    gl_Position=vec4(position*scale,0.,1.);
    chipUV=local;energy=e;frequency=instance.w;radius=r;age=historyAge;
}`;
export const chipFragment = `#version 300 es
precision highp float;
precision highp int;
in vec2 chipUV;
flat in float energy,frequency,radius,age;
uniform int motionMode;
uniform float thickness;
layout(location=0) out vec4 color;
layout(location=1) out vec4 occupied;
${spectrumPaletteSource}
void main(){
    if(energy<.004 || radius<=0. || age>=1.) discard;
    vec2 distanceToEdge=1.-abs(chipUV);
    vec2 aa=max(fwidth(chipUV),vec2(.001));
    float coverage=smoothstep(0.,aa.x,distanceToEdge.x)*smoothstep(0.,aa.y,distanceToEdge.y);
    float fusion=smoothstep(1.,2.,thickness);
    coverage=mix(coverage,1.,fusion);
    float border=(1.-smoothstep(.06,.30,min(distanceToEdge.x,distanceToEdge.y)))*(1.-fusion);
    float lifecycle=motionMode==0?pow(clamp(radius,0.,1.),.32)*(1.-smoothstep(.965,1.,age)):
        smoothstep(0.,.045,age)*(1.-smoothstep(motionMode==1?.82:.55,1.,age));
    float fade=lifecycle*smoothstep(.004,.09,energy);
    vec3 neon=applyPaletteInversion(paletteColor(frequency));
    vec3 c=neon*(.18+fusion*.55+border*.85)*(.35+energy*.9)+vec3(.10)*border*energy;
    color=vec4(c,coverage*fade);
    occupied=vec4(vec3(1.),coverage);
}`;
export const spireVertex=`#version 300 es
precision highp float;
precision highp int;
${shapeSource}
layout(location=0) in vec3 local;
layout(location=1) in vec2 faceUV;
layout(location=2) in vec4 instance;
layout(location=3) in float historyAge;
uniform vec2 resolution;
uniform float size,thickness,twist,time,wave,waveRadius,beatId,spireHeight,angularHalfWidth,depthStep;
uniform int motionMode,spireStyle;
out vec3 world;
out vec2 surfaceUV;
flat out float energy,frequency,depthFade;
void main(){
    float r=instance.y,e=instance.z;
    float progress=clamp(1.-r*r,0.,1.);
    float age=clamp(historyAge,0.,1.);
    // History travels down the cylinder; perspective draws it into the center.
    float depth=9.*progress/(1.025-progress);
    float depthHalf=min(.35,.065/(1.025-progress));
    float wallRadius=.985;
    float projectedRadius=4./(4.+depth);
    float delta=projectedRadius-waveRadius;
    float packet=exp(-pow(delta/.105,2.))*wave;
    float angle=instance.x+twist*4.*pow(progress,1.45)*(1.+.08*sin(time*.45));
    angle+=packet*.065*cos(delta*34.)*(.7+.3*sin(instance.x*3.+beatId));
    float normalAngle=shapeNormal(angle);
    vec3 radial=vec3(cos(normalAngle),sin(normalAngle),0.);
    vec3 tangent=vec3(-sin(normalAngle),cos(normalAngle),0.);
    // Straight cuboids grow radially inward from the cylinder's inner wall.
    float growth=smoothstep(0.,.055,age)*min(.86,e*spireHeight*.72);
    growth*=1.+packet*.2*sin(delta*43.);
    vec3 shaped=local;
    if(spireStyle==1) shaped.xz*=mix(1.,.10,local.y);
    if(spireStyle==4){shaped.xz*=mix(1.,.16,local.y);shaped.x+=local.y*.62;shaped.z+=local.y*.35;}
    float width=angularHalfWidth*.75*mix(.65,1.,min(thickness,2.)/2.);
    vec3 wall=vec3(shapePoint(angle)*wallRadius,0.);
    if(polygonSides>=3){
        float halfSide=sin(3.14159265359/float(polygonSides))*wallRadius;
        width=min(width,halfSide*.92);
        float lateral=clamp(dot(wall,tangent),-halfSide+width,halfSide-width);
        wall=radial*dot(wall,radial)+tangent*lateral;
    }
    world=wall-radial*shaped.y*growth+tangent*shaped.x*width;
    world.z=-depth+shaped.z*depthHalf;
    float cameraDepth=4.-world.z;
    vec2 scale=vec2(min(resolution.x,resolution.y))/resolution*.68*size;
    gl_Position=vec4(world.xy*scale*4.,1.00020002*cameraDepth-.2000200,cameraDepth);
    surfaceUV=faceUV;energy=e;frequency=instance.w;
    depthFade=motionMode==0?pow(max(0.,1.-age),.28)*(1.-smoothstep(.965,1.,age)):
        smoothstep(0.,.045,age)*(1.-smoothstep(motionMode==1?.82:.55,1.,age));
    if(motionMode>=2)depthFade*=.70+.30*projectedRadius;
}`;
export const spireFragment=`#version 300 es
precision highp float;
precision highp int;
in vec3 world;
in vec2 surfaceUV;
flat in float energy,frequency,depthFade;
uniform float spireHeight;
uniform int spireStyle;
layout(location=0) out vec4 color;
layout(location=1) out vec4 occupied;
${spectrumPaletteSource}
void main(){
    if(energy<.004 || depthFade<.001 || spireHeight<=0.) discard;
    vec3 normal=normalize(cross(dFdx(world),dFdy(world)));
    vec3 view=normalize(vec3(0,0,4.)-world);
    if(dot(normal,view)<0.) normal=-normal;
    float lighting=.14+.55*max(dot(normal,normalize(vec3(-.5,.7,1.))),0.);
    vec2 distances=(1.-abs(surfaceUV))/max(fwidth(surfaceUV),vec2(.001));
    float edge=1.-smoothstep(.55,1.55,min(distances.x,distances.y));
    vec3 neon=applyPaletteInversion(paletteColor(frequency));
    vec3 c=neon*(lighting*.42+edge*(.65+energy*.5));
    if(spireStyle==5){
        vec2 panel=surfaceUV*.5+.5;
        vec2 tile=fract(panel*vec2(4.,14.));
        float window=smoothstep(.12,.24,tile.x)*(1.-smoothstep(.72,.86,tile.x))*
            smoothstep(.12,.24,tile.y)*(1.-smoothstep(.65,.82,tile.y));
        float occupied=step(.35,fract(sin(dot(floor(panel*vec2(4.,14.)),vec2(12.9,78.2))+frequency*93.)*43758.5));
        c=neon*(.035+edge*.8+window*occupied*(.45+energy*.75));
    }
    // Fade the opaque faces and their glowing outlines over the full tunnel depth.
    color=vec4(c*depthFade*smoothstep(.004,.09,energy),1.);
    occupied=vec4(1.);
}`;
export const laserFragment=`#version 300 es
precision highp float;
precision highp int;
${shapeSource}
in vec2 uv;
uniform sampler2D occupancy;
uniform vec2 resolution;
uniform float size,twist,time,beatId;
uniform bool laserTowers,laserWhite;
uniform int burstCount;
uniform vec4 bursts[12];
out vec4 color;
${spectrumPaletteSource}
float hash(float x){return fract(sin(x*127.1+beatId*63.7)*43758.5453);}
float noise(float x,float seed){float i=floor(x),f=fract(x);return mix(hash(i+seed),hash(i+1.+seed),f*f*(3.-2.*f));}
float openAlley(vec2 q){
    vec2 px=1.2/resolution;
    float solid=texture(occupancy,q).r;
    solid=max(solid,texture(occupancy,q+vec2(px.x,0)).r);
    solid=max(solid,texture(occupancy,q-vec2(px.x,0)).r);
    solid=max(solid,texture(occupancy,q+vec2(0,px.y)).r);
    solid=max(solid,texture(occupancy,q-vec2(0,px.y)).r);
    return 1.-smoothstep(.02,.30,solid);
}
void main(){
    float scale=min(resolution.x,resolution.y)*.34*size;
    vec2 p=(uv-.5)*resolution/scale;
    float r=shapeMetric(p),a=atan(p.y,p.x);
    if(r>1.025 || r<.004){color=vec4(0,0,0,1);return;}
    float passage=openAlley(uv);
    if(passage<.001){color=vec4(0,0,0,1);return;}
    float progress=max(0.,1.-r);
    if(laserTowers){float depth=max(0.,4.*(.985/max(r,.001)-1.));progress=clamp(1.025*depth/(9.+depth),0.,1.);}
    float torsion=twist*4.*pow(progress,1.45)*(1.+.08*sin(time*.45));
    float mouth=(1.-smoothstep(1.,1.025,r))*smoothstep(.004,.022,r);
    vec3 emission=vec3(0.);
    for(int i=0;i<12;i++){
        if(i>=burstCount) break;
        vec4 burst=bursts[i];
        if(burst.w<.001) continue;
        float seed=float(i)*157.+29.;
        float path=burst.x+torsion;
        float distance=atan(sin(a-path),cos(a-path));
        if(abs(distance)>.075) continue;
        float grain=noise(r*165.+time*33.,seed);
        float jitter=(noise(r*83.-time*21.,seed+300.)-.5)*.009;
        jitter+=sin(r*245.+time*97.+seed)*.0015;
        float coreWidth=max(.0017,.80/(scale*max(r,.02)))*(.65+grain*.85);
        float core=exp(-pow((distance-jitter)/coreWidth,2.));
        float branch=(noise(r*59.+time*15.,seed+600.)-.5)*.013;
        float filament=exp(-pow((distance-jitter-branch)/(coreWidth*.55),2.))*.6;
        float corona=exp(-pow((distance-jitter)/(coreWidth*3.2),2.))*.55;
        float spark=exp(-pow((r-burst.z)/(.010+.027*burst.z),2.));
        float tail=step(burst.z,r)*exp(-(r-burst.z)/(.18+.07*grain));
        float fragments=.28+.95*noise(r*350.-time*64.,seed+900.);
        float flicker=.65+.65*hash(floor(time*55.)+seed+1200.);
        float sparks=step(.96,hash(floor(r*420.)+floor(time*47.)*31.+seed));
        float longitudinal=(spark*2.2+tail)*fragments*flicker;
        vec3 neon=laserWhite?vec3(1.):applyPaletteInversion(paletteColor(burst.y));
        // Preserve palette hue but give the emission enough energy to drive bloom.
        if(!laserWhite)neon/=max(.25,max(neon.r,max(neon.g,neon.b)));
        vec3 hot=laserWhite?vec3(1.):mix(neon,vec3(1.),.42);
        emission+=(neon*(core+filament+corona)+hot*core*(spark+sparks*.8))*
            longitudinal*burst.w*4.*mouth*passage;
    }
    color=vec4(emission,1.);
}`;
