/*
 * Adapted from “Auroras” by nimitz, 2017 (@stormoid).
 * https://www.shadertoy.com/view/XtGGRt
 * Creative Commons Attribution-NonCommercial-ShareAlike 3.0 Unported
 * https://creativecommons.org/licenses/by-nc-sa/3.0/
 * Contact the original author for other licensing options.
 *
 * This adapted shader is distributed under the same license. Changes:
 * world-oriented sky rays, playback clock/speed, mountain occlusion,
 * daylight attenuation, linear-light output, and adjustable emission.
 * The surrounding scene renderer is separate from this adaptation.
 */
export const auroraShaderSource = `
    mat2 auroraRotation(float angle){
        float c=cos(angle),s=sin(angle);
        return mat2(c,s,-s,c);
    }
    float auroraTri(float x){return clamp(abs(fract(x)-.5),.01,.49);}
    vec2 auroraTri2(vec2 p){
        return vec2(auroraTri(p.x)+auroraTri(p.y),auroraTri(p.y+auroraTri(p.x)));
    }
    float auroraCurtainNoise(vec2 p,mat2 drift){
        float z=1.8,z2=2.5,rz=0.;
        p*=auroraRotation(p.x*.06);
        vec2 bp=p;
        const mat2 octaveRotation=mat2(.95534,.29552,-.29552,.95534);
        for(int octave=0;octave<5;octave++){
            vec2 dg=auroraTri2(bp*1.85)*.75;
            dg*=drift;
            p-=dg/z2;
            bp*=1.3;
            z2*=.45;
            z*=.42;
            p*=1.21+(rz-1.)*.02;
            rz+=auroraTri(p.x+auroraTri(p.y))*z;
            p*=-octaveRotation;
        }
        return clamp(1./pow(max(rz*29.,.0001),1.3),0.,.55);
    }
    vec4 renderAurora(vec3 ray,float maxDistance){
        if(ray.y<=0. || auroraGlow<=0.)return vec4(0,0,0,1);
        // Mountains are in kilometers, while the reference uses a compact sky space.
        // The first emitting layer is 80 km up; nearer geometry hides the curtains.
        if(maxDistance<cloudShellDistance(80.,ray.y))return vec4(0,0,0,1);
        float maxAltitude=length(ray*maxDistance+vec3(0,earthRadius,0))-earthRadius;
        vec3 ro=vec3(0,0,-6.7),rd=vec3(ray.x,ray.y,-ray.z);
        // A deterministic playback clock also keeps offline exports frame accurate.
        mat2 drift=auroraRotation(sceneTime*auroraSpeed*.06);
        float dither=.006*fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,4.1414)))*43758.5453);
        vec4 sum=vec4(0),average=vec4(0);
        for(int sampleIndex=0;sampleIndex<50;sampleIndex++){
            float i=float(sampleIndex);
            float height=.8+pow(i,1.4)*.002;
            if(height*100.>maxAltitude)break;
            float distance=height/(rd.y*2.+.4)-dither*smoothstep(0.,15.,i);
            vec3 position=ro+distance*rd;
            float density=auroraCurtainNoise(position.zx,drift);
            vec3 tint=sin(1.-vec3(2.15,-.5,1.2)+i*.043)*.5+.5;
            vec4 layer=vec4(tint*density,density);
            average=mix(average,layer,.5);
            sum+=average*exp2(-i*.065-2.5)*smoothstep(0.,5.,i);
        }
        sum*=clamp(rd.y*15.+.4,0.,1.);
        vec3 display=smoothstep(vec3(0),vec3(1.5),sum.rgb*1.8);
        // The reference outputs display color; our scene shades in linear light.
        vec3 emission=pow(display,vec3(2.2))*2.;
        float visibility=mix(1.,.025,daylight());
        return vec4(emission*auroraGlow*visibility,1.);
    }
`;
