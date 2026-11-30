/*
 * Ocean wave model adapted from “Seascape” by Alexander Alekseev (TDM), 2014.
 * https://www.shadertoy.com/view/Ms2SD1
 * https://github.com/tdmaav/shadertoy/blob/6503cb9a0d379777615303b1e7e03681e113bc70/Seascape.shader
 * Also used by stilltravelling's “Imposter Syndrome”, the requested reference:
 * https://www.shadertoy.com/view/cdlyWr
 *
 * Creative Commons Attribution-NonCommercial-ShareAlike 3.0 Unported
 * https://creativecommons.org/licenses/by-nc-sa/3.0/
 * Contact the original author for other licensing options: tdmaav@gmail.com
 * This adapted shader is under the same license. Changes: world-space sea level,
 * bounded tracing, distance-filtered detail, playback speed, scene sky/sun lighting,
 * and laser reflections. The reference's standalone sky and camera are omitted.
 */
export const oceanShaderSource = `
    float oceanOctave(vec2 uv,float choppy){
        uv+=noise(uv)*2.-1.;
        vec2 waves=1.-abs(sin(uv)),swell=abs(cos(uv));
        waves=mix(waves,swell,waves);
        return pow(max(0.,1.-pow(waves.x*waves.y,.65)),choppy);
    }
    float oceanHeight(vec2 position,int octaves,float footprint){
        float frequency=.16,amplitude=.35,choppy=4.,height=0.;
        float clock=1.+sceneTime*waveSpeed*.8;
        vec2 uv=position;uv.x*=.75;
        const mat2 octave=mat2(1.6,1.2,-1.2,1.6);
        for(int i=0;i<5;i++){
            if(i>=octaves)break;
            float filtered=1.-smoothstep(.35,1.4,footprint*frequency);
            float pair=oceanOctave((uv+clock)*frequency,choppy)+oceanOctave((uv-clock)*frequency,choppy);
            height+=pair*amplitude*filtered;
            uv*=octave;frequency*=1.9;footprint*=2.;amplitude*=.22;
            choppy=mix(choppy,1.,.2);
        }
        return height-.48;
    }
    float oceanSurface(vec3 origin,vec3 ray,out vec3 point){
        // The height field lies inside this slab, with mean sea level at ground zero.
        float low=max(0.,(.44-origin.y)/ray.y);
        float high=min(2000.,(-.48-origin.y)/ray.y);
        point=origin+ray*high;
        if(high<=low)return 10000.;
        float above=(origin+ray*low).y-oceanHeight((origin+ray*low).xz,3,0.);
        float below=(origin+ray*high).y-oceanHeight((origin+ray*high).xz,3,0.);
        if(below>0.)return high;
        for(int stepIndex=0;stepIndex<9;stepIndex++){
            float distance=mix(low,high,clamp(above/max(above-below,.00001),.03,.97));
            point=origin+ray*distance;
            float gap=point.y-oceanHeight(point.xz,3,0.);
            if(abs(gap)<.001)return distance;
            if(gap<0.){high=distance;below=gap;}else{low=distance;above=gap;}
        }
        float distance=mix(low,high,above/max(above-below,.00001));
        point=origin+ray*distance;
        return distance;
    }
    vec3 renderOcean(vec3 origin,vec3 ray,out float surfaceDepth){
        vec3 point;
        surfaceDepth=oceanSurface(origin,ray,point);
        float footprint=max(.015,surfaceDepth*1.28/(resolution.y*cameraZoom));
        float epsilon=max(.015,footprint*.6);
        float height=oceanHeight(point.xz,5,footprint);
        vec3 normal=normalize(vec3(height-oceanHeight(point.xz+vec2(epsilon,0),5,footprint),epsilon,height-oceanHeight(point.xz+vec2(0,epsilon),5,footprint)));
        normal=normalize(mix(normal,vec3(0,1,0),smoothstep(80.,1400.,surfaceDepth)*.85));
        vec3 reflectedRay=reflect(ray,normal);
        reflectedRay.y=max(.001,reflectedRay.y);
        reflectedRay=normalize(reflectedRay);
        vec3 reflection=skyColor(reflectedRay)*dayBrightnessScale();
        float facing=clamp(dot(normal,-ray),0.,1.);
        float fresnel=.02+.98*pow(1.-facing,5.);
        float day=daylight();
        vec3 sun=sunDirection();
        float crest=pow(max(dot(normal,sun)*.4+.6,0.),40.);
        vec3 water=vec3(.003,.025,.035)*mix(.04,1.,day)+vec3(.025,.12,.13)*crest*day;
        water+=vec3(.015,.07,.065)*max(0.,height+.16)*day;
        vec3 radiance=mix(water*dayBrightnessScale(),reflection,fresnel);
        // A broader secondary glint prevents distant subpixel highlights from flickering.
        float exponent=mix(180.,35.,smoothstep(8.,250.,surfaceDepth));
        float highlight=pow(max(dot(reflect(ray,normal),sun),0.),exponent);
        radiance+=sunlight()*dayBrightnessScale()*highlight*.75;
        if(objectMode==1 && nearObject(point,reflectedRay,2.7)){
            radiance+=laserEdges(point+normal*.015,reflectedRay,10000.)*mix(.12,.65,fresnel);
        }
        vec3 horizon=skyColor(normalize(vec3(ray.x,.002,ray.z)))*dayBrightnessScale();
        float hazeAmount=1.-exp(-surfaceDepth*.0013*haze);
        return mix(radiance,horizon,hazeAmount);
    }
`;
