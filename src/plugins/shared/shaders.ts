export const shapeSource = `
uniform int polygonSides;
float shapeRadius(float angle){
    if(polygonSides<3)return 1.;
    float halfAngle=3.14159265359/float(polygonSides);
    float local=mod(angle-1.57079632679+halfAngle,2.*halfAngle)-halfAngle;
    return cos(halfAngle)/cos(local);
}
vec2 shapePoint(float angle){return vec2(cos(angle),sin(angle))*shapeRadius(angle);}
float shapeMetric(vec2 p){float radius=length(p);if(radius<.000001)return 0.;return radius/shapeRadius(atan(p.y,p.x));}
float shapeNormal(float angle){
    if(polygonSides<3)return angle;
    float halfAngle=3.14159265359/float(polygonSides);
    return angle-(mod(angle-1.57079632679+halfAngle,2.*halfAngle)-halfAngle);
}
`;
export const paletteSource = `
uniform int palette;
vec3 hue(float h){return clamp(abs(fract(h+vec3(0.,2./3.,1./3.))*6.-3.)-1.,0.,1.);}
vec3 paletteColor(float f){
    f=clamp(f,0.,1.);
    if(palette==1){
        vec3 low=mix(vec3(.19,.34,.32),vec3(.44,.36,.25),smoothstep(0.,.55,f));
        return mix(low,vec3(.39,.25,.34),smoothstep(.45,1.,f));
    }
    if(palette==2) return mix(vec3(.18,.009,.019),vec3(.62,.07,.09),f);
    if(palette==3) return mix(vec3(.018,.035,.14),vec3(.09,.29,.62),f);
    if(palette==4) return mix(vec3(.48,.035,.065),vec3(.045,.16,.48),smoothstep(.15,.85,f));
    if(palette==5) return mix(vec3(.12,.13,.15),vec3(.40,.42,.45),f);
    if(palette==6) return mix(vec3(.34,.37,.41),vec3(.76,.80,.86),f);
    if(palette==7) return mix(vec3(.70,.74,.80),vec3(1.),f);
    if(palette==8) return mix(vec3(.46,.38,.29),vec3(1.,.90,.73),f);
    if(palette==9) return mix(vec3(.68,.02,.075),vec3(1.,.18,.25),f);
    if(palette==10) return mix(vec3(.035,.18,.76),vec3(.20,.60,1.),f);
    if(palette==11) return mix(vec3(.015,.28,.055),vec3(.25,1.,.38),f);
    if(palette==12) return mix(vec3(.36,.12,.008),vec3(1.,.64,.08),f);
    return mix(vec3(.02),hue(.32+f*.66),.98);
}`;
export const screenVertex=`#version 300 es
precision highp float;
precision highp int;
out vec2 uv;
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);uv=p;gl_Position=vec4(p*2.-1.,0,1);}`;
