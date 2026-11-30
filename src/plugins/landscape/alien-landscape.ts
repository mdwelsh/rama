// Original procedural alien terrain and sky. Sky distances are kilometers;
// the surface and vapor use the scene's meter scale and playback clock.
// A fixed partition of the radial span gives every subring its own diameter
// and width. Density scales occupied WIDTH, never the material's transparency.
const alienRingCells=(()=>{
    let seed=0x51a7cafe;
    const random=()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)/4294967296;};
    const widths=Array.from({length:24},()=>.18+Math.pow(random(),2.2)*3.6);
    const total=widths.reduce((sum,n)=>sum+n,0);let start=0;
    return widths.map((width,i)=>{
        const end=i===widths.length-1?1:start+width/total;
        const cell=[start,end,.15+.70*random()];start=end;return cell;
    });
})();
export const alienSkySource = `
    const vec3 ringCells[24]=vec3[24](
        ${alienRingCells.map(cell=>'vec3('+cell.map(n=>n.toFixed(10)).join(',')+')').join(',\n        ')}
    );
    vec2 alienSubringMaterial(float radiusFraction,float pixelWidth){
        float density=clamp(ringDensity,0.,1.);
        if(density<=0.)return vec2(0);
        float halfPixel=max(.000001,pixelWidth*.5);
        float left=radiusFraction-halfPixel,right=radiusFraction+halfPixel;
        if(density>=1. && ringOpacityVariation<=0.)return vec2(max(0.,min(1.,right)-max(0.,left))/(2.*halfPixel));
        vec2 covered=vec2(0);
        for(int i=0;i<24;i++){
            vec3 cell=ringCells[i];
            float cellWidth=cell.y-cell.x;
            float width=cellWidth*density;
            float start=cell.x+(cellWidth-width)*cell.z;
            float finish=start+width;
            // Integrate occupied span over a pixel: thin rings stay stable at a distance.
            float occupied=max(0.,min(finish,right)-max(start,left));
            // A permutation assigns 24 distinct, stable opacity levels. They do
            // not change when density, palettes, camera, or playback time change.
            float individual=.08+.92*mod(float(i)*11.+7.,24.)/23.;
            float opacity=mix(1.,individual,clamp(ringOpacityVariation,0.,1.));
            covered+=vec2(occupied,occupied*opacity);
        }
        return clamp(covered/(2.*halfPixel),vec2(0),vec2(1));
    }

    vec3 alienStarfield(vec3 ray,float pixelAngle){
        vec2 uv=vec2(atan(ray.x,-ray.z)/6.283185307+.5,asin(clamp(ray.y,-1.,1.))/3.141592654+.5);
        vec2 grid=vec2(760,380),pixel=uv*grid,cell=floor(pixel);
        vec3 stars=vec3(0);
        // An analytic footprint also stays valid across the sky/ground branch.
        float width=max(.00001,pow(760.*pixelAngle/6.283185307,2.)*.30);
        for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
            vec2 id=cell+vec2(x,y),wrapped=vec2(mod(id.x,grid.x),id.y);
            float seed=hash(wrapped+19.31);
            if(seed<.988)continue;
            vec2 center=id+vec2(hash(wrapped+7.1),hash(wrapped+31.8));
            vec2 delta=pixel-center;
            delta.x*=max(.15,cos((uv.y-.5)*3.141592654));
            float d=dot(delta,delta);
            float magnitude=pow((seed-.988)/.012,5.);
            // Unresolved stars have a roughly one-pixel core at the current lens
            // magnification. Their optional halo stays separate from that sharp core.
            float core=exp(-d/width);
            float halo=exp(-d/(width*5.))*starGlow*.07*magnitude;
            vec3 tint=mix(vec3(.50,.72,1.),vec3(1.,.77,.52),hash(wrapped+71.3));
            stars+=tint*(core*(.18+magnitude*1.8)+halo)*starBrightness;
        }
        return stars;
    }
    vec3 alienSkyAt(vec3 ray,float pixelAngle){
        vec3 sky=mix(vec3(.0003,.0007,.0015),vec3(.004,.011,.014),exp(-max(ray.y,0.)*7.));
        return sky+alienStarfield(ray,pixelAngle);
    }
    vec3 alienSky(vec3 ray){return alienSkyAt(ray,6.283185307/resolution.x);}
    vec3 alienRingSky(vec3 ray,vec3 background){
        vec3 sky=vec3(0),stars=background;
        // Local tangent frame of a spherical planet: up points away from its
        // center. Latitude determines the rotation axis relative to this horizon.
        const float planetRadius=6371.;
        float latitude=radians(observerLatitude),meridian=radians(30.);
        vec3 planetAxis=vec3(cos(latitude)*sin(meridian),sin(latitude),cos(latitude)*cos(meridian));
        vec3 node=vec3(-cos(meridian),0,sin(meridian));
        float inclination=radians(ringTilt);
        vec3 normal=normalize(planetAxis*cos(inclination)+cross(node,planetAxis)*sin(inclination));
        vec3 observer=vec3(0,planetRadius,0);
        float denominator=dot(normal,ray);
        if(abs(denominator)>.00001){
            float distance=-dot(normal,observer)/denominator;
            if(distance>0.){
                vec3 point=observer+ray*distance;
                // A true circular annulus concentric with the planet. Its
                // apparent bow follows perspective; there is no transverse stretch.
                float radius=length(point);
                float r=(radius-(planetRadius+ringInnerAltitude))/max(100.,ringOuterAltitude-ringInnerAltitude);
                vec2 material=alienSubringMaterial(r,fwidth(r));
                float coverage=material.x;
                if(coverage>0.){
                    float fine=textureLod(cloudNoise,vec3(radius*.00028,.17,.63),0.).r;
                    float footprint=fwidth(radius);
                    float bands=.58+.18*sin(radius*.027)*exp(-footprint*.027)+.11*sin(radius*.083)*exp(-footprint*.083)+.07*sin(radius*.21)*exp(-footprint*.21);
                    // Geometry and transparency remain independent: density sets
                    // occupied width, while this weighted alpha reveals stars behind material.
                    float opacity=material.y;
                    float materialOpacity=opacity/max(coverage,.000001);
                    float opticalDepth=(1.1+bands*.45+fine*.2)*mix(.15,1.,materialOpacity);
                    float muView=max(.08,abs(dot(normal,ray)));
                    // Separate broad mineral provinces from fine particle bands.
                    // Color and gaps follow concentric circular orbits around the planet.
                    float mineral=textureLod(cloudNoise,vec3(radius*.000055,.42,.81),0.).r;
                    vec3 tint=mix(vec3(.34,.13,.07),vec3(.88,.57,.24),smoothstep(.10,.29,r));
                    tint=mix(tint,vec3(.70,.81,.88),smoothstep(.30,.43,r));
                    tint=mix(tint,vec3(.39,.28,.52),smoothstep(.55,.67,r));
                    tint=mix(tint,vec3(.19,.47,.49),smoothstep(.72,.86,r));
                    tint=mix(tint,vec3(.78,.66,.50),smoothstep(.91,1.,r));
                    float strata=.5+.5*sin(radius*.0047+mineral*5.);
                    tint=mix(tint,tint*vec3(1.28,.75,.53),strata*.40);
                    tint=mix(tint,vec3(.80,.87,.92),smoothstep(.58,.78,mineral)*.55);
                    // A continuous journey through distinct radial palettes, ending
                    // in a saturated spectrum. Material coverage is independent.
                    float wave=.5+.5*sin(r*10.5+mineral*2.);
                    vec3 white=vec3(.90);
                    vec3 ice=mix(vec3(.40,.53,.66),vec3(.91,.94,.98),wave);
                    vec3 copper=mix(vec3(.64,.17,.055),vec3(.95,.66,.20),wave);
                    copper=mix(copper,vec3(.06,.53,.47),smoothstep(.56,.88,r));
                    vec3 aurora=mix(vec3(.38,.08,.58),vec3(.055,.76,.63),wave);
                    aurora=mix(aurora,vec3(.88,.21,.47),smoothstep(.68,.95,r));
                    vec3 spectrum=.52+.48*cos(6.283185307*(vec3(0.,.333333,.666667)+r*1.8+mineral*.14));
                    float palette=clamp(ringColoration,0.,1.)*5.;
                    if(palette<1.)tint=mix(white,ice,smoothstep(0.,1.,palette));
                    else if(palette<2.)tint=mix(ice,tint,smoothstep(1.,2.,palette));
                    else if(palette<3.)tint=mix(tint,copper,smoothstep(2.,3.,palette));
                    else if(palette<4.)tint=mix(copper,aurora,smoothstep(3.,4.,palette));
                    else tint=mix(aurora,spectrum,smoothstep(4.,5.,palette));
                    vec3 light=normalize(vec3(-.45,.55,.70));
                    float along=dot(point,light);
                    float shadowDistance=length(point-light*along);
                    // The spherical planet blocks the star; the penumbra expands with distance.
                    float penumbra=max(1.,length(point)*.00465);
                    float shadow=along<0.?smoothstep(planetRadius-penumbra,planetRadius+penumbra,shadowDistance):1.;
                    float illumination=mix(.035,1.,shadow);
                    // Dense bands darken at grazing light angles, while translucent
                    // icy material scatters light toward the observer.
                    float muLight=max(.12,abs(dot(normal,light)));
                    float selfShadow=exp(-opticalDepth*.22/muLight);
                    float phase=pow(max(0.,dot(ray,light)),8.);
                    float faceLight=.28+.52*muLight+.20*muView;
                    float bandShade=.24+bands*.78+fine*.18;
                    vec3 ring=tint*bandShade*faceLight*(.45+.75*selfShadow)*ringBrightness*illumination;
                    ring+=mix(tint,mix(vec3(1),vec3(.84,.90,1.),smoothstep(0.,.2,ringColoration)),.4)*phase*.20*ringBrightness*illumination;
                    sky+=ring*opacity;
                    stars*=1.-opacity;
                    // A soft dust aureole along the illuminated ring boundaries.
                    float edgeGlow=exp(-pow(r/.018,2.))+exp(-pow((r-1.)/.022,2.));
                    sky+=tint*.22*edgeGlow*ringBrightness*illumination*.18*opacity;
                }
            }
        }
        return sky+stars;
    }
`;

