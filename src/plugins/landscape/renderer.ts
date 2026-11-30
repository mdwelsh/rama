import type {RenderServices} from '../types.js';
import {auroraShaderSource} from './aurora-shader.js';
import {oceanShaderSource} from './ocean-shader.js';
import {neonLandscapeSource} from './neon-landscape.js';
import {alienSkySource,alienMountainSource,alienSurfaceSource} from './alien-landscape.js';
import {sphereInteriorSource} from './sphere-interior.js';
import {landscapeAngle} from './motion.js';
import {images} from './resources.js';
type Pass={program:WebGLProgram;uniforms:Record<string,WebGLUniformLocation|null>;geometryAngle?:number};
export function createLandscapeRenderer({gl,settings,$,isExporting,integrateControl}:RenderServices,landscape:string){
if(!images.concrete||!images.mud||!images.snow)throw new Error('Landscape textures are not ready. Reload to retry.');
const exportState={get active(){return isExporting();}};
const wrap=(n:number,p:number)=>((n%p)+p)%p;
function playbackMotionAt(time:number){return {day:settings['sl-time-of-day']+time*settings['sl-day-speed'],orbit:settings['sl-camera-orbit']+time*settings['sl-orbit-speed'],rotation:landscapeAngle(time,integrateControl,$('sl-cube-rotation').checked)};}
const textures=new Map<number,WebGLTexture>();
function bindTextures(){for(const [unit,texture] of textures){gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(unit===1?gl.TEXTURE_3D:gl.TEXTURE_2D,texture);}}
    const vertex=`#version 300 es
    const vec2 vertices[3]=vec2[3](vec2(-1,-1),vec2(3,-1),vec2(-1,3));
    void main(){gl_Position=vec4(vertices[gl_VertexID],0,1);}`;
    const fragment=`#version 300 es
    precision highp float;
    uniform vec2 resolution;
    uniform sampler2D concrete, mud, snow, cloudMap, mountainMap;
    uniform highp sampler3D cloudNoise;
    uniform float exposure, dayBrightness, haze, timeOfDay, cameraOrbit, cameraElevation, cameraZoom, cameraDistance;
    uniform float cloudSparsity, cloudSpeed, sceneTime, cloudHeight, cloudFluffiness;
    uniform vec3 edgeA[32], edgeB[32];
    uniform vec2 edgeRange[32];
    uniform vec3 faceA[24],faceB[24],faceC[24],faceD[24];
    uniform int objectMode;
    uniform int landscapeMode;
    uniform float mountainHeight,mountainDistance,crackScale,skyOchre,auroraGlow,auroraSpeed,iceSheen,waveSpeed;
    uniform float neonGlow,gridSpacing,skylineHeight,skylineDistance;
    uniform float alienMotion,alienSurfaceGlow,gasDensity,starBrightness,starGlow,ringBrightness,ringDensity,ringColoration,ringOpacityVariation,ringTilt,ringInnerAltitude,alienReflectance,observerLatitude,ringOuterAltitude;
    uniform float sphereRadius,sphereOffset,sphereReflectance,sphereTransparency,sphereGridGlow,sphereGridSpacing;
    uniform bool sphereGridEnabled;
    uniform vec4 sphereLights[8];
    uniform float laserSpeed,laserBrightness,laserGlow,laserWidth,laserTrail,glassOpacity,glassReflection;
    const vec3 objectCenter=vec3(0.,1.15,-7.);
    out vec4 color;
    float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
    float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}
    float luminance(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
    // An art-directed 24-hour cycle: sunrise 06:00, sunset 18:00.
    // The arc rises on the left, crosses overhead/behind the camera, and sets right.
    vec3 sunDirection(){
        float angle=(timeOfDay-6.)*3.14159265/12.;
        return normalize(vec3(-.55*cos(angle),.8*sin(angle),1.45*sin(angle)-.8));
    }
    float daylight(){return smoothstep(-.12,.20,sunDirection().y);}
    float dayBrightnessScale(){return mix(1.,dayBrightness,daylight());}
    vec3 sunlight(){
        float elevation=sunDirection().y;
        vec3 tint=mix(vec3(1.6,.32,.07),vec3(1.02,.96,.85),smoothstep(.015,.48,elevation));
        return tint*smoothstep(-.014,.16,elevation);
    }
    const float earthRadius=6371.; // Cloud-space units are kilometers.
    vec2 cloudCeiling(){return vec2(cloudHeight,cloudHeight+mix(.16,1.5,cloudFluffiness));}
    float cloudNoiseValue(vec3 p,float footprint){
        return textureLod(cloudNoise,p,max(0.,log2(max(footprint*64.,1.)))).r;
    }
    float cloudDensity(vec3 point,float footprint){
        if(cloudSparsity>=.999)return 0.;
        vec2 ceiling=cloudCeiling();
        // A curved shell continues to the horizon instead of ending at a distance cutoff.
        float altitude=length(point+vec3(0,earthRadius,0))-earthRadius;
        float relativeHeight=(altitude-ceiling.x)/(ceiling.y-ceiling.x);
        if(relativeHeight<=0. || relativeHeight>=1.)return 0.;
        float clock=(timeOfDay+sceneTime*.025)*cloudSpeed;
        vec3 p=point+vec3(.12,0.,.045)*clock;
        // Thin, wind-stretched filaments gradually become deep rounded billows.
        vec3 stretch=mix(vec3(.14,3.,1.15),vec3(1.),cloudFluffiness);
        p*=stretch;
        float broad=cloudNoiseValue(p*.025,footprint*.025);
        float billows=cloudNoiseValue(p*.075+vec3(.17,.43,.61),footprint*.075);
        float detail=cloudNoiseValue(p*.22,footprint*.22);
        float shape=broad*.58+billows*.29+detail*.13;
        float height=smoothstep(0.,.24,relativeHeight)*(1.-smoothstep(.55,1.,relativeHeight));
        float threshold=mix(.32,.70,cloudSparsity);
        float softness=mix(.26,.16,cloudFluffiness);
        return smoothstep(threshold,threshold+softness,shape)*height*mix(1.5,3.6,cloudFluffiness);
    }
    float cloudShellDistance(float altitude,float up){
        float q=earthRadius*up,term=altitude*(2.*earthRadius+altitude);
        return term/(sqrt(q*q+term)+q);
    }
    vec4 renderCloudLayer(vec3 ray,vec3 background,vec3 sun,float day,float twilight,float maxDistance){
        if(ray.y<0. || cloudSparsity>=.999)return vec4(0,0,0,1);
        vec2 ceiling=cloudCeiling();
        float start=cloudShellDistance(ceiling.x,ray.y),end=min(cloudShellDistance(ceiling.y,ray.y),maxDistance);
        if(start>=end)return vec4(0,0,0,1);
        float stepSize=(end-start)/48.;
        float jitter=hash(gl_FragCoord.xy+vec2(19.7,41.3));
        float transmission=1.;vec3 scattered=vec3(0);
        float forwardScatter=pow(max(dot(ray,sun),0.),24.);
        for(int sampleIndex=0;sampleIndex<48;sampleIndex++){
            float distance=start+(float(sampleIndex)+jitter)*stepSize;
            vec3 p=ray*distance;
            // Filter fine detail in the distance instead of letting it sparkle or alias.
            float footprint=max(stepSize*.15,distance*1.28/(resolution.y*cameraZoom));
            float density=cloudDensity(p,footprint);
            if(density>.002){
                float shade=cloudDensity(p+sun*.18,footprint)*.18+cloudDensity(p+sun*.48,footprint)*.30;
                float sunlightTransmission=exp(-shade*5.);
                float altitude=length(p+vec3(0,earthRadius,0))-earthRadius;
                float heightLight=smoothstep(ceiling.x,ceiling.y,altitude);
                vec3 ambient=mix(vec3(.0025,.004,.009),mix(vec3(.13,.17,.23),vec3(.38,.45,.55),heightLight),day);
                if(landscapeMode==1)ambient*=mix(vec3(1.),vec3(1.22,1.02,.73),skyOchre);
                vec3 rimLight=sunlight()*sunlightTransmission*(.85+forwardScatter*2.4);
                vec3 duskLight=vec3(.18,.045,.025)*twilight*(.35+.65*heightLight);
                vec3 illumination=ambient+rimLight+duskLight;
                // Atmospheric scattering progressively lowers distant contrast and saturation.
                float aerialTransmission=exp(-distance*.018*haze);
                illumination=mix(background,illumination,aerialTransmission);
                float opacity=1.-exp(-density*stepSize*3.);
                scattered+=transmission*opacity*illumination;
                transmission*=1.-opacity;
                if(transmission<.015)break;
            }
        }
        return vec4(scattered,transmission);
    }
    ${alienSkySource}
    vec3 neonSky(vec3 ray);
    vec3 neonCity(vec3 origin,vec3 ray,out float depth);
    vec3 skyAtmosphere(vec3 ray){
        if(landscapeMode==4)return neonSky(ray);
        if(landscapeMode==5)return alienSky(ray);
        vec3 sun=sunDirection();
        float day=daylight();
        float twilight=exp(-pow((sun.y+.025)/.18,2.));
        float horizon=exp(-max(ray.y,0.)*6.);
        float towardSun=pow(max(dot(ray,sun),0.),6.);
        float warmth=1.-smoothstep(.02,.40,sun.y);
        vec3 blueSky=mix(vec3(.12,.32,.64),vec3(.48,.65,.78),horizon);
        if(landscapeMode==1)blueSky=mix(blueSky,mix(vec3(.30,.19,.075),vec3(.66,.49,.28),horizon),skyOchre);
        if(landscapeMode==2)blueSky=mix(vec3(.018,.045,.09),vec3(.18,.28,.35),horizon);
        vec3 daylightSky=blueSky*mix(vec3(1.),vec3(.65,.42,.40),warmth);
        vec3 night=mix(vec3(.0015,.003,.009),vec3(.006,.009,.018),horizon);
        if(landscapeMode==1)night=mix(night,mix(vec3(.004,.003,.002),vec3(.012,.008,.004),horizon),skyOchre);
        if(landscapeMode==2)night=mix(vec3(.0008,.0018,.005),vec3(.004,.009,.015),horizon);
        vec3 result=mix(night,daylightSky,day);
        result+=vec3(.65,.11,.026)*twilight*horizon*(.22+.78*towardSun);
        float alignment=clamp(dot(ray,sun),-1.,1.);
        float angularDistance=acos(alignment);
        float pixelAngle=1.28/(resolution.y*cameraZoom);
        // Eight times the angular diameter; emitted radiance and scene lighting stay unchanged.
        float solarDisc=1.-smoothstep(.04-pixelAngle,.04+pixelAngle,angularDistance);
        // Layered angular bloom: a hot inner corona and a broad, soft atmospheric glow.
        // World-space angles keep the halo attached to the sun through orbit and zoom.
        float beyondDisc=max(0.,angularDistance-.04);
        float innerGlow=2.4*exp(-beyondDisc*beyondDisc/.0009);
        float middleGlow=.9*exp(-beyondDisc*beyondDisc/.008);
        float outerGlow=.24*exp(-beyondDisc*beyondDisc/.05);
        float solarGlow=(innerGlow+middleGlow+outerGlow)*(1.-solarDisc);
        float aboveHorizon=smoothstep(-.008,.008,ray.y);
        result+=sunlight()*(solarDisc*12.+solarGlow)*aboveHorizon;
        return result;
    }
    ${auroraShaderSource}
    float mountainAngularLimit(){return atan(mountainHeight*1.05/max(.001,mountainDistance*.68));}
    vec4 mountainGeometry(vec3 ray){
        if((landscapeMode!=1&&landscapeMode!=2&&landscapeMode!=5)||mountainHeight<=.001||ray.y<0.)return vec4(.5,.5,.5,0.);
        float elevation=asin(clamp(ray.y,0.,1.));
        if(elevation>mountainAngularLimit())return vec4(.5,.5,.5,0.);
        return texture(mountainMap,vec2(atan(ray.x,-ray.z)/6.283185307+.5,elevation/mountainAngularLimit()));
    }
    vec3 mountainColor(vec3 ray,float distance,vec3 normal);
    vec3 alienHorizon(vec3 ray,vec3 background,out float depth);
    vec3 skyColor(vec3 ray){
        if(landscapeMode==6)return vec3(0);
        if(landscapeMode==5){
            vec2 uv=vec2(atan(ray.x,-ray.z)/6.283185307+.5,asin(clamp(ray.y,0.,1.))/1.570796327);
            float depth;return alienHorizon(ray,alienRingSky(ray,texture(cloudMap,uv).rgb),depth);
        }
        if(landscapeMode==4){float depth;return neonCity(vec3(0,1.6,-7.),ray,depth);}
        vec3 atmosphere=skyAtmosphere(ray);
        if(ray.y<0.)return atmosphere;
        vec2 uv=vec2(atan(ray.x,-ray.z)/6.283185307+.5,asin(clamp(ray.y,0.,1.))/1.570796327);
        vec4 skyLayer=texture(cloudMap,uv);
        vec3 sky=atmosphere*skyLayer.a+skyLayer.rgb;
        vec4 terrain=mountainGeometry(ray);
        if(terrain.a<=.00001)return sky;
        float distance=terrain.a*128.;
        float coverage=clamp(distance/(mountainDistance*.68),0.,1.);
        distance=max(distance,mountainDistance*.68);
        vec3 normal=terrain.rgb*2.-1.;
        normal=dot(normal,normal)>1e-8?normalize(normal):vec3(0,1,0);
        vec3 mountain=mountainColor(ray,distance,normal);
        // Cache unobstructed weather, then resolve the silhouette at scene resolution.
        // A low cloud ceiling can still put clouds in front of a mountain: integrate
        // only that nearer segment, and only for pixels where it can actually occur.
        if(landscapeMode==1 && cloudSparsity<.999 && cloudShellDistance(cloudCeiling().x,ray.y)<distance){
            vec3 sun=sunDirection();
            float twilight=exp(-pow((sun.y+.025)/.18,2.));
            vec4 foreground=renderCloudLayer(ray,atmosphere,sun,daylight(),twilight,distance);
            mountain=mountain*foreground.a+foreground.rgb;
        }
        return mix(sky,mountain,coverage);
    }
    // Static annular height field in kilometers: actual terrain relief, not a backdrop.
    float wornTerrainNoise(vec3 coordinate){
        // Smooth interpolation removes the corners in the noise lattice itself.
        vec3 cell=coordinate*64.-.5,f=fract(cell);
        f=f*f*(3.-2.*f);
        return textureLod(cloudNoise,(floor(cell)+f+.5)/64.,0.).r;
    }
    ${alienMountainSource}
    float mountainElevation(vec2 p){
        if(landscapeMode==5)return alienMountainElevation(p);
        float radius=length(p);
        float band=smoothstep(mountainDistance*.68,mountainDistance*1.16,radius)*(1.-smoothstep(mountainDistance*1.8,mountainDistance*2.7,radius));
        if(band<=0.)return 0.;
        // Broad rounded massifs and gentle foothills replace sharp folded ridges.
        float broad=wornTerrainNoise(vec3(p*.014+vec2(.37,.63),.29));
        float rolling=wornTerrainNoise(vec3(p*.030,.71));
        float detail=wornTerrainNoise(vec3(p*.070,.13));
        vec2 direction=p/max(radius,.001);
        float massif=wornTerrainNoise(vec3(direction*.045+vec2(.31,.47),.83));
        massif=smoothstep(.18,.82,massif);
        return mountainHeight*band*(.08+.92*massif)*(.38+.48*broad+.115*rolling+.025*detail);
    }
    float mountainHit(vec3 ray){
        if((landscapeMode!=1&&landscapeMode!=2&&landscapeMode!=5)||mountainHeight<=.001||ray.y<0.)return -1.;
        float horizontal=length(ray.xz);
        if(horizontal<.001)return -1.;
        float start=mountainDistance*.68/horizontal,end=mountainDistance*2.7/horizontal;
        if(ray.y*start>mountainHeight)return -1.;
        float stepSize=(end-start)/96.,previous=start;
        for(int sampleIndex=1;sampleIndex<=96;sampleIndex++){
            float t=start+float(sampleIndex)*stepSize;
            vec3 p=ray*t;
            if(p.y<=mountainElevation(p.xz)){
                float low=previous,high=t;
                for(int refine=0;refine<10;refine++){
                    float middle=(low+high)*.5;vec3 q=ray*middle;
                    if(q.y>mountainElevation(q.xz))low=middle;else high=middle;
                }
                return (low+high)*.5;
            }
            previous=t;
        }
        return -1.;
    }
    vec3 mountainColor(vec3 ray,float distance,vec3 normal){
        if(landscapeMode==5){
            vec3 p=ray*distance,light=normalize(vec3(-.45,.55,.70));
            float mineral=wornTerrainNoise(vec3(p*.075+vec3(.21,.46,.37)));
            float strata=.5+.5*sin(p.y*62.+noise(p.xz*.7)*3.);
            vec3 basalt=mix(vec3(.017,.022,.039),vec3(.080,.051,.065),mineral);
            basalt*=.76+.24*strata;
            float diffuse=max(0.,dot(normal,light));
            vec3 shaded=basalt*(.28+diffuse*1.15);
            float vein=pow(max(0.,1.-abs(mineral-.52)*15.),5.);
            shaded+=vec3(.002,.018,.012)*vein*alienSurfaceGlow*(.35+.65*(1.-abs(normal.y)));
            float rim=pow(1.-abs(dot(normal,-ray)),3.);
            shaded+=vec3(.003,.008,.011)*rim;
            return mix(shaded,vec3(.004,.011,.014),1.-exp(-distance*.027*haze));
        }
        vec3 p=ray*distance,sun=sunDirection();
        float mineral=textureLod(cloudNoise,vec3(p.xz*.16,p.y*.25),0.).r;
        vec3 albedo=mix(vec3(.35,.23,.13),vec3(.53,.39,.24),mineral);
        albedo*=.98+.02*sin(p.y*55.+noise(p.xz*1.2)*3.);
        if(landscapeMode==2){
            float snowCover=smoothstep(.13,.65,normal.y+(mineral-.5)*.15);
            albedo=mix(vec3(.28,.39,.48),vec3(.84,.91,.97),snowCover)*mix(.93,1.02,mineral);
        }
        float shadow=mix(.55,1.,smoothstep(-.12,.45,dot(normal,sun)));
        vec3 ambient=mix(vec3(.003,.002,.0015),vec3(.34,.28,.20),daylight());
        if(landscapeMode==2)ambient=mix(vec3(.008,.015,.022),vec3(.31,.40,.50),daylight())+vec3(.003,.008,.006)*auroraGlow;
        vec3 shaded=albedo*(ambient+sunlight()*max(dot(normal,sun),0.)*shadow);
        return mix(shaded,skyAtmosphere(ray),1.-exp(-distance*.045*haze));
    }
    vec3 groundSample(vec2 uv){return landscapeMode==1?texture(mud,uv).rgb:landscapeMode==2?texture(snow,uv).rgb:texture(concrete,uv).rgb;}
    bool nearObject(vec3 origin,vec3 ray,float radius){
        vec3 delta=origin-objectCenter;float b=dot(delta,ray);
        return dot(delta,delta)<radius*radius || (b<0. && b*b-dot(delta,delta)+radius*radius>0.);
    }
    float triangleHit(vec3 origin,vec3 ray,vec3 a,vec3 b,vec3 c){
        vec3 e1=b-a,e2=c-a,p=cross(ray,e2);
        float determinant=dot(e1,p);
        if(abs(determinant)<.000001)return 10000.;
        float inverse=1./determinant;
        vec3 offset=origin-a;
        float u=dot(offset,p)*inverse;
        vec3 q=cross(offset,e1);
        float v=dot(ray,q)*inverse,t=dot(e2,q)*inverse;
        if(u<0. || v<0. || u+v>1. || t<.0005)return 10000.;
        return t;
    }
    float intersectPanes(vec3 origin,vec3 ray,out vec3 normal){
        float nearest=10000.;normal=vec3(0,1,0);
        vec3 delta=origin-objectCenter;float b=dot(delta,ray);
        if(b*b-dot(delta,delta)+4.7<0.)return nearest;
        for(int i=0;i<24;i++){
            float t=min(triangleHit(origin,ray,faceA[i],faceB[i],faceC[i]),triangleHit(origin,ray,faceA[i],faceC[i],faceD[i]));
            if(t<nearest){nearest=t;normal=normalize(cross(faceB[i]-faceA[i],faceC[i]-faceA[i]));}
        }
        if(dot(normal,ray)>0.)normal=-normal;
        return nearest;
    }
    float laserLevel(int edge,float along){
        float position=mix(edgeRange[edge].x,edgeRange[edge].y,along);
        float phase=fract(.05+sceneTime*laserSpeed*.10);
        float age=fract(phase-position);
        float circularDistance=min(age,1.-age);
        float head=exp(-circularDistance*circularDistance/.000012);
        float trail=exp(-age/max(.001,laserTrail));
        return laserBrightness*(trail+head*3.);
    }
    vec3 laserEdges(vec3 origin,vec3 ray,float ground){
        vec3 radiance=vec3(0);
        if(!nearObject(origin,ray,2.7))return radiance;
        for(int i=0;i<32;i++){
            vec3 a=edgeA[i],ab=edgeB[i]-a,offset=origin-a;
            float rr=dot(ray,ab),ss=dot(ab,ab);
            float along=clamp((dot(ab,offset)-rr*dot(ray,offset))/max(ss-rr*rr,.00001),0.,1.);
            float depth=max(0.,dot(a+ab*along-origin,ray));
            float separation=length(origin+ray*depth-a-ab*along);
            float width=max(.004,depth*.0006)*laserWidth;
            float core=exp(-separation*separation/(width*width));
            float halo=exp(-separation*separation/(width*width*14.))*.65+exp(-separation*separation/.018)*.10;
            float visibility=1.-smoothstep(ground+.01,ground+.05,depth);
            float energy=laserLevel(i,along);
            radiance+=visibility*energy*(vec3(5.,.68,.54)*core+vec3(1.,.008,.012)*halo*laserGlow);
        }
        return radiance;
    }
    ${neonLandscapeSource}
    ${oceanShaderSource}
    ${alienSurfaceSource}
    ${sphereInteriorSource}
    vec3 environment(vec3 origin,vec3 ray,out float surfaceDepth){
        surfaceDepth=ray.y<0.?max(0.,-origin.y/ray.y):10000.;
        if(landscapeMode==6)return renderSphereInterior(origin,ray,surfaceDepth);
        if(landscapeMode==5)return renderAlienLandscape(origin,ray,surfaceDepth);
        if(landscapeMode==4)return renderNeonLandscape(origin,ray,surfaceDepth);
        if(landscapeMode==3 && ray.y<-.00001)return renderOcean(origin,ray,surfaceDepth);
        if(ray.y>=0.)return skyColor(ray)*dayBrightnessScale();
        vec3 radiance=vec3(0);
        if(ray.y<0.){
            float distance=-origin.y/ray.y;
            vec3 point=origin+ray*distance;
            vec2 st=landscapeMode==1?point.xz/(2.*crackScale):point.xz/3.;
            vec3 albedo=pow(groundSample(st),vec3(2.2));
            // Grain-driven normal detail, filtered in the distance by texture mipmaps.
            vec2 texel=1./vec2(landscapeMode==1?textureSize(mud,0):landscapeMode==2?textureSize(snow,0):textureSize(concrete,0));
            float dx=luminance(groundSample(st+vec2(texel.x,0)))-luminance(groundSample(st-vec2(texel.x,0)));
            float dz=luminance(groundSample(st+vec2(0,texel.y)))-luminance(groundSample(st-vec2(0,texel.y)));
            float detail=1.-smoothstep(25.,130.,distance);
            vec3 normal=normalize(vec3(-dx*1.5*detail,1.,-dz*1.5*detail));
            // One solar direction drives the visible sun, illumination, and shadows.
            vec3 sun=sunDirection();
            float diffuse=max(dot(normal,sun),0.);
            float mottle=mix(.93,1.06,noise(point.xz*.28));
            float day=daylight();
            float twilight=exp(-pow((sun.y+.025)/.18,2.));
            vec3 ambient=mix(vec3(.002,.003,.006),vec3(.32,.38,.47),day);
            if(landscapeMode==1)ambient*=mix(vec3(1.),vec3(1.25,1.02,.68),skyOchre);
            if(landscapeMode==2)ambient=mix(vec3(.008,.014,.023),vec3(.31,.40,.50),day)+vec3(.003,.008,.006)*auroraGlow;
            ambient+=vec3(.065,.018,.015)*twilight;
            vec3 direct=sunlight()*diffuse;
            float visibility=1.;
            float redSpill=0.;
            if(objectMode==2 && sun.y>0. && length(point.xz-objectCenter.xz)<50.){
                // Low sunlight casts long shadows across the plane.
                float shadow=0.;
                for(int sampleIndex=0;sampleIndex<3;sampleIndex++){
                    float angle=float(sampleIndex)*2.0944;
                    vec3 lightRay=normalize(sun+vec3(cos(angle),0.,sin(angle))*.025);
                    vec3 unusedNormal;
                    float hit=intersectPanes(point+vec3(0,.003,0),lightRay,unusedNormal);
                    shadow+=hit<20. ? glassOpacity/3. : 0.;
                }
                visibility=1.-.6*shadow;
            }
            if(objectMode==1 && length(point.xz-objectCenter.xz)<6.){
                for(int i=0;i<32;i++){
                    vec3 ab=edgeB[i]-edgeA[i];
                    vec3 nearestLight=edgeA[i]+ab*clamp(dot(point-edgeA[i],ab)/dot(ab,ab),0.,1.);
                    vec3 offset=nearestLight-point;
                    // Approximate ground illumination from the moving laser trace.
                    float along=clamp(dot(point-edgeA[i],ab)/dot(ab,ab),0.,1.);
                    float power=laserLevel(i,along)*.35;
                    redSpill+=power*.045*length(ab)*(nearestLight.y+.10)/pow(dot(offset,offset)+.16,1.5);
                }
            }
            radiance=albedo*mottle*(ambient+direct*visibility);
            vec3 laserSpill=albedo*vec3(1.,.006,.002)*redSpill*(1.-smoothstep(4.,6.,length(point.xz-objectCenter.xz)));
            // Broad, subdued mineral sheen; this remains dry matte concrete.
            vec3 halfVector=normalize(sun-ray);
            float roughnessPower=landscapeMode==2?mix(28.,110.,iceSheen):28.;
            float spec=pow(max(dot(normal,halfVector),0.),roughnessPower)*(landscapeMode==2?mix(.025,.20,iceSheen):.025);
            radiance+=sunlight()*spec;
            if(landscapeMode==2){
                float fresnel=.03+.30*pow(1.-max(dot(normal,-ray),0.),5.);
                radiance=mix(radiance,skyColor(reflect(ray,normal)),iceSheen*fresnel);
            }
            vec3 horizon=skyColor(normalize(vec3(ray.x,.002,ray.z)));
            float fog=1.-exp(-distance*.0016*haze);
            radiance=mix(radiance,horizon,fog)*dayBrightnessScale()+laserSpill*(1.-fog);
        }
        return radiance;
    }
    vec3 environment(vec3 origin,vec3 ray){
        float surfaceDepth;
        return environment(origin,ray,surfaceDepth);
    }
    vec3 laserScene(vec3 origin,vec3 ray){
        float ground;
        vec3 radiance=environment(origin,ray,ground);
        return landscapeMode==6?radiance:radiance+laserEdges(origin,ray,ground);
    }
    vec3 glassScene(vec3 origin,vec3 ray){
        vec3 normal;
        float nearest=intersectPanes(origin,ray,normal);
        float ground;
        vec3 background=environment(origin,ray,ground);
        if(nearest>=min(ground,9999.))return background;
        // Infinitesimally thin optical panes: there are no edge cylinders in this mode.
        vec3 reflection=environment(origin+ray*nearest+normal*.002,reflect(ray,normal));
        vec3 result=vec3(0);float transmission=1.;
        float floorDistance=ground;
        for(int crossing=0;crossing<12;crossing++){
            float hit=intersectPanes(origin,ray,normal);
            if(hit>=min(floorDistance,9999.))break;
            float facing=max(0.,-dot(ray,normal));
            float fresnel=(.04+.96*pow(1.-facing,5.))*glassReflection;
            result+=transmission*reflection*fresnel;
            // Neutral absorption reaches solid black glass at opacity 100%.
            transmission*=(1.-glassOpacity)*(1.-fresnel);
            if(transmission<.001)break;
            origin+=ray*(hit+.002);
            floorDistance-=hit+.002;
        }
        return result+background*transmission;
    }
    void main(){
        vec2 uv=gl_FragCoord.xy/resolution;
        vec2 screen=(2.*gl_FragCoord.xy-resolution)/resolution.y;
        // Spherical orbit around the tesseract; the optical axis always hits its center.
        float azimuth=radians(cameraOrbit),elevation=radians(cameraElevation);
        vec3 offset=vec3(sin(azimuth)*cos(elevation),sin(elevation),cos(azimuth)*cos(elevation));
        vec3 origin=objectCenter+offset*cameraDistance;
        vec3 forward=normalize(objectCenter-origin);
        vec3 right=normalize(cross(forward,vec3(0,1,0)));
        vec3 up=cross(right,forward);
        vec3 ray=normalize(forward+(right*screen.x+up*screen.y)*(.64/cameraZoom));
        vec3 radiance=objectMode==1?laserScene(origin,ray):glassScene(origin,ray);
        radiance*=exposure;
        vec3 display=pow(max(radiance,vec3(0)),vec3(1./2.2));
        // Subtle lens shading and sub-byte dither avoid a synthetic gradient.
        display*=1.-.055*dot(uv-.5,uv-.5);
        display+=(hash(gl_FragCoord.xy)-.5)/255.;
        color=vec4(display,1.);
    }`;
    function compile(type:number,source:string){
        const shader=gl.createShader(type)!;gl.shaderSource(shader,source);gl.compileShader(shader);
        if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(shader)??'Shader compilation failed');
        return shader;
    }
    function linkProgram(source:string){
        const p=gl.createProgram()!;
        const vs=compile(gl.VERTEX_SHADER,vertex),fs=compile(gl.FRAGMENT_SHADER,source);
        gl.attachShader(p,vs);gl.attachShader(p,fs);gl.linkProgram(p);
        gl.deleteShader(vs);gl.deleteShader(fs);
        if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(p)??'Program linking failed');
        return p;
    }
    const uniformNames=['resolution','concrete','mud','snow','cloudNoise','cloudMap','mountainMap','exposure','dayBrightness','haze','timeOfDay','cameraOrbit','cameraElevation','cameraZoom','cameraDistance','cloudSparsity','cloudSpeed','sceneTime','cloudHeight','cloudFluffiness','laserSpeed','laserBrightness','laserGlow','laserWidth','laserTrail','glassOpacity','glassReflection','landscapeMode','mountainHeight','mountainDistance','crackScale','skyOchre','auroraGlow','auroraSpeed','iceSheen','waveSpeed','neonGlow','gridSpacing','skylineHeight','skylineDistance','alienMotion','alienSurfaceGlow','gasDensity','starBrightness','starGlow','ringBrightness','ringDensity','ringColoration','ringOpacityVariation','ringTilt','ringInnerAltitude','alienReflectance','observerLatitude','ringOuterAltitude','sphereRadius','sphereOffset','sphereReflectance','sphereTransparency','sphereLights[0]','sphereGridGlow','sphereGridSpacing','sphereGridEnabled'];
    function pass(source:string):Pass{
        const program=linkProgram(source);
        return {program,uniforms:Object.fromEntries(uniformNames.map(name=>[name,gl.getUniformLocation(program,name)]))};
    }
    const modePrograms=['laserScene','glassScene'].map((scene,index)=>pass(
        fragment.replace('uniform int objectMode;',`const int objectMode=${index+1};`)
            .replace('objectMode==1?laserScene(origin,ray):glassScene(origin,ray)',`${scene}(origin,ray)`)
    ));
    // Ray-march the world-space sky once, then reuse it for the background, haze,
    // and glass reflections. It is independent of camera orbit and object material.
    const cloudMain=`
    void main(){
        vec2 uv=gl_FragCoord.xy/resolution;
        float azimuth=(uv.x-.5)*6.283185307,elevation=uv.y*1.570796327;
        vec3 ray=vec3(sin(azimuth)*cos(elevation),sin(elevation),-cos(azimuth)*cos(elevation));
        vec3 sun=sunDirection();float twilight=exp(-pow((sun.y+.025)/.18,2.));
        if(landscapeMode==5){color=vec4(alienSky(ray),1.);return;}
        color=landscapeMode==2?renderAurora(ray,100000.):renderCloudLayer(ray,skyAtmosphere(ray),sun,daylight(),twilight,100000.);
    }`;
    const shaderFunctions=fragment.slice(0,fragment.lastIndexOf('    void main(){'));
    const cloudProgram=pass(shaderFunctions+cloudMain);
    // A narrow, high-resolution horizon map stores normals and depth, not lighting.
    // Geometry only changes when terrain controls change; the sun can shade it every frame.
    const mountainMain=`
    void main(){
        vec2 uv=gl_FragCoord.xy/resolution;
        float azimuth=(uv.x-.5)*6.283185307,elevation=uv.y*mountainAngularLimit();
        vec3 ray=vec3(sin(azimuth)*cos(elevation),sin(elevation),-cos(azimuth)*cos(elevation));
        float distance=mountainHit(ray);
        if(distance<0.){color=vec4(.5,.5,.5,0.);return;}
        vec3 p=ray*distance;float epsilon=.01;
        vec3 normal=normalize(vec3(mountainElevation(p.xz-vec2(epsilon,0))-mountainElevation(p.xz+vec2(epsilon,0)),2.*epsilon,mountainElevation(p.xz-vec2(0,epsilon))-mountainElevation(p.xz+vec2(0,epsilon))));
        color=vec4(normal*.5+.5,distance/128.);
    }`;
    const mountainProgram=pass(shaderFunctions+mountainMain);
    const vao=gl.createVertexArray();gl.bindVertexArray(vao);
    let program=modePrograms[0].program,uniforms=modePrograms[0].uniforms;
    gl.useProgram(program);
    function texture(image: HTMLImageElement,unit: number,repeat: boolean){
        const tex=gl.createTexture()!;textures.set(unit,tex);gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,tex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,repeat?gl.REPEAT:gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,repeat?gl.REPEAT:gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.generateMipmap(gl.TEXTURE_2D);
        const anisotropy=gl.getExtension('EXT_texture_filter_anisotropic');
        if(anisotropy)gl.texParameterf(gl.TEXTURE_2D,anisotropy.TEXTURE_MAX_ANISOTROPY_EXT,Math.min(8,gl.getParameter(anisotropy.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    }
    for(const [source,unit] of [[images.concrete,0],[images.mud,3],[images.snow,5]] as const)texture(source,unit,true);
    gl.uniform1i(uniforms.concrete,0);
    // Seeded 3D noise is generated locally; no photograph or network asset is used for clouds.
    const noiseSize=64,noiseData=new Uint8Array(noiseSize**3);
    let seed=0x4e454f4e;
    for(let i=0;i<noiseData.length;i++){
        seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;
        noiseData[i]=seed>>>24;
    }
    const volume=gl.createTexture()!;textures.set(1,volume);gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_3D,volume);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
    gl.texImage3D(gl.TEXTURE_3D,0,gl.R8,noiseSize,noiseSize,noiseSize,0,gl.RED,gl.UNSIGNED_BYTE,noiseData);
    for(const axis of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T,gl.TEXTURE_WRAP_R])gl.texParameteri(gl.TEXTURE_3D,axis,gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);gl.generateMipmap(gl.TEXTURE_3D);gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.uniform1i(uniforms.cloudNoise,1);
    // Perspective projection of the sixteen 4D vertices: two cubes and eight links.
    // Rotation about the vertical axis exposes three faces while keeping the base flat.
    const points=Array.from({length:16},(_,index)=>{
        const w=(index&8)?1:-1,half=2.3/(3.-w);
        const x=(index&1)?half:-half,y=(index&2)?half:-half,z=(index&4)?half:-half;
        const angle=.48,c=Math.cos(angle),s=Math.sin(angle);
        return [c*x+s*z,y+1.15,-s*x+c*z-7];
    });
    // An Euler circuit traces every edge once, with no jumps between laser segments.
    const adjacency=Array.from({length:16},():number[][]=>[]),edges=[];
    for(let i=0;i<16;i++)for(let dimension=0;dimension<4;dimension++){
        const j=i^(1<<dimension);
        if(i<j){const id=edges.length;edges.push([i,j]);adjacency[i].push([j,id]);adjacency[j].push([i,id]);}
    }
    const used=new Set(),stack=[0],circuit:number[]=[];
    while(stack.length){
        const vertex=stack[stack.length-1];
        const next=adjacency[vertex].find(([,id])=>!used.has(id));
        if(next){used.add(next[1]);stack.push(next[0]);}else circuit.push(stack.pop()!);
    }
    circuit.reverse();
    const starts:number[]=[],ends:number[]=[],ranges:number[]=[];
    const lengths=circuit.slice(1).map((vertex,i)=>Math.hypot(...points[vertex].map((n,d)=>n-points[circuit[i]][d])));
    const totalLength=lengths.reduce((sum,n)=>sum+n,0);let distance=0;
    for(let i=0;i<32;i++){
        starts.push(...points[circuit[i]]);ends.push(...points[circuit[i+1]]);
        ranges.push(distance/totalLength,(distance+lengths[i])/totalLength);distance+=lengths[i];
    }
    // All 24 square faces of a tesseract, projected into planar quadrilateral panes.
    const faces:number[][]=[[],[],[],[]];
    for(let d1=0;d1<4;d1++)for(let d2=d1+1;d2<4;d2++)for(let base=0;base<16;base++){
        if((base&(1<<d1))||(base&(1<<d2)))continue;
        const corners=[base,base^(1<<d1),base^(1<<d1)^(1<<d2),base^(1<<d2)];
        // The outer panes meet the ground.
        corners.forEach((vertex,i)=>faces[i].push(...points[vertex]));
    }
    for(const target of [...modePrograms,cloudProgram,mountainProgram]){
        program=target.program;uniforms=target.uniforms;gl.useProgram(program);
        gl.uniform1i(uniforms.concrete,0);gl.uniform1i(uniforms.mud,3);gl.uniform1i(uniforms.snow,5);gl.uniform1i(uniforms.cloudNoise,1);gl.uniform1i(uniforms.cloudMap,2);gl.uniform1i(uniforms.mountainMap,4);
        gl.uniform3fv(gl.getUniformLocation(program,'edgeA[0]'),new Float32Array(starts));
        gl.uniform3fv(gl.getUniformLocation(program,'edgeB[0]'),new Float32Array(ends));
        gl.uniform2fv(gl.getUniformLocation(program,'edgeRange[0]'),new Float32Array(ranges));
        for(let i=0;i<4;i++)gl.uniform3fv(gl.getUniformLocation(program,'face'+String.fromCharCode(65+i)+'[0]'),new Float32Array(faces[i]));
    }
    const baseGeometry=[new Float32Array(starts),new Float32Array(ends),...faces.map(face=>new Float32Array(face))];
    const turnedGeometry=baseGeometry.map(base=>new Float32Array(base.length));
    let lastGeometryAngle:number|null=null;
    function updateGeometry(target:Pass,angle:number){
        angle=wrap(angle,360);
        if(target.geometryAngle===angle)return;
        if(lastGeometryAngle!==angle){
            const radians=angle*Math.PI/180,c=Math.cos(radians),sn=Math.sin(radians);
            for(let array=0;array<baseGeometry.length;array++){
                const base=baseGeometry[array],turned=turnedGeometry[array];
                for(let i=0;i<base.length;i+=3){
                    const x=base[i],z=base[i+2]+7;
                    // Rotate around the fixed ground anchor (0, 0, -7), never the camera.
                    // Render coordinates use Y-up, corresponding to the user’s vertical Z axis.
                    turned[i]=c*x+sn*z;turned[i+1]=base[i+1];turned[i+2]=-sn*x+c*z-7;
                }
            }
            lastGeometryAngle=angle;
        }
        gl.useProgram(target.program);
        for(const [i,name] of ['edgeA','edgeB','faceA','faceB','faceC','faceD'].entries())
            gl.uniform3fv(gl.getUniformLocation(target.program,name+'[0]'),turnedGeometry[i]);
        target.geometryAngle=angle;
    }
    const sphereLightData=new Float32Array(8*4);
    function updateSphereLights(seconds:number){
        const phase=wrap(.05+seconds*settings['sl-laser-speed']*.10,1);
        const trail=settings['sl-laser-trail'];
        for(let i=0;i<8;i++){
            const age=i===0?0:trail*3*(i-.5)/7;
            const position=wrap(phase-age,1);
            let edge=31;
            for(let j=0;j<32;j++)if(position>=ranges[j*2]&&position<ranges[j*2+1]){edge=j;break;}
            const along=(position-ranges[edge*2])/(ranges[edge*2+1]-ranges[edge*2]);
            for(let axis=0;axis<3;axis++)sphereLightData[i*4+axis]=turnedGeometry[0][edge*3+axis]*(1-along)+turnedGeometry[1][edge*3+axis]*along;
            const weight=i===0?.12:trail*1.6*Math.exp(-age/trail);
            sphereLightData[i*4+3]=settings['sl-laser-brightness']*(.15+.85*settings['sl-laser-glow'])*weight;
        }
    }
    const cloudTexture=gl.createTexture()!,cloudFramebuffer=gl.createFramebuffer();textures.set(2,cloudTexture);
    gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,cloudTexture);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    const hdrClouds=Boolean(gl.getExtension('EXT_color_buffer_float'));
    const mountainTexture=gl.createTexture()!,mountainFramebuffer=gl.createFramebuffer();textures.set(4,mountainTexture);
    gl.activeTexture(gl.TEXTURE4);gl.bindTexture(gl.TEXTURE_2D,mountainTexture);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    // Valid empty terrain texture for Concrete mode, which never renders mountains.
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([128,128,128,0]));
    let mountainWidth=0,mountainMapHeight=0,mountainKey='';
    let cloudWidth=0,cloudHeight=0,cloudKey='';
    const maxDimension=Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE),gl.getParameter(gl.MAX_RENDERBUFFER_SIZE),...gl.getParameter(gl.MAX_VIEWPORT_DIMS));
    function setUniforms(target:Pass,seconds:number,width:number,height:number){
        uniforms=target.uniforms;gl.useProgram(target.program);
        const motion=playbackMotionAt(seconds);
        gl.uniform2f(uniforms.resolution,width,height);gl.uniform1f(uniforms.exposure,settings['sl-exposure']);gl.uniform1f(uniforms.dayBrightness,settings['sl-day-brightness']);
        gl.uniform1i(uniforms.landscapeMode,['concrete','barren','snowscape','oceanic','synthwave','alien','sphere'].indexOf(landscape));
        for(const [name,key] of [['mountainHeight','mountain-height'],['mountainDistance','mountain-distance'],['crackScale','crack-scale'],['skyOchre','sky-ochre'],['auroraGlow','aurora-glow'],['auroraSpeed','aurora-speed'],['iceSheen','ice-sheen'],['waveSpeed','wave-speed'],['neonGlow','neon-glow'],['gridSpacing','grid-spacing'],['skylineHeight','skyline-height'],['skylineDistance','skyline-distance'],['alienMotion','alien-motion'],['alienSurfaceGlow','alien-surface-glow'],['gasDensity','gas-density'],['starBrightness','star-brightness'],['starGlow','star-glow'],['ringBrightness','ring-brightness'],['ringDensity','ring-density'],['ringColoration','ring-coloration'],['ringOpacityVariation','ring-opacity-variation'],['ringTilt','ring-tilt'],['ringInnerAltitude','ring-inner-altitude'],['alienReflectance','alien-reflectance'],['observerLatitude','observer-latitude'],['ringOuterAltitude','ring-outer-altitude'],['sphereRadius','sphere-radius'],['sphereOffset','sphere-offset'],['sphereReflectance','sphere-reflectance'],['sphereTransparency','sphere-transparency'],['sphereGridGlow','sphere-grid-glow'],['sphereGridSpacing','sphere-grid-angle']])gl.uniform1f(uniforms[name],settings['sl-'+key]);
        for(const [name,key] of [['cameraOrbit','camera-orbit'],['cameraElevation','camera-elevation'],['cameraZoom','camera-zoom'],['cameraDistance','camera-distance']])gl.uniform1f(uniforms[name],name==='cameraOrbit'?wrap(motion.orbit+180,360)-180:settings['sl-'+key]);
        gl.uniform1i(uniforms.sphereGridEnabled,$('sl-sphere-grid').checked?1:0);
        if(landscape==='sphere'){updateSphereLights(seconds);gl.uniform4fv(uniforms['sphereLights[0]'],sphereLightData);}
        gl.uniform1f(uniforms.haze,settings['sl-haze']);gl.uniform1f(uniforms.timeOfDay,motion.day);
        gl.uniform1f(uniforms.cloudSparsity,settings['sl-cloud-sparsity']);gl.uniform1f(uniforms.cloudSpeed,settings['sl-cloud-speed']);gl.uniform1f(uniforms.sceneTime,seconds);
        gl.uniform1f(uniforms.cloudHeight,settings['sl-cloud-height']);gl.uniform1f(uniforms.cloudFluffiness,settings['sl-cloud-fluffiness']);
        for(const [name,key] of [['laserSpeed','laser-speed'],['laserBrightness','laser-brightness'],['laserGlow','laser-glow'],['laserWidth','laser-width'],['laserTrail','laser-trail'],['glassOpacity','glass-opacity'],['glassReflection','glass-reflection']])gl.uniform1f(uniforms[name],settings['sl-'+key]);
    }
    function render(seconds:number,width:number,height:number){
        if(width>maxDimension||height>maxDimension)throw new Error('Requested image exceeds this GPU’s size limit.');
        const output=gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
        gl.bindVertexArray(vao);gl.disable(gl.BLEND);gl.disable(gl.DEPTH_TEST);
        bindTextures();
        if(['barren','snowscape','alien'].includes(landscape)){
            const terrainWidth=Math.min(8192,maxDimension),terrainHeight=Math.min(exportState.active?1024:512,maxDimension);
            const terrainKey=[landscape==='alien'?'alien':'terrestrial',terrainWidth,terrainHeight,settings['sl-mountain-height'],settings['sl-mountain-distance']].join('|');
            if(terrainKey!==mountainKey){
                gl.bindFramebuffer(gl.FRAMEBUFFER,mountainFramebuffer);
                if(mountainWidth!==terrainWidth||mountainMapHeight!==terrainHeight){
                    mountainWidth=terrainWidth;mountainMapHeight=terrainHeight;
                    gl.activeTexture(gl.TEXTURE4);gl.bindTexture(gl.TEXTURE_2D,mountainTexture);
                    gl.texImage2D(gl.TEXTURE_2D,0,hdrClouds?gl.RGBA16F:gl.RGBA8,mountainWidth,mountainMapHeight,0,gl.RGBA,hdrClouds?gl.HALF_FLOAT:gl.UNSIGNED_BYTE,null);
                    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,mountainTexture,0);
                    if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw new Error('Unable to create the mountain rendering target.');
                }
                gl.viewport(0,0,mountainWidth,mountainMapHeight);
                setUniforms(mountainProgram,seconds,mountainWidth,mountainMapHeight);
                gl.drawArrays(gl.TRIANGLES,0,3);mountainKey=terrainKey;cloudKey='';
            }
        }
        const snowMode=landscape==='snowscape',alienMode=landscape==='alien';
        const atlasWidth=exportState.active?Math.min(4096,maxDimension,Math.max(2048,width*2)):alienMode?2048:snowMode?1536:1024;
        const atlasHeight=Math.floor(atlasWidth/4);
        // Slow cloud drift needs only 12 sky updates/sec; geometry remains independently animated.
        const skyMoves=!alienMode&&((snowMode?settings['sl-aurora-speed']:settings['sl-cloud-speed'])!==0||settings['sl-day-speed']!==0);
        const skyFPS=snowMode?24:12;
        const cloudSeconds=!skyMoves?0:exportState.active?seconds:Math.floor(seconds*skyFPS)/skyFPS;
        const key=[landscape,...['star-brightness','star-glow','ring-brightness','ring-density','ring-coloration','ring-opacity-variation','ring-tilt','ring-inner-altitude','observer-latitude','ring-outer-altitude'].map(k=>settings['sl-'+k]),settings['sl-aurora-glow'],settings['sl-aurora-speed'],settings['sl-mountain-height'],settings['sl-mountain-distance'],settings['sl-sky-ochre'],atlasWidth,cloudSeconds,playbackMotionAt(cloudSeconds).day,...['time-of-day','haze','cloud-sparsity','cloud-speed','cloud-height','cloud-fluffiness','camera-zoom'].map(k=>settings['sl-'+k])].join('|');
        if(key!==cloudKey && !['synthwave','sphere'].includes(landscape)){
            gl.bindFramebuffer(gl.FRAMEBUFFER,cloudFramebuffer);
            if(cloudWidth!==atlasWidth||cloudHeight!==atlasHeight){
                cloudWidth=atlasWidth;cloudHeight=atlasHeight;
                gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,cloudTexture);
                gl.texImage2D(gl.TEXTURE_2D,0,hdrClouds?gl.RGBA16F:gl.RGBA8,cloudWidth,cloudHeight,0,gl.RGBA,hdrClouds?gl.HALF_FLOAT:gl.UNSIGNED_BYTE,null);
                gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,cloudTexture,0);
                if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw new Error('Unable to create the cloud rendering target.');
            }
            gl.viewport(0,0,cloudWidth,cloudHeight);
            setUniforms(cloudProgram,cloudSeconds,cloudWidth,cloudHeight);
            gl.drawArrays(gl.TRIANGLES,0,3);cloudKey=key;
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER,output);gl.viewport(0,0,width,height);
        const selected=modePrograms[['laser','glass'].indexOf(landscape==='sphere'?'laser':String($('sl-render-mode').value))];
        updateGeometry(selected,playbackMotionAt(seconds).rotation);
        setUniforms(selected,seconds,width,height);
        gl.drawArrays(gl.TRIANGLES,0,3);
    }

return {draw(time:number,width:number,height:number,mode:string){landscape=mode;render(time,width,height);},dispose(){for(const texture of textures.values())gl.deleteTexture(texture);for(const pass of [...modePrograms,cloudProgram,mountainProgram])gl.deleteProgram(pass.program);gl.deleteFramebuffer(cloudFramebuffer);gl.deleteFramebuffer(mountainFramebuffer);gl.deleteVertexArray(vao);}};
}
