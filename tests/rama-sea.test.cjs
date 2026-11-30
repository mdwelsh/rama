'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
// Evaluate the scalar/vector sea-layout GLSL directly with a small math adapter.
// This checks the actual shoreline equations, independently of WebGL availability.
const source=fs.readFileSync(path.join(__dirname,'../src/plugins/shared/cylinder-shaders.ts'),'utf8');
const sea=source.match(/const ramaSeaSource = `([\s\S]*?)`;/)[1]
    .replace(/(?:float|bool) (\w+)\(([^)]*)\)/g,(_,name,args)=>`function ${name}(${args.replace(/(?:vec[23]|float) /g,'')})`)
    .replace(/float (\w+)=/g,'let $1=');
const context=vm.createContext({});
vm.runInContext(`const {abs,max,min,sin,cos,sqrt}=Math;const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
const vec2=(x,y)=>({x,y});const length=v=>Math.hypot(v.x,v.y);
const atan=(a,b)=>b===undefined?Math.atan(a):Math.atan2(a,b);
${sea}`,context);
const water=(angle,y)=>vm.runInContext(`ramaWaterAt({x:Math.cos(${angle}),z:Math.sin(${angle}),y:${y}},1)`,context);
const distance=(arc,y)=>vm.runInContext(`ramaIslandDistance({x:${arc},y:${y}},1)`,context);

test('Rama sea is centered and 10 km wide with a dry pointed island spanning 120 degrees',()=>{
    assert.equal(water(Math.PI,0),true);
    assert.equal(water(Math.PI,.4999),true);
    assert.equal(water(Math.PI,-.4999),true);
    assert.equal(water(Math.PI,.5001),false);
    assert.equal(water(Math.PI,-.5001),false);
    assert.equal(water(Math.PI/3,0),false);
    assert.equal(water(Math.PI/3,.17),false);
    assert.equal(water(Math.PI/3,.19),true);
    assert.ok(Math.abs(distance(Math.PI/3,0))<1e-10);
    assert.ok(Math.abs(distance(-Math.PI/3,0))<1e-10);
    assert.ok(distance(Math.PI/3+.001,0)>0);
    // Pointed ends shrink toward the tips; there are water channels on both sides.
    assert.ok(distance(Math.PI/3-.01,.1)>0);
    assert.ok(distance(0,.18)<1e-10);
    assert.equal(water(Math.PI/3,-.4),true);
});

test('Rama shoreline wraps continuously across the angular seam',()=>{
    for(const y of [0,.29,.4,.6])assert.equal(water(-Math.PI+1e-9,y),water(Math.PI-1e-9,y));
    assert.equal(water(2*Math.PI+.01,0),water(.01,0));
});


test('Island is 40% narrower with a uniform deck controlled by block height',()=>{
    const half=vm.runInContext('ramaIslandHalfWidth(0,1)',context);
    assert.ok(Math.abs(half*2-.6*.6)<1e-12);
    for(const height of [0,.1,.25,.5]){
        const radius=vm.runInContext(`ramaIslandDeckRadius(1,${height})`,context);
        assert.ok(Math.abs(radius-(1-Math.max(height,.00001)))<1e-12);
    }
    for(let i=0;i<=100;i++){
        const x=(-1+2*i/100)*Math.PI/3;
        const y=vm.runInContext(`ramaIslandHalfWidth(${x},1)`,context);
        assert.ok(Math.abs(distance(x,y))<1e-10,'deck perimeter matches sea shoreline');
    }
});