// Static height field in kilometers, cached by the shared high-resolution terrain pass.
export const alienMountainSource = `
    float alienMountainElevation(vec2 p){
        float radius=length(p),theta=atan(p.x,p.y);
        float envelope=smoothstep(mountainDistance*.68,mountainDistance*.90,radius)
                     *(1.-smoothstep(mountainDistance*2.25,mountainDistance*2.7,radius));
        if(envelope<=0.)return 0.;
        float sectors=24.,angleStep=6.283185307/sectors;
        float sector=floor(theta/angleStep);
        float formations=0.;
        for(int neighbor=-1;neighbor<=1;neighbor++){
            float id=sector+float(neighbor),seed=mod(id,sectors);
            float a=hash(vec2(seed,17.3)),b=hash(vec2(seed,41.7));
            float center=(id+.22+.56*a)*angleStep;
            float angular=atan(sin(theta-center),cos(theta-center));
            float radial=mountainDistance*(1.02+.88*b);
            float width=mountainDistance*(.11+.15*a);
            float d=length(vec2(angular/(.028+.049*b),(radius-radial)/width));
            // Flat eroded mesas, blunt organic towers, and thin basalt needles.
            float mesa=1.-smoothstep(.54,1.,d);
            float tower=exp(-pow(d*1.75,4.));
            float needle=.18*exp(-d*d*2.)+.82*exp(-d*d*18.);
            float kind=hash(vec2(seed,83.1));
            float profile=kind<.30?mesa:kind<.67?tower:needle;
            formations=max(formations,profile*(.43+.54*hash(vec2(seed,63.4))));
        }
        float ridge=wornTerrainNoise(vec3(p*.035+vec2(.26,.54),.39));
        float foothills=.13*pow(ridge,1.8);
        return mountainHeight*envelope*max(foothills,formations);
    }
`;

