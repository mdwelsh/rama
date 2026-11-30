'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../src/plugins/shared/cylinder-shaders.ts'),'utf8');
const context=vm.createContext({window:{derelictStarsSource:''}});
vm.runInContext(require('./helpers/engine.cjs').runtimeCode,context);
vm.runInContext('const {ramaTriangularBuilding}=PluginRuntime',context);
const mesh=JSON.parse(vm.runInContext('JSON.stringify(ramaTriangularBuilding)',context));

// Evaluate the actual scalar GLSL shape hash with 32-bit integer multiplication.
const hashSource=source.match(/uint ramaShapeHash\(uint seed\)\{([\s\S]*?)\n\}/)[1]
    .replace(/uint /g,'let ').replace(/(\b(?:0x[\da-f]+|\d+))u\b/gi,'$1').replace(/>>/g,'>>>')
    .replace('(seed^0x85ebca6b)*3266489917','Math.imul((seed^0x85ebca6b),3266489917)')
    .replace('value*=2246822519','value=Math.imul(value,2246822519)');
const formSource=source.match(/int ramaBuildingForm\(uint seed\)\{([\s\S]*?)\n\}/)[1]
    .replace(/float choice=/,'let choice=').replace(/float\(/g,'Number(').replace(/(\b\d+)u\b/g,'$1');
vm.runInContext(`function ramaShapeHash(seed){${hashSource}}function ramaBuildingForm(seed){${formSource}}`,context);

test('stable shape selection yields approximately 30% sloped roofs and 15% triangular footprints',()=>{
    const counts=Array.from(vm.runInContext(`(()=>{const counts=[0,0,0];
        for(let seed=0;seed<50000;seed++)counts[ramaBuildingForm(seed)]++;return counts;})()`,context));
    assert.ok(Math.abs(counts[1]/50000-.30)<.01);
    assert.ok(Math.abs(counts[2]/50000-.15)<.01);
    assert.equal(counts.reduce((a,b)=>a+b),50000);
    assert.equal(vm.runInContext('ramaBuildingForm(12345)',context),vm.runInContext('ramaBuildingForm(12345)',context));
});

test('the actual triangular-prism mesh is closed and covers exactly half a tile',()=>{
    assert.equal(mesh.vertices.length,36);assert.equal(mesh.uv.length,36);
    const edges=new Map();let faces=0;
    const key=p=>p.join(',');
    for(let i=0;i<36;i+=3){
        const points=mesh.vertices.slice(i,i+3);
        const a=points[1].map((v,k)=>v-points[0][k]),b=points[2].map((v,k)=>v-points[0][k]);
        const area=Math.hypot(a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0])/2;
        if(area<1e-10)continue;
        faces++;
        for(let j=0;j<3;j++){
            const edge=[key(points[j]),key(points[(j+1)%3])].sort().join('/');
            edges.set(edge,(edges.get(edge)??0)+1);
        }
    }
    assert.equal(faces,8);
    for(const count of edges.values())assert.equal(count,2,'each mesh edge must join two faces');
    const [a,b,c]=mesh.vertices.slice(24,27);
    const area=Math.abs((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]))/2;
    assert.equal(area,.5);
});

for(const name of ['ramaSlantRequiredHigh','ramaSlantHeight']){
    const fn=source.match(new RegExp(`float ${name}\\(([^)]*)\\)\\{([\\s\\S]*?)\\n\\}`));
    const args=fn[1].replace(/(?:float|int) /g,'');
    const body=fn[2].replace(/float (\w+)=/g,'let $1=').replace(/float\(/g,'Number(');
    vm.runInContext(`function ${name}(${args}){${body}}`,context);
}

test('slanted roof equations give a 45-degree physical slope and respect the minimum height',()=>{
    for(const width of [.02,.12,.20])for(const taper of [0,.19,.7])for(const direction of [-1,1]){
        const high=vm.runInContext(`ramaSlantRequiredHigh(${width},${taper},.01)`,context);
        const h=[-.5,.5].map(x=>vm.runInContext(`ramaSlantHeight(${x},${width},${taper},${high},${direction})`,context));
        const x=[-.5,.5].map((v,i)=>v*(width-taper*h[i]));
        assert.ok(Math.abs(Math.abs((h[1]-h[0])/(x[1]-x[0]))-1)<1e-10);
        assert.ok(Math.min(...h)>=.01-1e-12);
    }
});

test('every fitting island city cell is occupied independently of mainland coverage',()=>{
    const city=source.slice(source.indexOf('// Three circular cities'),source.indexOf('// South bowl:'));
    assert.match(city,/bool occupied=true;/);
    assert.doesNotMatch(city,/ramaBuildingCoverage/);
    assert.match(city,/buildingOccupied=occupied\?1:0;/);
});
