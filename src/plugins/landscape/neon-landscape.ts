// Original procedural neon city: world-space boxes, emissive facades and a
// perspective grid. Animation uses the same deterministic clock as video export.
export const neonLandscapeSource = `
    vec3 laserEdges(vec3 origin,vec3 ray,float ground);
    vec3 neonSky(vec3 ray){
        float horizon=exp(-max(ray.y,0.)*9.);
        vec3 sky=mix(vec3(.0003,.0005,.0018),vec3(.018,.0018,.027),horizon);
        sky+=vec3(.003,.007,.019)*exp(-max(ray.y,0.)*28.);
        // Sparse, fixed stars stay in world space as the camera orbits.
        vec3 cell=floor(ray*1100.);
        float star=step(.9989,hash(cell.xy+cell.z*7.31));
        vec3 local=fract(ray*1100.)-.5;
        star*=exp(-dot(local,local)*32.)*smoothstep(.03,.25,ray.y);
        return sky+vec3(.16,.24,.35)*star;
    }
    float neonBox(vec3 origin,vec3 ray,vec3 low,vec3 high){
        vec3 direction=mix(vec3(-1),vec3(1),step(vec3(0),ray))*max(abs(ray),vec3(.000001));
        vec3 a=(low-origin)/direction,b=(high-origin)/direction;
        vec3 near=min(a,b),far=max(a,b);
        float entry=max(near.x,max(near.y,near.z));
        float exit=min(far.x,min(far.y,far.z));
        return exit>=max(entry,.001)?max(entry,.001):10000.;
    }
    vec3 neonCity(vec3 origin,vec3 ray,out float depth){
        depth=10000.;
        vec3 result=neonSky(ray);
        vec3 localOrigin=origin-vec3(0,0,-7.);
        float horizontal=length(ray.xz);
        if(horizontal<.001 || skylineHeight<=.001)return result;
        vec2 heading=ray.xz/horizontal;
        vec3 bestLow=vec3(0),bestHigh=vec3(0),tint=vec3(0);
        vec3 halo=vec3(0);
        float buildingSeed=0.;
        // Intersect only the three nearby blocks in each concentric district.
        // This provides a complete 3D skyline without tracing hundreds of boxes.
        for(int district=0;district<3;district++){
            float layer=float(district),radius=skylineDistance*(1.+layer*.60);
            float b=dot(localOrigin.xz,heading);
            float discriminant=b*b-dot(localOrigin.xz,localOrigin.xz)+radius*radius;
            if(discriminant<=0.)continue;
            float travel=-b+sqrt(discriminant);
            if(travel<=0.)continue;
            vec2 crossing=localOrigin.xz+heading*travel;
            float angle=atan(crossing.x,-crossing.y);
            float sectors=64.+layer*16.,sector=floor((angle/6.283185307+.5)*sectors);
            for(int neighbor=-1;neighbor<=1;neighbor++){
                float id=mod(sector+float(neighbor)+sectors,sectors);
                vec2 seed=vec2(id,layer+13.);
                float random=hash(seed),extra=hash(seed+vec2(7.3,2.1));
                if(random<.16)continue;
                float azimuth=((id+.5)/sectors-.5)*6.283185307;
                vec2 center=vec2(sin(azimuth),-cos(azimuth))*radius;
                float halfWidth=radius/sectors*mix(1.1,2.1,extra);
                float height=(9.+pow(random,2.)*55.+layer*8.)*skylineHeight;
                vec3 low=vec3(center.x-halfWidth,0,center.y-halfWidth);
                vec3 high=vec3(center.x+halfWidth,height,center.y+halfWidth);
                vec3 candidateTint=mix(vec3(.008,.42,.85),vec3(.65,.008,.32),step(.58,extra));
                float hit=neonBox(localOrigin,ray,low,high);
                if(hit>=9999. && neonBox(localOrigin,ray,low-vec3(1.5),high+vec3(1.5))<9999.){
                    vec3 middle=(low+high)*.5;
                    vec3 nearest=localOrigin+ray*max(0.,dot(middle-localOrigin,ray));
                    float outside=length(max(abs(nearest-middle)-(high-low)*.5,vec3(0)));
                    halo+=candidateTint*exp(-outside*outside/1.4)*neonGlow*.16;
                }
                if(hit<depth){
                    depth=hit;bestLow=low;bestHigh=high;buildingSeed=random;
                    tint=candidateTint;
                }
            }
        }
        if(depth>=9999.)return result+halo;
        vec3 point=localOrigin+ray*depth;
        vec3 faceDistance=min(abs(point-bestLow),abs(point-bestHigh));
        float edge=min(max(faceDistance.x,faceDistance.y),min(max(faceDistance.x,faceDistance.z),max(faceDistance.y,faceDistance.z)));
        float pixel=max(.025,depth*1.28/(resolution.y*cameraZoom));
        float core=1.-smoothstep(.055,.055+pixel,edge);
        float bloom=exp(-edge*edge/.16)*.50+exp(-edge*edge/2.8)*.10;
        bool side=faceDistance.x<faceDistance.z;
        vec2 facade=vec2(side?point.z:point.x,point.y);
        float floors=abs(fract(point.y/3.2)-.5)*3.2;
        float mullion=abs(fract(facade.x/2.4)-.5)*2.4;
        float horizontalLine=1.-smoothstep(.035,.035+pixel,floors);
        float verticalLine=1.-smoothstep(.018,.018+pixel,mullion);
        float windows=step(.60,hash(floor(facade/vec2(2.4,3.2))+buildingSeed*70.));
        float scan=.85+.15*sin(point.y*.12-sceneTime*.35+buildingSeed*18.);
        vec3 darkFace=vec3(.001,.0018,.004);
        result=darkFace+tint*neonGlow*(core*2.4+bloom+horizontalLine*.16+verticalLine*.055+windows*.028)*scan;
        float hazeAmount=1.-exp(-depth*.0018*haze);
        return mix(result,neonSky(ray),hazeAmount)+halo;
    }
    vec3 renderNeonLandscape(vec3 origin,vec3 ray,out float surfaceDepth){
        vec3 skyline=neonCity(origin,ray,surfaceDepth);
        if(ray.y>=0.)return skyline;
        float ground=max(0.,-origin.y/ray.y);
        if(ground>=surfaceDepth)return skyline;
        surfaceDepth=ground;
        vec3 point=origin+ray*ground;
        vec2 cell=point.xz/gridSpacing;
        vec2 distanceToLine=abs(fract(cell-.5)-.5)*gridSpacing;
        vec2 derivative=max(fwidth(cell)*gridSpacing,vec2(.0005));
        vec2 line=vec2(1)-smoothstep(vec2(.012),vec2(.012)+derivative,distanceToLine);
        float core=max(line.x,line.y);
        float edge=min(distanceToLine.x,distanceToLine.y);
        float glow=exp(-edge*edge/.012)*.30+exp(-edge*edge/.12)*.055;
        // Fade dense subpixel cells before they merge into a bright horizon strip.
        float resolved=1.-smoothstep(.16,.85,max(derivative.x,derivative.y)/gridSpacing);
        float fade=exp(-ground*.007*haze)*resolved;
        vec3 gridTint=mix(vec3(.006,.15,.65),vec3(.42,.003,.22),.5+.5*sin(point.z*.012));
        vec3 radiance=vec3(.0005,.0008,.002)+gridTint*(core*1.8+glow)*neonGlow*fade;
        vec3 reflectedRay=reflect(ray,vec3(0,1,0));
        float reflectedDepth;
        vec3 reflection=neonCity(point+vec3(0,.005,0),reflectedRay,reflectedDepth);
        float fresnel=.045+.36*pow(1.-clamp(-ray.y,0.,1.),5.);
        radiance+=reflection*fresnel*exp(-ground*.002);
        if(objectMode==1 && nearObject(point,reflectedRay,2.7))
            radiance+=laserEdges(point+vec3(0,.006,0),reflectedRay,10000.)*.22;
        return mix(radiance,neonSky(normalize(vec3(ray.x,.001,ray.z))),1.-exp(-ground*.002*haze));
    }
`;
