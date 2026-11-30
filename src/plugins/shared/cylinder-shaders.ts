import { starsSource } from './stars.js';
// Capped outer cylinder; Rama has a capsule interior, raised blocks and three trench lights.
// Analytic normals and fragment grid coverage keep shading smooth at export sizes.
// Shared centerline for visible tube geometry and sampled illumination.
const ramaLightCurveSource = `
float ramaLightSurfaceRadius(float r,float lampRadius){return r-max(lampRadius*1.5,r*.0008);}
vec3 ramaLightCenter(int source,int piece,float t,float r,float barrelHalf,float lampRadius){
    float angle=float(source)*2.09439510239;
    vec3 radial=vec3(cos(angle),0.,sin(angle));
    float surfaceRadius=ramaLightSurfaceRadius(r,lampRadius);
    if(piece==1)return radial*surfaceRadius+vec3(0.,mix(-barrelHalf,barrelHalf,t),0.);
    float side=piece==0?-1.:1.;
    float latitude=(piece==0?1.-t:t)*1.57079632679;
    // Exact shared endpoints eliminate tiny separate paths at either pole.
    float pole=piece==0?1.-t:t;
    float radialAmount=pole>=1.?0.:cos(latitude);
    return radial*surfaceRadius*radialAmount+vec3(0.,side*(barrelHalf+surfaceRadius*sin(latitude)),0.);
}
`;
// Coordinates are unwrapped surface arc length and axial distance (10 km units).
// A 10 km central sea surrounds a 3.6 km-wide pointed island spanning 120 degrees.
const ramaSeaSource = `
float ramaIslandHalfWidth(float x,float r){
    float halfLength=3.14159265359*r/3.;
    float fraction=x/halfLength;
    return .18*max(0.,1.-fraction*fraction);
}
float ramaIslandDistance(vec2 surface,float r){
    float halfLength=3.14159265359*r/3.;
    return max(abs(surface.x)-halfLength,abs(surface.y)-ramaIslandHalfWidth(surface.x,r));
}
float ramaIslandDeckRadius(float r,float blockHeight){
    return r-max(clamp(blockHeight,0.,r*.95),r*.00001);
}
float ramaEmptyTileHeight(float blockHeight){return max(blockHeight,0.)*.20;}
float ramaVariedBlockHeight(float baseHeight,float variation,float randomValue){
    return max(ramaEmptyTileHeight(baseHeight),baseHeight*(1.+variation*(2.*randomValue-1.)));
}
float ramaCityCenter(float city,float r){return (city-1.)*.54*r;}
float ramaCityRadius(float deckRadius){return min(.11,deckRadius*.14);}
float ramaCityHeight(float baseHeight,float variation,float randomValue,float deckRadius){
    return min(deckRadius*.75,ramaVariedBlockHeight(baseHeight,variation,randomValue));
}
float ramaSpikeLength(float spike){return spike<.5?.5:.2;}
float ramaSpikeRingRadius(float spike,float r){return spike<.5?0.:r*.5;}
float ramaSpikeBaseRadius(float spike,float r){return spike<.5?r*.10:r*.04;}
float ramaSouthBaseY(float radialDistance,float r,float barrelHalf){
    return -barrelHalf-sqrt(max(0.,r*r-radialDistance*radialDistance));
}
float ramaSeaArc(vec3 p,float r){
    float angle=atan(p.z,p.x)-1.04719755120;
    return atan(sin(angle),cos(angle))*r;
}
bool ramaWaterAt(vec3 p,float r){
    return abs(p.y)<.5&&ramaIslandDistance(vec2(ramaSeaArc(p,r),p.y),r)>0.;
}
`;
// Canonical normalized triangular-prism mesh, shared with geometry validation.
export const ramaTriangularBuilding = (()=>{
    const footprint=[[-.5,-.5],[.5,-.5],[-.5,.5]],vertices=[],uv=[];
    const corners=[[0,0],[0,1],[1,0],[1,0],[0,1],[1,1]];
    for(let edge=0;edge<3;edge++)for(const [x,y] of corners){
        const a=footprint[edge],b=footprint[(edge+1)%3];
        vertices.push([a[0]+(b[0]-a[0])*x,a[1]+(b[1]-a[1])*x,.5-y]);uv.push([x,y]);
    }
    for(const z of [-.5,.5])for(let i=0;i<6;i++){
        const corner=i<3?i:0;
        vertices.push([...footprint[corner],z]);uv.push(corner===0?[0,0]:corner===1?[1,0]:[0,1]);
    }
    for(let i=0;i<6;i++){vertices.push([-.5,-.5,.5]);uv.push([0,0]);}
    return {vertices,uv};
})();
// Separate stable shape hash, independent of coverage and height variation.
const ramaBuildingShapeSource = `
uint ramaShapeHash(uint seed){
    uint value=(seed^0x85ebca6bu)*3266489917u;
    value^=value>>16u;value*=2246822519u;return value^(value>>13u);
}
int ramaBuildingForm(uint seed){
    float choice=float(ramaShapeHash(seed)&16777215u)/16777216.;
    return choice<.30?1:choice<.45?2:0;
}
vec3 ramaShapeCorner(int vertex,int form,int orientation,out vec2 faceUV,out int triangleFace){
    const vec2 corners[6]=vec2[6](vec2(0,0),vec2(0,1),vec2(1,0),vec2(1,0),vec2(0,1),vec2(1,1));
    int face=vertex/6,local=vertex%6;
    triangleFace=0;faceUV=corners[local];
    vec3 p;
    if(form!=2){
        int axis=face/2;float side=face%2==0?1.:-1.;
        vec3 n=vec3(0.);n[axis]=side;
        vec3 u=vec3(0.);u[(axis+1)%3]=1.;vec3 v=cross(u,n);
        p=n*.5+u*(faceUV.x-.5)+v*(faceUV.y-.5);
    }else{
        const vec3 vertices[36]=vec3[36](${ramaTriangularBuilding.vertices.map(v=>'vec3('+v.map(x=>x.toFixed(1)).join(',')+')').join(',')});
        const vec2 uvs[36]=vec2[36](${ramaTriangularBuilding.uv.map(v=>'vec2('+v.map(x=>x.toFixed(1)).join(',')+')').join(',')});
        p=vertices[vertex];faceUV=uvs[vertex];triangleFace=face>=3?1:0;
        if((orientation&1)!=0)p.x=-p.x;
        if((orientation&2)!=0)p.y=-p.y;
    }
    return p;
}
float ramaSlantRequiredHigh(float width,float taper,float minimumHeight){
    return (width+(1.-taper*.5)*minimumHeight)/(1.+taper*.5);
}
float ramaSlantHeight(float coordinate,float width,float taper,float high,int direction){
    float offset=high-(width-taper*high)*.5;
    return (offset-float(direction)*coordinate*width)/(1.-float(direction)*coordinate*taper);
}
`;
export const cylinderSources = {
    vertexCount: 128*96*6 + 2*128*3,
    ramaVertexCount: 128*96*6 + 2*128*32*6,
    ramaLightVertexCount: 3*65*16*6,
    ramaIslandVertexCount: 256*16*6+256*2*6,
    ramaCityVerticesPerTile: 4*36,
    ramaSpikeVertexCount: 7*(64*16*6+64*3),
    vertex: `#version 300 es
precision highp float;
precision highp int;
uniform vec2 resolution;
uniform float objectSize,radius,height,cameraNear,cameraFocalScale,ramaBuildingCoverage;
uniform vec4 ramaGeometry;
uniform vec2 ramaGrid,ramaHull,ramaCityGrid;
uniform vec4 ramaCityTile;
uniform int style;
uniform bool cameraInside;
uniform vec3 rotation,position,cameraEye,cameraRight,cameraUp,cameraBack;
out vec2 meshUV;
out vec2 buildingUV;
out vec3 world;
out vec3 surfaceNormal;
out vec3 materialPosition;
out vec2 capUV;
flat out int capFace;
flat out int ramaPart;
flat out int buildingOccupied;
flat out int buildingForm,buildingTriangleFace;
${ramaLightCurveSource}
${ramaSeaSource}
${ramaBuildingShapeSource}
mat3 rotateX(float a){float c=cos(a),s=sin(a);return mat3(1,0,0,0,c,s,0,-s,c);}
mat3 rotateY(float a){float c=cos(a),s=sin(a);return mat3(c,0,-s,0,1,0,s,0,c);}
mat3 rotateZ(float a){float c=cos(a),s=sin(a);return mat3(c,s,0,-s,c,0,0,0,1);}
void main(){
    const vec2 corners[6]=vec2[6](vec2(0,0),vec2(0,1),vec2(1,0),vec2(1,0),vec2(0,1),vec2(1,1));
    bool rama=style==9&&cameraInside;
    float r=rama?ramaHull.x:radius,barrelHeight=rama?ramaHull.y*2.:height;
    int shellCount=rama?128*96*6+2*128*32*6:128*96*6+2*128*3;
    vec3 p,normal;
    capUV=vec2(0.);capFace=0;ramaPart=0;meshUV=vec2(0.);buildingUV=vec2(.5);buildingOccupied=0;buildingForm=0;buildingTriangleFace=0;
    if(gl_VertexID<128*96*6){
        int cell=gl_VertexID/6;
        meshUV=(vec2(float(cell%128),float(cell/128))+corners[gl_VertexID%6])/vec2(128,96);
        float angle=meshUV.x*6.28318530718;
        normal=vec3(cos(angle),0.,sin(angle));
        p=vec3(normal.x*r,(meshUV.y-.5)*barrelHeight,normal.z*r);
    }else if(rama&&gl_VertexID<shellCount){
        int index=gl_VertexID-128*96*6;
        int end=index/(128*32*6),cell=(index%(128*32*6))/6;
        vec2 uv=(vec2(float(cell%128),float(cell/128))+corners[index%6])/vec2(128,32);
        float side=end==0?-1.:1.;
        float angle=uv.x*6.28318530718,latitude=uv.y*1.57079632679;
        normal=vec3(cos(angle)*cos(latitude),side*sin(latitude),sin(angle)*cos(latitude));
        p=normal*r+vec3(0.,side*ramaHull.y,0.);
        // Extend axial ring spacing by meridian arc length; preserve seam-safe
        // angular UVs so columns continue smoothly into both bowl poles.
        meshUV=vec2(uv.x,end==0?-latitude*r/barrelHeight:1.+latitude*r/barrelHeight);
        ramaPart=3;
    }else if(gl_VertexID<shellCount){
        int index=gl_VertexID-128*96*6;
        int end=index/(128*3),segment=(index%(128*3))/3,vertex=index%3;
        // Opposite winding on the two triangle fans gives outward-facing caps.
        int edge=vertex==1?end:1-end;
        float angle=float(segment+edge)/128.*6.28318530718;
        capUV=vertex==0?vec2(0.):vec2(cos(angle),sin(angle));
        float side=end==0?-1.:1.;
        p=vec3(capUV.x*radius,side*height*.5,capUV.y*radius);
        normal=vec3(0.,side,0.);meshUV=vec2(0.,float(end));capFace=1;
    }
    if(gl_VertexID>=shellCount){
        int index=gl_VertexID-shellCount;
        int columns=int(ramaGrid.x),rings=int(ramaGrid.y);
        if(index<columns*rings*36){
            int block=index/36,face=(index%36)/6,axis=face/2;
            float signFace=face%2==0?1.:-1.;
            // Divide columns among three sectors so their boundary trenches are
            // exactly 120 degrees apart for every integer column count.
            int column=block%columns,base=columns/3,extra=columns%3;
            int first=base+(extra>0?1:0),second=base+(extra>1?1:0);
            int sector=column<first?0:column<first+second?1:2;
            int start=sector==0?0:sector==1?first:first+second;
            int count=sector==0?first:sector==1?second:base;
            float halfAngle=3.14159265359/(3.*float(count));
            float angle=(float(sector)+(float(column-start)+.5)/float(count))*2.09439510239;
            vec3 radial=vec3(cos(angle),0.,sin(angle));
            vec3 tangent=vec3(radial.z,0.,-radial.x);
            mat3 basis=mat3(tangent,vec3(0,1,0),radial);
            float gap=ramaGeometry.x;
            // Integer cell hash: fixed heights, independent of time/camera and LOD.
            uint seed=uint(block%columns)*1597334677u^uint(block/columns)*3812015801u;
            seed=(seed^(seed>>16u))*2246822519u;seed^=seed>>13u;
            float randomHeight=float(seed&16777215u)/16777215.;
            // A separate deterministic hash gives nested coverage without changing
            // the existing per-cell heights as the slider moves.
            uint occupancySeed=(seed^0x9e3779b9u)*2246822519u;
            occupancySeed^=occupancySeed>>13u;
            float occupancy=float(occupancySeed&16777215u)/16777216.;
            bool hasBuilding=occupancy<ramaBuildingCoverage;

            float blockHeight=min(ramaGeometry.y,ramaVariedBlockHeight(ramaGeometry.z,ramaGeometry.w,randomHeight));
            if(!hasBuilding)blockHeight=min(ramaGeometry.y,ramaEmptyTileHeight(ramaGeometry.z));
            bool flushTile=blockHeight<=r*.0000001;
            buildingOccupied=hasBuilding&&!flushTile?1:0;
            float axialWidth=barrelHeight/ramaGrid.y-gap;
            float centerY=((float(block/columns)+.5)/ramaGrid.y-.5)*barrelHeight;
            vec3 n=vec3(0.);n[axis]=signFace;
            vec3 u=vec3(0.);u[(axis+1)%3]=1.;
            vec3 v=cross(u,n);
            int orientation=int((ramaShapeHash(seed)>>24u)&3u);
            int form=hasBuilding&&!flushTile?ramaBuildingForm(seed):0;
            vec2 widths=vec2(2.*((r+r*.00001)*sin(halfAngle)-gap*.5)/cos(halfAngle),axialWidth);
            int slopeAxis=orientation&1;int slopeDirection=(orientation&2)==0?1:-1;
            float minimumHeight=min(ramaGeometry.y,ramaEmptyTileHeight(ramaGeometry.z));
            float taper=slopeAxis==0?2.*tan(halfAngle):0.;
            if(form==1){
                float required=ramaSlantRequiredHigh(widths[slopeAxis],taper,minimumHeight);
                if(required>ramaGeometry.y){
                    slopeAxis=1-slopeAxis;taper=slopeAxis==0?2.*tan(halfAngle):0.;
                    required=ramaSlantRequiredHigh(widths[slopeAxis],taper,minimumHeight);
                }
                if(required>ramaGeometry.y)form=0;
                else blockHeight=max(blockHeight,required);
            }
            vec3 box=ramaShapeCorner(index%36,form,orientation,buildingUV,buildingTriangleFace);
            float roofHeight=blockHeight;
            if(form==1)roofHeight=ramaSlantHeight(box[slopeAxis],widths[slopeAxis],taper,blockHeight,slopeDirection);
            float depth=flushTile?r-r*.00002:r+r*.00001-roofHeight*(.5-box.z);
            buildingForm=form;
            // Side walls follow the cylinder's sectors, offset by half the alley
            // width. Opposing walls are parallel and equally spaced at all heights.
            float halfWidth=(depth*sin(halfAngle)-gap*.5)/cos(halfAngle);
            p=basis*vec3(box.x*2.*halfWidth,centerY+box.y*axialWidth,depth);
            // The entire sea band, including the island, has no buildings.
            float axialHalf=axialWidth*.5;
            bool dry=abs(centerY)-axialHalf>=.5;
            if(!dry)p=vec3(0.);
            if(flushTile&&!(axis==2&&signFace<0.))p=vec3(0.); // Only the flush top quad.
            normal=basis*(axis==0?vec3(signFace*cos(halfAngle),0.,-sin(halfAngle)):n);
            ramaPart=1;
        }else if(index<columns*rings*36+3*65*16*6){
            // Sweep each light from one pole, through the barrel, to the other.
            int lamp=index-columns*rings*36,source=lamp/(65*16*6);
            int tubeCell=(lamp%(65*16*6))/6,segment=tubeCell/16,crossSection=tubeCell%16;
            vec2 uv=corners[lamp%6];
            int piece=segment<32?0:segment==32?1:2;
            float t=piece==0?(float(segment)+uv.y)/32.:piece==1?uv.y:(float(segment-33)+uv.y)/32.;
            float angle=float(source)*2.09439510239;
            vec3 radial=vec3(cos(angle),0.,sin(angle)),tangent=vec3(-sin(angle),0.,cos(angle));
            float lampRadius=min(r*.006,ramaGeometry.x*.28);
            float latitude=piece==0?(1.-t)*1.57079632679:piece==2?t*1.57079632679:0.;
            float side=piece==0?-1.:1.;
            vec3 shellNormal=radial*cos(latitude)+vec3(0.,piece==1?0.:side*sin(latitude),0.);
            float tubeAngle=(float(crossSection)+uv.x)/16.*6.28318530718;
            normal=shellNormal*cos(tubeAngle)+tangent*sin(tubeAngle);
            p=ramaLightCenter(source,piece,t,r,ramaHull.y,lampRadius)+normal*lampRadius;
            ramaPart=2;
        }
        else if(index<columns*rings*36+3*65*16*6+256*16*6+256*2*6){
            // Continuous pointed deck and closed shoreline walls; no block cells.
            int island=index-columns*rings*36-3*65*16*6;
            bool wall=island>=256*16*6;
            int cell=wall?(island-256*16*6)/6:island/6;
            vec2 uv=corners[island%6];
            float halfLength=3.14159265359*r/3.;
            float x=(float(cell%256)+uv.x)/256.*2.*halfLength-halfLength;
            float width=ramaIslandHalfWidth(x,r);
            float side=wall?(cell/256==0?-1.:1.):0.;
            float y=wall?side*width:((float(cell/256)+uv.y)/16.*2.-1.)*width;
            float angle=1.04719755120+x/r;
            vec3 radial=vec3(cos(angle),0.,sin(angle));
            vec3 tangent=vec3(-radial.z,0.,radial.x);
            float deckRadius=ramaIslandDeckRadius(r,ramaGeometry.z);
            p=radial*(wall?mix(r+r*.00002,deckRadius,uv.y):deckRadius)+vec3(0.,y,0.);
            normal=wall?normalize(tangent*(.36*x/(halfLength*halfLength))+vec3(0.,side,0.)):-radial;
            ramaPart=wall?5:4;
        }
        else if(index<columns*rings*36+3*65*16*6+256*16*6+256*2*6+
            3*int(ramaCityGrid.x)*int(ramaCityGrid.y)*4*36){
            // Three circular cities with the same physical tile spacing as the mainland.
            // Four volumes per tile form podiums, setbacks and tapered spires.
            int cityVertex=index-columns*rings*36-3*65*16*6-256*16*6-256*2*6;
            int cityColumns=int(ramaCityGrid.x),cityRows=int(ramaCityGrid.y);
            int verticesPerCity=cityColumns*cityRows*4*36;
            int city=cityVertex/verticesPerCity,local=cityVertex%verticesPerCity;
            int tile=local/(4*36),tier=(local/36)%4,face=(local%36)/6,axis=face/2;
            float signFace=face%2==0?1.:-1.;
            float deckRadius=ramaIslandDeckRadius(r,ramaGeometry.z);
            float cityRadius=ramaCityRadius(deckRadius);
            vec2 center=(vec2(float(tile%cityColumns),float(tile/cityColumns))-
                (ramaCityGrid-vec2(1.))*.5)*ramaCityTile.xy;
            uint seed=(uint(tile)+uint(city)*4099u+17u)*1597334677u;
            seed=(seed^(seed>>16u))*2246822519u;seed^=seed>>13u;
            float randomValue=float(seed&16777215u)/16777216.;
            float shapeValue=float((seed>>8u)&65535u)/65535.;
            // Every fitting city tile is assigned a building, independently of
            // the mainland Building coverage slider.
            bool occupied=true;
            float towerHeight=min(ramaGeometry.y,ramaCityHeight(ramaGeometry.z,ramaGeometry.w,randomValue,deckRadius));
            occupied=occupied&&towerHeight>r*.0000001;
            buildingOccupied=occupied?1:0;
            towerHeight=max(towerHeight,r*.000001);
            int orientation=int((ramaShapeHash(seed)>>24u)&3u);
            int form=occupied?ramaBuildingForm(seed):0;
            int slopeAxis=orientation&1;int slopeDirection=(orientation&2)==0?1:-1;
            float safeHeight=min(ramaGeometry.y,deckRadius*.75);
            if(form==1){
                float minimumHeight=min(safeHeight,ramaEmptyTileHeight(ramaGeometry.z));
                float required=ramaSlantRequiredHigh(ramaCityTile[2+slopeAxis],0.,minimumHeight);
                if(required>safeHeight){
                    slopeAxis=1-slopeAxis;
                    required=ramaSlantRequiredHigh(ramaCityTile[2+slopeAxis],0.,minimumHeight);
                }
                if(required>safeHeight)form=0;
                else towerHeight=max(towerHeight,required);
            }
            buildingForm=form;
            float lower=tier==0?0.:tier==1?.20:tier==2?.53:.80;
            float upper=tier==0?.20:tier==1?.53:tier==2?.80:1.;
            float tierWidth=tier==0?1.:tier==1?.72:tier==2?.44:.27;
            vec3 n=vec3(0.);n[axis]=signFace;
            vec3 u=vec3(0.);u[(axis+1)%3]=1.;vec3 v=cross(u,n);
            vec2 corner=corners[local%6]-.5;buildingUV=corner+.5;
            vec3 box=n*.5+u*corner.x+v*corner.y;
            if(form!=0)box=ramaShapeCorner(local%36,form,orientation,buildingUV,buildingTriangleFace);
            float rise=mix(lower,upper,.5-box.z)*towerHeight;
            vec2 width=ramaCityTile.zw*tierWidth;
            float taper=tier==3?clamp((rise/towerHeight-lower)/(upper-lower),0.,1.):0.;
            vec2 currentWidth=width*(1.-taper);
            vec2 aspect=tier==0?vec2(1.):vec2(mix(.65,1.,shapeValue),mix(1.,.65,shapeValue));
            if(form!=0){
                float roofHeight=form==1?ramaSlantHeight(box[slopeAxis],ramaCityTile[2+slopeAxis],0.,towerHeight,slopeDirection):towerHeight;
                rise=roofHeight*(.5-box.z);currentWidth=ramaCityTile.zw;aspect=vec2(1.);
            }
            float angle=1.04719755120+ramaCityCenter(float(city),r)/r+center.x/deckRadius;
            vec3 radial=vec3(cos(angle),0.,sin(angle)),tangent=vec3(-radial.z,0.,radial.x);
            float depth=deckRadius-rise+r*.00001;
            float emptyHeight=min(ramaEmptyTileHeight(ramaGeometry.z),deckRadius*.25);
            if(!occupied){
                depth=deckRadius-emptyHeight*(.5-box.z)+r*.00001;
                if(emptyHeight<=r*.0000001)depth=deckRadius-r*.00002;
                currentWidth=ramaCityTile.zw;aspect=vec2(1.);
            }
            p=radial*depth+tangent*(box.x*currentWidth.x*aspect.x)+vec3(0.,center.y+box.y*currentWidth.y*aspect.y,0.);
            vec3 localNormal=tier!=3||!occupied||axis==2?n:
                normalize(vec3(n.x/(width.x*aspect.x),n.y/(width.y*aspect.y),-1./(2.*towerHeight*(upper-lower))));
            normal=tangent*localNormal.x+vec3(0.,localNormal.y,0.)+radial*localNormal.z;
            // Keep every complete footprint within its circular district and island.
            float arc=ramaSeaArc(p,r);
            bool fits=length(abs(center)+ramaCityTile.zw*.5)<=cityRadius&&
                ramaIslandDistance(vec2(arc,p.y),r)<=0.;
            if(form!=0&&tier!=0)p=vec3(0.);
            if(!fits||(!occupied&&(tier!=0||
                (emptyHeight<=r*.0000001&&(axis!=2||signFace>0.)))))p=vec3(0.);
            ramaPart=1;
        }
        else{
            // South bowl: a 5 km central cone and six 2 km cones at half radius.
            int spikeVertex=index-columns*rings*36-3*65*16*6-256*16*6-256*2*6-
                3*int(ramaCityGrid.x)*int(ramaCityGrid.y)*4*36;
            int spike=spikeVertex/(64*16*6+64*3),local=spikeVertex%(64*16*6+64*3);
            float ringAngle=float(spike-1)*1.04719755120;
            float ringRadius=ramaSpikeRingRadius(float(spike),r);
            vec2 center=vec2(cos(ringAngle),sin(ringAngle))*ringRadius;
            float baseRadius=ramaSpikeBaseRadius(float(spike),r);
            float baseY=ramaSouthBaseY(ringRadius,r,ramaHull.y);
            vec3 tip=vec3(center.x,baseY+ramaSpikeLength(float(spike)),center.y);
            bool cap=local>=64*16*6;
            int segment=cap?(local-64*16*6)/3:(local/6)%64;
            vec2 uv=cap?vec2(float((local-64*16*6)%3==2?1:0),0.):corners[local%6];
            float angle=(float(segment)+uv.x)/64.*6.28318530718;
            vec2 radial=vec2(cos(angle),sin(angle));
            vec2 baseXZ=center+radial*baseRadius;
            vec3 basePoint=vec3(baseXZ.x,ramaSouthBaseY(length(baseXZ),r,ramaHull.y)-r*.001,baseXZ.y);
            if(cap){
                p=(local-64*16*6)%3==0?vec3(center.x,baseY-r*.001,center.y):basePoint;
                normal=vec3(0.,-1.,0.);
            }else{
                float along=(float((local/6)/64)+uv.y)/16.;
                p=mix(basePoint,tip,along);
                vec2 tangent=vec2(-radial.y,radial.x)*baseRadius;
                float bowlSlope=dot(baseXZ,tangent)/sqrt(max(.000001,r*r-dot(baseXZ,baseXZ)));
                normal=normalize(cross(vec3(tangent.x,bowlSlope,tangent.y),tip-basePoint));
            }
            ramaPart=6;
        }
        capFace=0;capUV=vec2(0.);meshUV=vec2(0.);
    }
    mat3 orientation=rotateZ(rotation.z-.28)*rotateY(rotation.y+.35)*rotateX(rotation.x+.30);
    world=orientation*(p*objectSize)+position;
    materialPosition=p;
    surfaceNormal=orientation*normal;
    vec3 offset=world-cameraEye;
    float depth=-dot(offset,cameraBack);
    vec2 aspect=vec2(min(resolution.x,resolution.y))/resolution;
    vec2 view=vec2(dot(offset,cameraRight),dot(offset,cameraUp));
    float clipZ=(100.+cameraNear)/(100.-cameraNear)*depth-200.*cameraNear/(100.-cameraNear);
    gl_Position=vec4(view*aspect*cameraFocalScale,clipZ,depth);
}`,
    fragment: `#version 300 es
precision highp float;
precision highp int;
in vec2 meshUV;
in vec2 buildingUV;
in vec3 world;
in vec3 surfaceNormal;
in vec3 materialPosition;
in vec2 capUV;
flat in int capFace;
flat in int ramaPart;
flat in int buildingOccupied;
flat in int buildingForm,buildingTriangleFace;
uniform float time,flow,surfaceRoughness,reflectivity,chromeWhiteness;
uniform float radius,height,ramaReflectivity,ramaLight,ramaDiffusion,ramaAlleyGlow,ramaEdgeGlow,ramaSpikeGlow;
uniform float ramaHazeExtinction,ramaAirDiffusion,ramaCloudSparsity,ramaCloudOpacity;
uniform vec3 ramaRayleigh;
uniform highp sampler3D ramaCloudNoise;
uniform vec2 ramaHull,ramaGrid;
uniform bool ramaReferenceGrid;
uniform vec4 ramaGeometry;
uniform vec3 rotation;
uniform vec2 grid;
uniform int style;
${starsSource}
layout(location=0) out vec4 color;
layout(location=1) out vec4 occupied;
vec3 spectrumColor(float t){return .5+.5*cos(6.2831853*(t+vec3(0.,.33,.67)));}
float metalHash(vec3 p){return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453);}
float metalNoise(vec3 p){
    vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
    return mix(mix(mix(metalHash(i),metalHash(i+vec3(1,0,0)),f.x),
                   mix(metalHash(i+vec3(0,1,0)),metalHash(i+vec3(1,1,0)),f.x),f.y),
               mix(mix(metalHash(i+vec3(0,0,1)),metalHash(i+vec3(1,0,1)),f.x),
                   mix(metalHash(i+vec3(0,1,1)),metalHash(i+vec3(1,1,1)),f.x),f.y),f.z);
}
// Adapted from Slowness's Seascape/TDM wave model. CC BY-NC-SA 3.0.
// See THIRD_PARTY_NOTICES.md for attribution, source and adaptation details.
float ramaOceanOctave(vec2 uv,float choppy){
    uv+=(metalNoise(vec3(uv,0.))*2.-1.)*.15;
    vec2 waves=1.-abs(sin(uv)),swell=abs(cos(uv));
    waves=mix(waves,swell,waves);
    return pow(max(0.,1.-pow(waves.x*waves.y,.65)),choppy);
}
float ramaOceanHeight(vec3 p,float footprint){
    // Cartesian sampling wraps seamlessly around the cylinder. One wave unit
    // represents 120 m, while height retains a 30 m unit: long, low swells.
    vec2 uv=vec2(p.x+p.y*.31,p.z+p.y*.87)*(10000./120.);uv.x*=.75;
    float frequency=.16,amplitude=.10,choppy=1.,height=0.;
    float clock=1.+time*.25;
    const mat2 octave=mat2(1.6,1.2,-1.2,1.6);
    for(int i=0;i<3;i++){
        float filtered=1.-smoothstep(.35,1.4,footprint*frequency);
        height+=(ramaOceanOctave((uv+clock)*frequency,choppy)+
                 ramaOceanOctave((uv-clock)*frequency,choppy))*amplitude*filtered;
        uv=octave*uv;frequency*=1.9;footprint*=2.;amplitude*=.12;
        choppy=mix(choppy,1.,.2);
    }
    return (height-.14)*30.;
}
vec3 roughMetalNormal(vec3 n){
    // Object-space texture follows the metal as it spins; surface gradients turn
    // it into shallow bump shading without changing the silhouette or dimensions.
    float detail=1.-smoothstep(.025,.09,length(fwidth(materialPosition)));
    float bump=(metalNoise(materialPosition*24.)+.35*metalNoise(materialPosition*57.))*
        surfaceRoughness*.018*detail;
    vec3 dx=dFdx(world),dy=dFdy(world);
    vec3 a=cross(dy,n),b=cross(n,dx);
    float determinant=dot(dx,a);
    vec3 gradient=(a*dFdx(bump)+b*dFdy(bump))/max(abs(determinant),.0000001);
    return normalize(n-sign(determinant)*gradient);
}
// A local studio environment for metallic shading; no external textures needed.
vec3 studio(vec3 r){
    vec3 c=mix(vec3(.018,.025,.045),vec3(.24,.30,.40),smoothstep(-.65,.8,r.y));
    c+=vec3(.85,.94,1.)*pow(max(0.,dot(r,normalize(vec3(-.7,.5,1.)))),38.);
    c+=vec3(.35,.55,.95)*pow(max(0.,dot(r,normalize(vec3(.9,.15,.4)))),18.);
    c+=vec3(1.,.80,.58)*pow(max(0.,dot(r,normalize(vec3(-.3,-.8,-.4)))),28.);
    float strip=exp(-pow((r.x+.28)/.09,2.))*smoothstep(-.45,.4,r.y);
    return c+vec3(.8,.9,1.)*strip;
}
mat3 ramaRotateX(float a){float c=cos(a),s=sin(a);return mat3(1,0,0,0,c,s,0,-s,c);}
mat3 ramaRotateY(float a){float c=cos(a),s=sin(a);return mat3(c,0,-s,0,1,0,s,0,c);}
mat3 ramaRotateZ(float a){float c=cos(a),s=sin(a);return mat3(c,s,0,-s,c,0,0,0,1);}
${ramaLightCurveSource}
${ramaSeaSource}
float ramaReflectedLight(vec3 p,vec3 ray,float r,float barrelHalf,float lampRadius,float diffusion){
    // Intersect the reflected ray with the capsule carrying the light paths.
    // Testing its three meridians gives curved highlights without polyline seams.
    float shellRadius=ramaLightSurfaceRadius(r,lampRadius),best=1.e20;
    float a=dot(ray.xz,ray.xz),b=dot(p.xz,ray.xz);
    float discriminant=b*b-a*(dot(p.xz,p.xz)-shellRadius*shellRadius);
    if(a>.000001&&discriminant>=0.){
        float t=(-b+sqrt(discriminant))/a;
        if(t>.000001&&abs(p.y+t*ray.y)<=barrelHalf)best=t;
    }
    for(int end=0;end<2;end++){
        float side=end==0?-1.:1.;
        vec3 offset=p-vec3(0.,side*barrelHalf,0.);
        float sb=dot(offset,ray),sd=sb*sb-dot(offset,offset)+shellRadius*shellRadius;
        if(sd>=0.){
            float t=-sb+sqrt(sd);
            if(t>.000001&&side*(p.y+t*ray.y)>=barrelHalf)best=min(best,t);
        }
    }
    vec3 hit=p+ray*min(best,1.e10);
    if(ramaWaterAt(hit,r))return 0.;
    float result=0.;
    float reflectionWidth=lampRadius+diffusion*r*.08;
    float reflectionEnergy=lampRadius/reflectionWidth;
    for(int source=0;source<3;source++){
        float angle=float(source)*2.09439510239;
        vec2 radial=vec2(cos(angle),sin(angle)),tangent=vec2(-sin(angle),cos(angle));
        float distanceToPath=abs(dot(hit.xz,tangent));
        float aa=max(fwidth(distanceToPath),r*.00001);
        if(best<1.e19&&dot(hit.xz,radial)>=-lampRadius)
            result+=(1.-smoothstep(reflectionWidth-aa,reflectionWidth+aa,distanceToPath))*reflectionEnergy;
    }
    return result;
}
vec3 ramaReferenceEmission(){
    if(!ramaReferenceGrid||(ramaPart!=0&&ramaPart!=3))return vec3(0.);
    // Same three-sector column distribution as the actual building footprints.
    int columns=int(ramaGrid.x),base=columns/3,extra=columns%3;
    int first=base+(extra>0?1:0),second=base+(extra>1?1:0);
    int sector=int(min(floor(meshUV.x*3.),2.));
    int start=sector==0?0:sector==1?first:first+second;
    int count=sector==0?first:sector==1?second:base;
    vec2 cell=vec2(float(start)+(meshUV.x*3.-float(sector))*float(count),meshUV.y*ramaGrid.y);
    vec2 footprint=max(fwidth(cell),vec2(.0001));
    vec2 distanceToLine=abs(fract(cell+.5)-.5)/footprint;
    // Pixel-integrated lines and a soft, faint halo. Fade unresolved converging
    // meridians at the poles rather than painting a solid green cap.
    vec2 resolve=1.-smoothstep(vec2(.4),vec2(1.5),footprint);
    vec2 core=(1.-smoothstep(vec2(.35),vec2(1.1),distanceToLine))*resolve;
    vec2 halo=exp(-distanceToLine*distanceToLine*.22)*resolve;
    return vec3(.012,.17,.035)*max(core.x,core.y)+vec3(.002,.025,.006)*max(halo.x,halo.y);
}
vec3 ramaAlleyEmission(){
    if(ramaAlleyGlow<=0.||(ramaPart!=0&&ramaPart!=3))return vec3(0.);
    // Match the block sector boundaries and physical gap width. Continue the
    // floor grid over the bowls by meridian arc length, like the reference grid.
    int columns=int(ramaGrid.x),base=columns/3,extra=columns%3;
    int sector=int(min(floor(meshUV.x*3.),2.));
    int count=base+(sector<extra?1:0);
    float column=(meshUV.x*3.-float(sector))*float(count);
    float angularDistance=abs(fract(column+.5)-.5)*2.09439510239/float(count);
    float across=length(materialPosition.xz)*sin(angularDistance);
    float along=abs(fract(meshUV.y*ramaGrid.y+.5)-.5)*2.*ramaHull.y/ramaGrid.y;
    float distanceToAlley=min(across,along);
    float aa=max(fwidth(distanceToAlley),ramaHull.x*.00001);
    float coverage=1.-smoothstep(ramaGeometry.x*.5-aa,ramaGeometry.x*.5+aa,distanceToAlley);
    return vec3(.08,.28,1.)*ramaAlleyGlow*coverage;
}
vec3 ramaBuildingEdgeEmission(){
    if(ramaPart!=1||buildingOccupied==0||ramaEdgeGlow<=0.)return vec3(0.);
    // Quad coordinates mark actual box edges, never the triangle diagonals.
    if(buildingTriangleFace!=0){
        vec3 barycentric=vec3(buildingUV,1.-buildingUV.x-buildingUV.y);
        vec3 footprint=max(fwidth(barycentric),vec3(.00001));
        vec3 distanceToEdge=barycentric/footprint;
        vec3 resolve=1.-smoothstep(vec3(.25),vec3(1.),footprint);
        vec3 core=(1.-smoothstep(vec3(.3),vec3(1.1),distanceToEdge))*resolve;
        vec3 halo=exp(-distanceToEdge*distanceToEdge*.2)*resolve;
        return vec3(ramaEdgeGlow)*(max(core.x,max(core.y,core.z))+.18*max(halo.x,max(halo.y,halo.z)));
    }
    vec2 footprint=max(fwidth(buildingUV),vec2(.00001));
    vec2 distanceToEdge=min(buildingUV,1.-buildingUV)/footprint;
    vec2 resolve=1.-smoothstep(vec2(.25),vec2(1.),footprint);
    vec2 core=(1.-smoothstep(vec2(.3),vec2(1.1),distanceToEdge))*resolve;
    vec2 halo=exp(-distanceToEdge*distanceToEdge*.2)*resolve;
    return vec3(ramaEdgeGlow)*(max(core.x,core.y)+.18*max(halo.x,halo.y));
}
vec3 ramaInterior(){
    vec3 tint=vec3(1.,.94,.83);
    bool water=ramaPart==0&&ramaWaterAt(materialPosition,ramaHull.x);
    if(ramaPart==2){
        if(ramaWaterAt(materialPosition,ramaHull.x))discard;
        return tint*4.*ramaLight;
    }
    mat3 orientation=ramaRotateZ(rotation.z-.28)*ramaRotateY(rotation.y+.35)*ramaRotateX(rotation.x+.30);
    vec3 p=materialPosition;
    vec3 n=normalize(transpose(orientation)*surfaceNormal);
    vec3 v=normalize(transpose(orientation)*(cameraEye-world));
    if(buildingForm!=0&&ramaPart==1)n=normalize(cross(dFdx(world),dFdy(world)));
    if(buildingForm!=0&&ramaPart==1)n=normalize(transpose(orientation)*n);
    if(dot(n,v)<0.)n=-n;
    float waterHeight=0.;
    if(water){
        vec3 tangent=normalize(vec3(-p.z,0.,p.x));
        float footprint=max(length(dFdx(p)),length(dFdy(p)))*10000./120.;
        float epsilon=max(2.,footprint*120.*.6);
        waterHeight=ramaOceanHeight(p,footprint);
        float across=(ramaOceanHeight(p+tangent*(epsilon/10000.),footprint)-waterHeight)/epsilon;
        float along=(ramaOceanHeight(p+vec3(0.,epsilon/10000.,0.),footprint)-waterHeight)/epsilon;
        n=normalize(n-tangent*across-vec3(0.,along,0.));
    }
    float diffusion=water?.06:ramaPart==6?.28:ramaPart==1?0.:ramaDiffusion;
    float diffuse=0.,specular=0.;
    float r=ramaHull.x,halfLength=ramaHull.y;
    float lampRadius=min(r*.006,ramaGeometry.x*.28);
    vec3 ray=reflect(-v,n);
    float reflection=ramaReflectedLight(p,ray,r,halfLength,lampRadius,diffusion);
    float totalLength=2.*halfLength+3.14159265359*(ramaLightSurfaceRadius(r,lampRadius));
    for(int source=0;source<3;source++){
        for(int piece=0;piece<3;piece++){
            float pieceLength=piece==1?2.*halfLength:1.57079632679*(ramaLightSurfaceRadius(r,lampRadius));
            for(int i=0;i<8;i++){
                vec3 light=ramaLightCenter(source,piece,(float(i)+.5)/8.,r,halfLength,lampRadius);
                if(ramaWaterAt(light,r))continue;
                vec3 delta=light-p;float distance2=max(dot(delta,delta),r*r*.002);
                vec3 l=normalize(delta);
                float attenuation=r*r/distance2*pieceLength/(totalLength*24.);
                diffuse+=max(0.,dot(n,l))*attenuation;
                specular+=pow(max(0.,dot(n,normalize(l+v))),mix(96.,4.,diffusion))*attenuation;
            }
        }
    }
    if(water){
        float fresnel=.02+.98*pow(1.-max(dot(n,v),0.),5.);
        vec3 deep=(vec3(.008,.065,.085)+vec3(.004,.018,.016)*max(0.,waterHeight/30.+.16))*diffuse;
        vec3 reflected=tint*(specular*.65+reflection*3.);
        return (deep+reflected*mix(.25,1.,fresnel))*ramaLight;
    }
    if(ramaPart==6){
        // Independent satin cobalt finish and blue rim-weighted emission.
        float grain=.85+.15*metalNoise(p*80.);
        float edge=pow(1.-max(0.,dot(n,v)),2.);
        vec3 cobalt=vec3(.012,.035,.085)*diffuse*grain+
            vec3(.12,.25,.45)*(specular*.28+reflection*.45);
        return cobalt*ramaLight+vec3(.025,.18,1.)*ramaSpikeGlow*(.22+.78*edge)*grain;
    }
    float base=ramaPart==1?.5:ramaPart>=4?.25:.12;
    vec3 matte=tint*base*diffuse;
    vec3 metal=tint*(base*.15*diffuse+specular*.7+reflection*3.);
    // The hull material has its own diffuse/reflective response; block reflectance
    // remains independent and its highlights are unaffected by surface diffusion.
    float materialReflectance=ramaPart==1?ramaReflectivity:.85*(1.-diffusion);
    return mix(matte,metal,materialReflectance)*ramaLight+ramaReferenceEmission()+ramaAlleyEmission()+ramaBuildingEdgeEmission();
}
float ramaRayleighPhase(float cosine){return 3.*(1.+cosine*cosine)/(16.*3.14159265359);}
vec3 ramaAirExtinction(){return vec3(ramaHazeExtinction)+ramaRayleigh;}
vec3 ramaAirSource(vec3 point,vec3 ray){
    vec3 extinction=ramaAirExtinction(),molecular=vec3(0.);
    float illumination=0.;
    float r=ramaHull.x,barrelHalf=ramaHull.y;
    float lampRadius=min(r*.006,ramaGeometry.x*.28);
    for(int source=0;source<3;source++){
        float angle=float(source)*2.09439510239;
        vec2 radial=vec2(cos(angle),sin(angle));
        int piece=point.y < -barrelHalf?0:point.y > barrelHalf?2:1;
        float t;
        if(piece==1)t=clamp((point.y+barrelHalf)/(2.*barrelHalf),0.,1.);
        else{
            float side=piece==0?-1.:1.;
            float latitude=atan(max(0.,side*point.y-barrelHalf),max(.000001,dot(point.xz,radial)));
            t=latitude/1.57079632679;if(piece==0)t=1.-t;
        }
        vec3 sourcePoint=ramaLightCenter(source,piece,t,r,barrelHalf,lampRadius);
        if(ramaWaterAt(sourcePoint,r))continue;
        vec3 toLight=sourcePoint-point;
        float distance2=max(dot(toLight,toLight),.000001);
        float cosine=dot(ray,toLight*inversesqrt(distance2));
        float angular=mix(.18+.82*pow(max(0.,cosine),8.),1.,ramaAirDiffusion);
        float spread=mix(.002,.15,ramaAirDiffusion)*r*r;
        illumination+=angular*r*r/(distance2+spread)/3.;
        // Fixed finite-source softening, independent of the artistic haze spread.
        // Include attenuation between the local lamp and the scattering point.
        vec3 incident=vec3(1.,.94,.83)*exp(-extinction*sqrt(distance2));
        molecular+=incident*(r*r/(distance2+.002*r*r)/3.)*
            (12.56637061436*ramaRayleighPhase(cosine));
    }
    vec3 haze=vec3(.70,.79,.88)*illumination*(.25+.75*ramaAirDiffusion)*ramaHazeExtinction;
    return (haze+molecular*ramaRayleigh)*ramaLight;
}
vec3 ramaAtmosphere(vec3 surfaceRadiance){
    vec3 extinction=ramaAirExtinction();
    if(max(extinction.r,max(extinction.g,extinction.b))<=0.)return surfaceRadiance;
    mat3 orientation=ramaRotateZ(rotation.z-.28)*ramaRotateY(rotation.y+.35)*ramaRotateX(rotation.x+.30);
    vec3 eye=materialPosition+transpose(orientation)*(cameraEye-world);
    vec3 delta=materialPosition-eye;
    float distanceThroughAir=length(delta);
    if(distanceThroughAir<.000001)return surfaceRadiance;
    vec3 ray=delta/distanceThroughAir;
    float stepLength=distanceThroughAir/6.;
    vec3 stepTransmission=exp(-extinction*stepLength);
    vec3 transmission=vec3(1.),scattered=vec3(0.);
    // Six fixed midpoint samples; RGB Beer-Lambert extinction is also used on
    // emissive geometry, sea, and buildings. Molecular phase is not haze diffusion.
    for(int sampleIndex=0;sampleIndex<6;sampleIndex++){
        vec3 point=eye+ray*((float(sampleIndex)+.5)*stepLength);
        vec3 sourceRadiance=ramaAirSource(point,ray)/max(extinction,vec3(.000001));
        scattered+=transmission*(1.-stepTransmission)*sourceRadiance;
        transmission*=stepTransmission;
    }
    return surfaceRadiance*transmission+scattered;
}
// Ray interval of the convex inner capsule, including both hemispherical ends.
vec2 ramaCloudCapsuleRange(vec3 eye,vec3 ray,float r,float halfLength){
    vec2 hits=vec2(1.e20,-1.e20);
    float a=dot(ray.xz,ray.xz),b=dot(eye.xz,ray.xz);
    float discriminant=b*b-a*(dot(eye.xz,eye.xz)-r*r);
    if(a>.000001&&discriminant>=0.){
        for(int rootIndex=0;rootIndex<2;rootIndex++){
            float t=(-b+(rootIndex==0?-1.:1.)*sqrt(discriminant))/a;
            if(abs(eye.y+t*ray.y)<=halfLength){hits.x=min(hits.x,t);hits.y=max(hits.y,t);}
        }
    }
    for(int endIndex=0;endIndex<2;endIndex++){
        float side=endIndex==0?-1.:1.;
        vec3 offset=eye-vec3(0.,side*halfLength,0.);
        float sb=dot(offset,ray),sd=sb*sb-dot(offset,offset)+r*r;
        if(sd>=0.)for(int rootIndex=0;rootIndex<2;rootIndex++){
            float t=-sb+(rootIndex==0?-1.:1.)*sqrt(sd);
            if(side*(eye.y+t*ray.y)>=halfLength){hits.x=min(hits.x,t);hits.y=max(hits.y,t);}
        }
    }
    return hits;
}
float ramaCloudNoiseValue(vec3 point,float scale,float footprint,vec3 offset){
    float lod=max(0.,log2(max(1.,footprint*scale*64.)));
    return textureLod(ramaCloudNoise,point*scale+offset,lod).r;
}
float ramaCloudDensity(vec3 point,float footprint,float r,float halfLength){
    vec3 axis=vec3(0.,clamp(point.y,-halfLength,halfLength),0.);
    float relativeHeight=(length(point-axis)/r-.78)/.04;
    float envelope=smoothstep(0.,.22,relativeHeight)*(1.-smoothstep(.65,1.,relativeHeight));
    float broad=ramaCloudNoiseValue(point,.06/r,footprint,vec3(.19,.31,.47));
    float billows=ramaCloudNoiseValue(point,.19/r,footprint,vec3(.61,.17,.83));
    float detail=ramaCloudNoiseValue(point,.53/r,footprint,vec3(.43,.71,.29));
    float shape=broad*.58+billows*.29+detail*.13;
    float threshold=mix(.26,.68,ramaCloudSparsity);
    return smoothstep(threshold,threshold+.16,shape)*envelope;
}
float ramaCloudIllumination(vec3 point,float r,float halfLength,float lampRadius){
    float illumination=0.;
    for(int source=0;source<3;source++){
        vec2 radial=vec2(cos(float(source)*2.09439510239),sin(float(source)*2.09439510239));
        int piece=point.y < -halfLength?0:point.y > halfLength?2:1;
        float t;
        if(piece==1)t=clamp((point.y+halfLength)/(2.*halfLength),0.,1.);
        else{
            float side=piece==0?-1.:1.;
            t=atan(max(0.,side*point.y-halfLength),max(.000001,dot(point.xz,radial)))/1.57079632679;
            if(piece==0)t=1.-t;
        }
        vec3 light=ramaLightCenter(source,piece,t,r,halfLength,lampRadius);
        if(ramaWaterAt(light,r))continue;
        vec3 delta=light-point;
        illumination+=r*r/(dot(delta,delta)+r*r*.025)/3.;
    }
    return illumination;
}
vec3 ramaCloudLayer(vec3 background){
    if(ramaCloudOpacity<=0.||ramaCloudSparsity>=1.)return background;
    mat3 orientation=ramaRotateZ(rotation.z-.28)*ramaRotateY(rotation.y+.35)*ramaRotateX(rotation.x+.30);
    vec3 eye=materialPosition+transpose(orientation)*(cameraEye-world);
    vec3 delta=materialPosition-eye;float maxDistance=length(delta);
    if(maxDistance<.000001)return background;
    vec3 ray=delta/maxDistance;
    float footprint=max(length(dFdx(ray)),length(dFdy(ray)));
    float r=ramaHull.x,halfLength=ramaHull.y;
    // One cloud shell, 1.8–2.2 km above the floor, following the bowl curvature.
    vec2 outer=ramaCloudCapsuleRange(eye,ray,r*.82,halfLength);
    vec2 inner=ramaCloudCapsuleRange(eye,ray,r*.78,halfLength);
    float begin=max(0.,outer.x),finish=min(maxDistance,outer.y);
    if(begin>=finish)return background;
    float lampRadius=min(r*.006,ramaGeometry.x*.28),transmission=1.;vec3 clouds=vec3(0.);
    // A ray can cross the same layer twice from below it. Clip both intervals to
    // visible geometry so nearer buildings correctly occlude the clouds.
    for(int bandIndex=0;bandIndex<2;bandIndex++){
        float start=begin,endDistance=finish;
        if(inner.x<=inner.y){
            if(bandIndex==0)endDistance=min(finish,inner.x);
            else start=max(begin,inner.y);
        }else if(bandIndex==1)break;
        if(start>=endDistance)continue;
        float stepLength=(endDistance-start)/6.;
        for(int stepIndex=0;stepIndex<6;stepIndex++){
            float distanceAlongRay=start+(float(stepIndex)+.5)*stepLength;
            vec3 point=eye+ray*distanceAlongRay;
            float density=ramaCloudDensity(point,max(stepLength*.15,distanceAlongRay*footprint),r,halfLength);
            if(density>.001){
                float opacity=1.-exp(-density*stepLength*80.*ramaCloudOpacity/r);
                float illumination=ramaCloudIllumination(point,r,halfLength,lampRadius);
                vec3 axis=vec3(0.,clamp(point.y,-halfLength,halfLength),0.);
                float heightLight=clamp((length(point-axis)/r-.78)/.04,0.,1.);
                vec3 light=vec3(.82,.86,.91)*illumination*ramaLight*.34*(.6+.4*heightLight);
                vec3 extinction=ramaAirExtinction();
                vec3 airTransmission=exp(-extinction*distanceAlongRay);
                // One midpoint for cloud-to-eye in-scattering, with the same RGB
                // extinction and phase as the six-sample surface atmosphere.
                vec3 air=ramaAirSource(eye+ray*(distanceAlongRay*.5),ray)/max(extinction,vec3(.000001));
                light=air*(1.-airTransmission)+light*airTransmission;
                clouds+=transmission*opacity*light;transmission*=1.-opacity;
                if(transmission<.02)break;
            }
        }
        if(transmission<.02)break;
    }
    return clouds+transmission*background;
}
void main(){
    occupied=vec4(0.);
    if(style==9){
        // Hide emitter backfaces when an extreme camera offset enters a tube.
        if(cameraInside&&ramaPart==2&&!gl_FrontFacing)discard;
        occupied=vec4(1.);
        if(cameraInside){color=vec4(ramaCloudLayer(ramaAtmosphere(ramaInterior())),1.);return;}
        // Mirror exterior is independent of interior block reflectance.
        vec3 n=normalize(surfaceNormal),v=normalize(cameraEye-world);
        vec3 reflected=reflect(-v,n);
        color=vec4(starsEnabled?starLightFiltered(world,reflected,0.,0.):studio(reflected),1.);return;
    }
    if(style==8||(cameraInside&&style!=0&&style!=6)){
        // A true opaque black surface. The outer halo comes from its screen mask,
        // never Fresnel shading, studio lights, stars, or an emissive surface rim.
        color=vec4(0.,0.,0.,1.);occupied=vec4(1.);return;
    }
    float capRadius=length(capUV);
    float capAngle=0.;
    if(capFace==1&&capRadius>.00001)capAngle=fract(atan(capUV.y,capUV.x)/6.28318530718+1.);
    vec2 shadingUV=meshUV;
    if(capFace==1){
        shadingUV=vec2(capAngle,mix(.25*(1.-capRadius),1.-.25*(1.-capRadius),meshUV.y));
    }
    vec3 n=normalize(surfaceNormal)*(gl_FrontFacing?1.:-1.);
    float rough=style==7?surfaceRoughness:0.;
    if(style==7&&surfaceRoughness>0.)n=roughMetalNormal(n);
    vec3 v=normalize(cameraEye-world);
    vec3 l=normalize(vec3(-.6,.9,1.2));
    float diffuse=max(0.,dot(n,l));
    float fresnel=pow(1.-max(0.,dot(n,v)),3.);
    float specular=pow(max(0.,dot(n,normalize(l+v))),mix(64.,14.,rough));
    float phase=time*flow;
    if((style>=1&&style<=3)||style==7){
        occupied=vec4(1.);
        vec3 reflected=reflect(-v,n);
        vec3 environment=starsEnabled?vec3(.025,.035,.055)+starLightFiltered(world,reflected,rough*.004,0.):studio(reflected);
        if(!starsEnabled&&rough>0.){
            vec3 tangent=normalize(cross(reflected,abs(reflected.y)<.95?vec3(0,1,0):vec3(1,0,0)));
            vec3 bitangent=cross(reflected,tangent);
            float spread=rough*.16;
            environment=environment*.4+.15*(studio(normalize(reflected+tangent*spread))+
                studio(normalize(reflected-tangent*spread))+studio(normalize(reflected+bitangent*spread))+
                studio(normalize(reflected-bitangent*spread)));
        }
        vec3 c;
        if(style==1||style==7){
            // Polished silver: broad dark reflections and crisp studio highlights.
            vec3 reflection=environment*(.65+.35*fresnel)+vec3(specular*(starsEnabled?.08:.7));
            vec3 matte=vec3(.055,.06,.07)*(.3+.7*diffuse);
            vec3 metal=mix(matte,reflection,reflectivity);
            vec3 white=vec3(.85+.15*diffuse);
            c=mix(metal,white,chromeWhiteness);
        }else if(style==2){
            // Thin-film color shifts with viewing angle and a flowing surface phase.
            float film=dot(n,v)*1.3+shadingUV.y*.28+phase*.12;
            vec3 iridescence=spectrumColor(film);
            c=iridescence*(.22+diffuse*.68)+environment*(starsEnabled?.55:.24);
            c+=spectrumColor(film+.2)*fresnel*.65+vec3(specular*.65);
        }else if(style==3){
            // Warm porcelain with diffuse form shading and a soft glazed highlight.
            float softSpec=pow(max(0.,dot(n,normalize(l+v))),20.);
            c=vec3(.88,.83,.72)*(.12+.73*diffuse)+vec3(.12,.20,.29)*(1.-diffuse)*.22;
            c+=vec3(1.,.95,.85)*softSpec*.32+vec3(.15)*fresnel;
            if(starsEnabled)c+=environment*.22;
        }
        // Back-facing shell surfaces stay darker than the exterior.
        color=vec4(c*(gl_FrontFacing?1.:.30),1.);
        return;
    }
    vec2 cell=vec2(meshUV.x*grid.x,meshUV.y*grid.y-time*flow*1.4);
    if(capFace==1)cell=vec2(capAngle*grid.x,capRadius*grid.y*.5-phase*1.4);
    vec2 footprint=max(fwidth(cell),vec2(.0001));
    vec2 distanceToWire=abs(fract(cell+.5)-.5)/footprint;
    vec2 lines=1.-smoothstep(vec2(.45),vec2(1.35),distanceToWire);
    // Fade unresolved grids at grazing angles to avoid solid bright moire bands.
    lines*=1.-smoothstep(vec2(.35),vec2(1.5),footprint);
    float wire=max(lines.x,lines.y);
    float endDistance=min(meshUV.y,1.-meshUV.y)/max(fwidth(meshUV.y),.00001);
    float rim=1.-smoothstep(.65,1.7,endDistance);
    if(capFace==1){
        // Polar grid closes the ends with spokes and rings, without a bright pole.
        wire=max(lines.x*smoothstep(.025,.08,capRadius),lines.y);
        float edgeDistance=(1.-capRadius)/max(fwidth(capRadius),.00001);
        rim=1.-smoothstep(.65,1.7,edgeDistance);
    }
    wire=max(wire,rim);
    if(style==6){
        // Transparent green hologram with fine scanlines and a traveling light band.
        float scanCoord=capFace==1?capUV.y*.5+.5:meshUV.y;
        float scan=.5+.5*cos((scanCoord*180.-phase*9.)*6.2831853);
        scan=mix(.5,scan,1.-smoothstep(.35,1.,fwidth(scanCoord)*180.));
        float beam=pow(.5+.5*cos(scanCoord*6.2831853-phase*2.),16.);
        vec3 c=vec3(.035,1.,.48)*(wire*.65+scan*.10+fresnel*.18+beam*.28);
        color=vec4(c*(cameraInside||gl_FrontFacing?1.:.28),1.);
        return;
    }
    if(wire<.005)discard;
    float facing=cameraInside||gl_FrontFacing?1.:.20;
    float depth=cameraInside?1.:clamp((world.z+3.)/6.,0.,1.);
    float light=.65+.35*sin(shadingUV.y*6.2831853-time*flow*2.);
    vec3 neon=mix(vec3(.05,.62,1.),vec3(.55,.22,1.),.5+.5*sin(shadingUV.y*4.5+shadingUV.x*6.2831853));
    vec3 emission=neon*wire*facing*(.65+depth*.35)*(1.+light*.25);
    color=vec4(emission,1.);
}`
};