export const alienSurfaceSource = `
    vec3 alienHorizon(vec3 ray,vec3 background,out float depth){
        depth=10000.;
        vec4 terrain=mountainGeometry(ray);
        if(terrain.a<=.00001)return background;
        float distance=terrain.a*128.;
        float coverage=clamp(distance/max(.001,mountainDistance*.68),0.,1.);
        distance=max(distance,mountainDistance*.68);
        vec3 normal=normalize(terrain.rgb*2.-1.);
        if(coverage>.5)depth=distance*1000.;
        return mix(background,mountainColor(ray,distance,normal),coverage);
    }

    vec3 alienSurfaceSky(vec3 ray){
        // This atlas contains only atmosphere and stars. Rings remain in the
        // visible sky, but contribute neither pool reflections nor ground haze.
        vec2 uv=vec2(atan(ray.x,-ray.z)/6.283185307+.5,asin(clamp(ray.y,0.,1.))/1.570796327);
        float depth;return alienHorizon(ray,texture(cloudMap,uv).rgb,depth);
    }
    float alienPoolMask(vec2 p){
        // Fixed basins: only their liquid moves. Most of the landscape stays dry.
        float basin=textureLod(cloudNoise,vec3(p*.0028+vec2(.31,.67),.38),0.).r;
        float bank=textureLod(cloudNoise,vec3(p*.0083+vec2(.72,.24),.69),0.).r;
        return 1.-smoothstep(.335,.385,basin*.78+bank*.22);
    }
    float alienHeight(vec2 p){
        float broad=textureLod(cloudNoise,vec3(p*.004+vec2(.17,.62),.27),0.).r;
        float stone=textureLod(cloudNoise,vec3(p*.014+vec2(.53,.11),.73),0.).r;
        float ridge=1.-abs(stone*2.-1.);
        float rock=-.15+(broad-.5)*.30+ridge*.16;
        // Keep the tesseract's existing ground anchor clear of raised rocks.
        rock=mix(-.07,rock,smoothstep(2.6,4.5,length(p-objectCenter.xz)));
        float pool=alienPoolMask(p);
        float ripple=.004*sin(p.x*2.2+sceneTime*alienMotion*.8)*sin(p.y*1.8-sceneTime*alienMotion*.6);
        return mix(rock,-.18+ripple,pool);
    }
    vec3 alienVapor(vec3 origin,vec3 ray,float depth,vec3 background){
        if(gasDensity<=0.)return background;
        float end=min(depth,95.),transmission=1.;
        vec3 scattered=vec3(0);
        float clock=sceneTime*alienMotion;
        float jitter=.5;
        for(int i=0;i<16;i++){
            float a=float(i)/16.,b=float(i+1)/16.;
            float start=a*a*end,finish=b*b*end;
            vec3 p=origin+ray*mix(start,finish,jitter);
            if(p.y<-.3 || p.y>7.)continue;
            vec3 drift=vec3(clock*.006,-clock*.014,clock*.003);
            float broad=textureLod(cloudNoise,p*vec3(.025,.035,.025)+drift+vec3(.23,.51,.71),0.).r;
            float curls=textureLod(cloudNoise,p*vec3(.067,.075,.067)+drift*1.7,0.).r;
            float plume=smoothstep(.48,.72,broad*.65+curls*.35);
            plume*=exp(-max(0.,p.y)*.8)*(1.-smoothstep(4.,7.,p.y));
            float opacity=1.-exp(-plume*(finish-start)*.16*gasDensity);
            vec3 tint=mix(vec3(.025,.10,.065),vec3(.065,.025,.105),broad);
            tint*=.65+alienSurfaceGlow*.45;
            scattered+=transmission*opacity*tint;
            transmission*=1.-opacity;
        }
        return background*transmission+scattered;
    }
    vec3 renderAlienLandscape(vec3 origin,vec3 ray,out float surfaceDepth){
        surfaceDepth=10000.;
        // Evaluate visible stars at output resolution, avoiding the cached sky's
        // magnification blur. Reflections deliberately retain the softer sky cache.
        if(ray.y>=-.00001){
            vec3 sky=alienRingSky(ray,alienSkyAt(ray,1.28/(resolution.y*cameraZoom)));
            vec3 backdrop=alienHorizon(ray,sky,surfaceDepth);
            return alienVapor(origin,ray,min(surfaceDepth,220.),backdrop);
        }
        float low=max(0.,(.22-origin.y)/ray.y),high=min(4000.,(-.34-origin.y)/ray.y);
        vec3 point=origin+ray*high;
        if(high>low){
            float above=(origin+ray*low).y-alienHeight((origin+ray*low).xz);
            float below=(origin+ray*high).y-alienHeight((origin+ray*high).xz);
            for(int i=0;i<10;i++){
                float t=mix(low,high,clamp(above/max(above-below,.00001),.04,.96));
                point=origin+ray*t;
                float gap=point.y-alienHeight(point.xz);
                if(gap<0.){high=t;below=gap;}else{low=t;above=gap;}
            }
            surfaceDepth=mix(low,high,clamp(above/max(above-below,.00001),0.,1.));
            point=origin+ray*surfaceDepth;
        }else surfaceDepth=high;
        float epsilon=.035;
        vec3 normal=normalize(vec3(alienHeight(point.xz-vec2(epsilon,0))-alienHeight(point.xz+vec2(epsilon,0)),2.*epsilon,alienHeight(point.xz-vec2(0,epsilon))-alienHeight(point.xz+vec2(0,epsilon))));
        float pool=alienPoolMask(point.xz);
        float liquid=smoothstep(.45,.95,pool);
        float clock=sceneTime*alienMotion;
        float stone=textureLod(cloudNoise,vec3(point.xz*.075+vec2(.41,.82),.29),0.).r;
        float grit=textureLod(cloudNoise,vec3(point.xz*.27+vec2(.18,.56),.57),0.).r;
        float footprint=max(.01,surfaceDepth*1.28/(resolution.y*cameraZoom));
        float detail=1.-smoothstep(.04,.55,footprint);
        // Broken mineral facets and small chips give the dry rock a matte texture.
        vec3 facets=vec3(sin(point.z*9.+stone*13.),0,cos(point.x*8.+grit*11.));
        vec3 rockNormal=normalize(normal+facets*.25*detail);
        vec3 gooNormal=normalize(normal+vec3(sin(point.z*3.1+clock*.9),0,cos(point.x*2.7-clock*.7))*.014);
        normal=normalize(mix(rockNormal,gooNormal,liquid));
        vec3 reflected=reflect(ray,normal);reflected.y=max(.003,reflected.y);reflected=normalize(reflected);
        float facing=clamp(dot(normal,-ray),0.,1.);
        vec3 keyLight=normalize(vec3(-.45,.55,.70));
        float diffuse=max(0.,dot(rockNormal,keyLight));
        vec3 basalt=mix(vec3(.010,.014,.019),vec3(.047,.035,.032),stone);
        basalt=mix(basalt,vec3(.064,.053,.042),smoothstep(.66,.84,grit)*.55);
        float fracture=smoothstep(.035,.12,abs(stone-.48));
        vec3 rock=basalt*(.30+diffuse*.95)*(.52+.48*fracture)*(.75+grit*.40);
        // Emissive liquid gathers in the basins, with a dim spill on their banks.
        float flow=textureLod(cloudNoise,vec3(point.xz*.025+vec2(clock*.0015,-clock*.002),.48),0.).r;
        float cells=textureLod(cloudNoise,vec3(point.xz*.11+vec2(-clock*.002,clock*.001),.82),0.).r;
        vec3 gooTint=mix(vec3(.012,.15,.055),vec3(.015,.12,.20),smoothstep(.35,.65,flow));
        vec3 emission=gooTint*(.40+.90*cells)*alienSurfaceGlow;
        float shore=pool*(1.-pool)*4.;
        rock+=gooTint*shore*alienSurfaceGlow*.18;
        vec3 sky=alienSurfaceSky(reflected);
        float fresnel=.045+.88*pow(1.-facing,5.);
        vec3 goo=vec3(.003,.008,.009)+emission+sky*(.30+.70*fresnel)*alienReflectance;
        vec3 radiance=mix(rock,goo,liquid);
        // Mirror images belong to the pools; dry basalt remains rough and diffuse.
        if(liquid>.01 && objectMode==1 && nearObject(point,reflected,2.7))
            radiance+=laserEdges(point+normal*.015,reflected,10000.)*liquid*.65*alienReflectance;
        float fog=1.-exp(-surfaceDepth*.0018*haze);
        radiance=mix(radiance,alienSurfaceSky(normalize(vec3(ray.x,.001,ray.z))),fog);
        return alienVapor(origin,ray,surfaceDepth,radiance);
    }
`;
