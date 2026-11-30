"use strict";
// One deterministic spherical catalogue, sampled by both the background and the
// cylinder's reflected rays. Rows have fewer cells toward the poles for even density.
window.derelictStarsSource = `
uniform bool starsEnabled,cameraInside;
uniform float starDistance,starDensity,starBrightness,starColoration,starGlow,cameraFocalScale;
uniform vec3 starCenter,cameraEye,cameraRight,cameraUp,cameraBack;
float starHash(vec3 p){return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453);}
vec3 starSpherePoint(vec3 origin,vec3 ray){
    vec3 offset=origin-starCenter;
    float b=dot(offset,ray);
    float discriminant=max(0.,b*b-dot(offset,offset)+starDistance*starDistance);
    return normalize(offset+ray*(-b+sqrt(discriminant)));
}
vec3 starLightFiltered(vec3 origin,vec3 ray,float angularBlur,float glow){
    vec3 direction=starSpherePoint(origin,normalize(ray));
    // Derivatives integrate a point over its pixel footprint, including reflected
    // rays. Optional bloom preserves this core and adds a wider point response.
    float footprint=max(length(dFdx(direction)),length(dFdy(direction)));
    float coreWidth=max(.00010,footprint*.65);
    float width=sqrt(coreWidth*coreWidth+angularBlur*angularBlur);
    float energy=coreWidth*coreWidth/(width*width);
    float glowWidth=max(.0015,footprint*4.);
    float latitude=asin(clamp(direction.y,-1.,1.));
    float longitude=.5;
    if(length(direction.xz)>.000001)longitude=atan(direction.z,direction.x)/6.28318530718+.5;
    int row=int(floor((latitude/3.14159265359+.5)*96.));
    vec3 emission=vec3(0.);
    for(int dy=-1;dy<=1;dy++){
        int r=row+dy;if(r<0||r>=96)continue;
        float rowLatitude=((float(r)+.5)/96.-.5)*3.14159265359;
        float columns=max(8.,floor(192.*cos(rowLatitude)));
        float column=floor(longitude*columns);
        for(int dx=-1;dx<=1;dx++){
            float c=mod(column+float(dx),columns);
            vec3 id=vec3(c,float(r),17.);
            if(starHash(id)>starDensity)continue;
            float u=(c+.15+.7*starHash(id+31.))/columns;
            float v=(float(r)+.15+.7*starHash(id+67.))/96.;
            float azimuth=(u-.5)*6.28318530718,altitude=(v-.5)*3.14159265359;
            vec3 point=vec3(cos(azimuth)*cos(altitude),sin(altitude),sin(azimuth)*cos(altitude));
            float separation=length(cross(direction,point));
            float coverage=exp(-.5*pow(separation/width,2.))*energy;
            if(glow>0.){
                coverage+=glow*(.14*exp(-.5*pow(separation/glowWidth,2.))+
                    .012*exp(-.5*pow(separation/(glowWidth*2.5),2.)));
            }
            float brightness=.15+2.5*pow(starHash(id+103.),4.);
            vec3 tint=mix(vec3(1.,.57,.30),vec3(.50,.72,1.),starHash(id+151.));
            tint=mix(vec3(1.),tint,starColoration);
            emission+=tint*brightness*coverage;
        }
    }
    // Unresolved grazing reflections fade rather than spreading into a light fog.
    return emission*starBrightness*min(1.,.002/max(footprint,.0001));
}
vec3 starLight(vec3 origin,vec3 ray){return starLightFiltered(origin,ray,0.,0.);}
vec3 starsBackground(vec2 coordinate,vec2 dimensions){
    if(!starsEnabled)return vec3(0.);
    vec2 screen=(coordinate-.5)*2.*dimensions/min(dimensions.x,dimensions.y)/cameraFocalScale;
    vec3 ray=normalize(cameraRight*screen.x+cameraUp*screen.y-cameraBack);
    return starLightFiltered(cameraEye,ray,0.,starGlow);
}
`;
