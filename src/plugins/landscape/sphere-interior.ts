// Partially silvered spherical shell with a mirrored interior and optional blue grid.
export const sphereInteriorSource = `
    vec3 sphereCenter(){
        // The camera and hypercube retain their original world-space target.
        return objectCenter+normalize(vec3(1.,.28,-.12))*sphereRadius*sphereOffset;
    }
    bool sphereContentPath(vec3 origin,vec3 ray){
        // Impact parameter is conserved about the sphere center, not the cube.
        // Enclose the off-center cube so paths can safely skip later bounces.
        vec3 local=origin-sphereCenter();
        float impactSquared=max(0.,dot(local,local)-pow(dot(local,ray),2.));
        float bound=2.7+abs(sphereOffset)*sphereRadius;
        return impactSquared<bound*bound;
    }
    vec2 sphereRoots(vec3 origin,vec3 ray){
        vec3 local=origin-sphereCenter();
        float b=dot(local,ray);
        float discriminant=b*b-dot(local,local)+sphereRadius*sphereRadius;
        if(discriminant<0.)return vec2(-1);
        float root=sqrt(discriminant);
        return vec2(-b-root,-b+root);
    }
    float sphereWallHit(vec3 origin,vec3 ray){
        vec2 roots=sphereRoots(origin,ray);
        return roots.x>.0001?roots.x:roots.y;
    }
    float sphereMirrorWeight(float incidence){
        // Thin, partially silvered sheet: energy not reflected can pass through.
        float coating=sphereReflectance*(1.-sphereTransparency);
        return coating+(1.-coating)*(1.-sphereTransparency)*pow(1.-incidence,5.);
    }
    vec3 sphereGlobeGrid(vec3 point,vec3 ray,float distance){
        if(!sphereGridEnabled || sphereGridGlow<=0.)return vec3(0);
        vec3 radial=normalize(point-sphereCenter());
        float latitude=asin(clamp(radial.y,-1.,1.));
        float longitude=atan(radial.x,radial.z);
        float spacing=radians(sphereGridSpacing);
        vec2 lineDistance=abs(fract(vec2(longitude,latitude)/spacing-.5)-.5)*spacing;
        float parallelRadius=max(.001,cos(latitude));
        lineDistance.x*=parallelRadius;
        float incidence=max(.15,abs(dot(radial,ray)));
        float pixel=max(.0001,distance*1.28/(resolution.y*cameraZoom*sphereRadius*incidence));
        float width=.0007;
        vec2 core=(vec2(1)-smoothstep(vec2(width),vec2(width+pixel),lineDistance))*min(1.,width/pixel);
        vec2 halo=exp(-lineDistance*lineDistance/.000018)*.22;
        // Avoid a bright knot where all meridians meet at the poles.
        float poleFade=smoothstep(.008,.06,parallelRadius);
        float glow=max(core.x*poleFade,core.y)+max(halo.x*poleFade,halo.y);
        return vec3(.002,.035,.22)*glow*sphereGridGlow;
    }
    vec3 renderSphereInterior(vec3 origin,vec3 ray,out float surfaceDepth){
        surfaceDepth=10000.;
        vec2 roots=sphereRoots(origin,ray);
        if(roots.y<=.0001)return vec3(0);
        bool outside=length(origin-sphereCenter())>sphereRadius+.0001;
        vec3 radiance=vec3(0);
        float throughput=1.;
        float pathLength=0.;
        if(outside){
            float entry=max(0.,roots.x);
            vec3 point=origin+ray*entry;
            vec3 normal=normalize(point-sphereCenter());
            float incidence=clamp(-dot(normal,ray),0.,1.);
            float reflection=sphereMirrorWeight(incidence);
            // Soft neutral studio reflections describe the polished silver exterior.
            // These are reflections on the outside only, not lights inside the enclosure.
            vec3 reflected=reflect(ray,normal);
            float panel=pow(max(0.,dot(reflected,normalize(vec3(-.5,.8,.6)))),18.);
            float rim=pow(1.-incidence,3.);
            radiance=vec3(.88,.93,1.)*(.018+.28*panel+.09*rim)*reflection;
            radiance+=sphereGlobeGrid(point,ray,entry);
            throughput=sphereTransparency*(1.-reflection);
            pathLength=entry;
            origin=point+ray*.002;
        }
        // Trace each interior segment once, including the directly visible laser.
        // The sheet transmits outward into a black environment at every bounce.
        for(int bounce=0;bounce<6;bounce++){
            if(throughput<.002)break;
            float distance=sphereWallHit(origin,ray);
            if(distance<=0.)break;
            radiance+=laserEdges(origin,ray,distance)*throughput;
            vec3 point=origin+ray*distance;
            pathLength+=distance;
            radiance+=sphereGlobeGrid(point,ray,pathLength)*throughput;
            vec3 inward=normalize(sphereCenter()-point);
            float incidence=clamp(-dot(ray,inward),0.,1.);
            throughput*=sphereMirrorWeight(incidence);
            // Off-center content may be visible only after a later reflection.
            if(!sphereGridEnabled && !sphereContentPath(origin,ray))break;
            ray=reflect(ray,inward);
            origin=point+inward*.002;
        }
        return radiance;
    }
`;