test('building coverage uses a stable, approximately uniform per-tile hash',()=>{
    const hash=source.slice(source.indexOf('uint seed=uint(block%columns)'),source.indexOf('bool hasBuilding='))
        .replace(/uint (\w+)/g,'let $1').replace(/float (\w+)/g,'let $1')
        .replace(/\b(?:uint|float)\(/g,'Number(').replace(/(\b(?:0x[\da-f]+|\d+))u\b/gi,'$1')
        .replace(/>>/g,'>>>')
        .replace('(seed^(seed>>>16))*2246822519','Math.imul((seed^(seed>>>16)),2246822519)')
        .replace('(seed^0x9e3779b9)*2246822519','Math.imul((seed^0x9e3779b9),2246822519)');
    const values=vm.runInNewContext(`const columns=128;const values=[];
        for(let block=0;block<128*80;block++){${hash};values.push(occupancy);}
        values;`);
    assert.ok(values.every(v=>v>=0&&v<1));
    assert.equal(values.filter(v=>v<0).length,0);
    assert.equal(values.filter(v=>v<1).length,values.length);
    for(const fraction of [.1,.25,.5,.75,.9])
        assert.ok(Math.abs(values.filter(v=>v<fraction).length/values.length-fraction)<.025);
});


test('football shoreline tapers continuously to pointed tips',()=>{
    for(const fraction of [0,.25,.5,.75,.95,1]){
        const x=fraction*Math.PI/3;
        const width=vm.runInContext(`ramaIslandHalfWidth(${x},1)`,context);
        assert.ok(Math.abs(width-.18*(1-fraction*fraction))<1e-12);
        assert.equal(vm.runInContext(`ramaIslandHalfWidth(${-x},1)`,context),width);
    }
    const nearTip=vm.runInContext(`ramaIslandHalfWidth(${Math.PI/3-.001},1)`,context);
    assert.ok(nearTip<.00035,'sharp taper instead of a rounded pill cap');
});

test('three circular cities remain separate and entirely on the island at every deck height',()=>{
    for(const blockHeight of [0,.1,.25,.5]){
        const deck=vm.runInContext(`ramaIslandDeckRadius(1,${blockHeight})`,context);
        const radius=vm.runInContext(`ramaCityRadius(${deck})`,context);
        const centers=[0,1,2].map(city=>vm.runInContext(`ramaCityCenter(${city},1)`,context));
        assert.equal(centers.length,3);
        assert.ok((centers[1]-centers[0])*deck>2*radius);
        for(const center of centers)for(let i=0;i<72;i++){
            const angle=i*Math.PI/36;
            const x=center+radius*Math.cos(angle)/deck,y=radius*Math.sin(angle);
            assert.ok(distance(x,y)<0,'district boundary must remain on dry deck');
        }
        for(const random of [0,.25,.5,.75,1]){
            const height=vm.runInContext(`ramaCityHeight(.1,1,${random},${deck})`,context);
            assert.ok(height>0&&height<deck,'tallest city spire stays clear of the axis');
        }
    }
});


test('unoccupied tiles rise to exactly 20% of the base block height, including zero',()=>{
    for(const meters of [0,10,1000,2500,5000]){
        const height=vm.runInContext(`ramaEmptyTileHeight(${meters}/10000.)`,context);
        assert.ok(Math.abs(height*10000-meters*.20)<1e-10);
    }
});

test('building height variation never drops below the 20% tile floor',()=>{
    for(const base of [0,.001,.1,.25,.5])for(const variation of [0,.25,.8,1])for(const random of [0,.01,.5,.99,1]){
        const height=vm.runInContext(`ramaVariedBlockHeight(${base},${variation},${random})`,context);
        assert.ok(height>=base*.2-1e-12);
        assert.ok(height<=base*(1+variation)+1e-12);
        if(variation===0)assert.equal(height,base);
    }
    assert.equal(vm.runInContext('ramaVariedBlockHeight(.5,1,0)',context),.1);
});

test('edge glow gates both mainland and city tiles by building occupancy',()=>{
    const gate=source.match(/vec3 ramaBuildingEdgeEmission\(\)\{\s*if\(([^\n]+)\)return vec3\(0\.\);/)[1];
    const suppress=values=>vm.runInNewContext(gate,values);
    for(const ramaPart of [0,1,2,3,4,5])assert.equal(suppress({ramaPart,buildingOccupied:0,ramaEdgeGlow:1}),true);
    assert.equal(suppress({ramaPart:1,buildingOccupied:1,ramaEdgeGlow:1}),false);
    assert.equal(suppress({ramaPart:1,buildingOccupied:1,ramaEdgeGlow:0}),true);
    assert.match(source,/flat out int buildingOccupied;/);
    assert.match(source,/flat in int buildingOccupied;/);
    const mainland=source.match(/buildingOccupied=(hasBuilding[^;]+);/)[1];
    const city=source.match(/buildingOccupied=(occupied[^;]+);/)[1];
    assert.equal(vm.runInNewContext(mainland,{hasBuilding:false,flushTile:false}),0);
    assert.equal(vm.runInNewContext(mainland,{hasBuilding:true,flushTile:false}),1);
    assert.equal(vm.runInNewContext(city,{occupied:false}),0);
    assert.equal(vm.runInNewContext(city,{occupied:true}),1);
});

test('calm ocean parameters bound swell height and suppress fine choppy detail',()=>{
    const ocean=source.slice(source.indexOf('float ramaOceanHeight('),source.indexOf('vec3 roughMetalNormal('));
    const initial=Number(ocean.match(/amplitude=([.\d]+)/)[1]);
    const persistence=Number(ocean.match(/amplitude\*=([.\d]+)/)[1]);
    const octaves=Number(ocean.match(/for\(int i=0;i<(\d+)/)[1]);
    const heightScale=Number(ocean.match(/return \(height-[.\d]+\)\*([.\d]+)/)[1]);
    // Each octave's pair is bounded by [0,2]; the complete height range is <7 m.
    const maximumRange=2*initial*(1-persistence**octaves)/(1-persistence)*heightScale;
    assert.ok(maximumRange<7);
    assert.equal(Number(ocean.match(/choppy=([.\d]+)/)[1]),1);
    assert.equal(octaves,3);
    assert.match(ocean,/10000\.\/120\./);
    assert.match(ocean,/clock=1\.\+time\*\.25/);
});

test('city tower heights use mainland height and variation with the same 20% floor',()=>{
    for(const base of [0,.001,.1,.25,.5])for(const variation of [0,.5,1])for(const random of [0,.5,1]){
        const deck=vm.runInContext(`ramaIslandDeckRadius(1,${base})`,context);
        const mainland=vm.runInContext(`ramaVariedBlockHeight(${base},${variation},${random})`,context);
        const city=vm.runInContext(`ramaCityHeight(${base},${variation},${random},${deck})`,context);
        assert.equal(city,Math.min(deck*.75,mainland));
        assert.ok(city>=base*.2-1e-12);
    }
});

test('south bowl spikes have specified lengths, half-radius placement and 60-degree spacing',()=>{
    const positions=[];
    for(let spike=0;spike<7;spike++){
        const ring=vm.runInContext(`ramaSpikeRingRadius(${spike},1)`,context);
        const height=vm.runInContext(`ramaSpikeLength(${spike})`,context);
        const baseY=vm.runInContext(`ramaSouthBaseY(${ring},1,1.5)`,context);
        const angle=(spike-1)*Math.PI/3;
        const point=[ring*Math.cos(angle),baseY,ring*Math.sin(angle)];positions.push(point);
        assert.equal(height*10000,spike===0?5000:2000);
        assert.equal(ring*10000,spike===0?0:5000);
        assert.ok(Math.abs(ring*ring+(baseY+1.5)**2-1)<1e-12,'mount lies on south bowl');
        assert.ok(baseY< -1.5);
    }
    assert.equal(positions[0][1],-2.5);
    for(let i=1;i<=6;i++){
        const a=positions[i],b=positions[i===6?1:i+1];
        assert.ok(Math.abs(Math.hypot(a[0]-b[0],a[2]-b[2])-.5)<1e-12);
    }
});
