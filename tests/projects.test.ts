import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ProjectStore } from '../src/server/projects';
import { createApi } from '../src/server/api';
import { ANALYSIS_VERSION, projectSchema } from '../src/shared/project';

async function fixture(t: { after(fn: () => Promise<void>): void }) {
  const directory = await mkdtemp(path.join(tmpdir(), 'rama-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return new ProjectStore(directory);
}
test('projects round trip on disk, preserve assets, keep backups and reject stale writes', async t => {
  const store = await fixture(t), first = await store.create('First'), second = await store.create('Second');
  const data = Buffer.from('test audio'), audio = await store.importAudio(first.id, '../track.mp3', 2, data);
  let current = await store.save(first.id, { ...first, audio, name: 'Edited' });
  assert.equal(current.revision, 1);
  assert.deepEqual(await readFile(path.join(store.directory(first.id), audio.file)), data);
  assert.equal(JSON.parse(await readFile(path.join(store.directory(first.id), 'project.rama.json.bak'), 'utf8')).name, 'First');
  const writes = await Promise.allSettled([store.save(first.id, { ...current, name: 'Winner A' }), store.save(first.id, { ...current, name: 'Winner B' })]);
  assert.equal(writes.filter(x => x.status === 'fulfilled').length, 1);
  const rejected = writes.find(x => x.status === 'rejected');
  assert.equal(rejected?.status === 'rejected' && rejected.reason.statusCode, 409);
  current = await store.load(first.id);
  assert.equal(current.revision, 2);
  assert.equal((await store.load(second.id)).name, 'Second');
  assert.equal((await store.list()).projects.length, 2);
  await assert.rejects(store.load('../escape'));
  await assert.rejects(store.save(first.id, { ...current, schemaVersion: 2 }));
  assert.equal((await store.load(first.id)).revision, 2);
});
test('invalid files are reported and never silently replaced with defaults', async t => {
  const store = await fixture(t), project = await store.create('Corrupt');
  const filename = path.join(store.directory(project.id), 'project.rama.json');
  await writeFile(filename, '{broken');
  await assert.rejects(store.load(project.id), /invalid or uses an unsupported version/);
  assert.equal((await store.list()).errors.length, 1);
  await assert.rejects(store.save(project.id, project));
  assert.equal(await readFile(filename, 'utf8'), '{broken');
});
test('API enforces local origin and client headers, serves audio byte ranges and analysis', async t => {
  const store = await fixture(t), app = createApi(store);
  t.after(() => app.close());
  const headers = { 'x-rama-client': '1' };
  assert.equal((await app.inject({ method: 'POST', url: '/api/projects', payload: { name: 'Blocked' } })).statusCode, 403);
  assert.equal((await app.inject({ method: 'POST', url: '/api/projects', headers: { ...headers, origin: 'https://other.example' }, payload: { name: 'Blocked' } })).statusCode, 403);
  assert.equal((await app.inject({ url: '/api/projects', headers: { host: 'evil.example' } })).statusCode, 403);
  const created = await app.inject({ method: 'POST', url: '/api/projects', headers, payload: { name: 'API project' } });
  assert.equal(created.statusCode, 201);
  const project = projectSchema.parse(created.json());
  const imported = await app.inject({ method: 'POST', url: `/api/projects/${project.id}/audio?name=track.mp3&duration=1`, headers: { ...headers, 'content-type': 'application/octet-stream' }, payload: Buffer.from('0123456789') });
  assert.equal(imported.statusCode, 200);
  const audio = imported.json();
  await store.save(project.id, { ...project, audio });
  const range = await app.inject({ url: `/api/projects/${project.id}/audio`, headers: { range: 'bytes=2-4' } });
  assert.equal(range.statusCode, 206); assert.equal(range.body, '234');
  assert.equal(range.headers['content-range'], 'bytes 2-4/10');
  assert.equal((await app.inject({ url: `/api/projects/${project.id}/audio`, headers: { range: 'bytes=-3' } })).body, '789');
  assert.equal((await app.inject({ url: `/api/projects/${project.id}/audio`, headers: { range: 'bytes=99-' } })).statusCode, 416);
  const metadata = { version: ANALYSIS_VERSION, bands: 96, fps: 32, frames: 2 };
  const url = `/api/projects/${project.id}/analysis/${audio.hash}`;
  assert.equal((await app.inject({ method: 'PUT', url, headers: { ...headers, 'content-type': 'application/octet-stream', 'x-rama-analysis': JSON.stringify(metadata) }, payload: Buffer.alloc(192, 17) })).statusCode, 204);
  const cached = await app.inject({ url });
  assert.equal(cached.statusCode, 200); assert.equal(cached.rawPayload.length, 192);
  assert.deepEqual(JSON.parse(String(cached.headers['x-rama-analysis'])), metadata);
  await writeFile(path.join(store.directory(project.id), 'cache', `${audio.hash}-${ANALYSIS_VERSION}.bin`), 'broken');
  assert.equal((await app.inject({ url })).statusCode, 404);
});
test('project schema rejects invalid active IDs, duplicate instances and bad ranges', async t => {
  const store = await fixture(t), project = await store.create('Schema');
  assert.equal(projectSchema.safeParse({ ...project, activePluginId: crypto.randomUUID() }).success, false);
  assert.equal(projectSchema.safeParse({ ...project, plugins: [project.plugins[0], project.plugins[0]] }).success, false);
  assert.equal(projectSchema.safeParse({ ...project, editor: { playbackTime: 0, clipRange: { start: 2, end: 1 } } }).success, false);
});

test('production app serves the built frontend and keeps project files behind the API', async t => {
  const { createStudioServer } = await import('../src/server/app');
  const store = await fixture(t);
  const root = path.join(store.root, 'app');
  await mkdir(path.join(root, 'dist/client/assets'), { recursive: true });
  await writeFile(path.join(root, 'dist/client/index.html'), '<title>Rama</title><script src="/assets/studio.js"></script>');
  await writeFile(path.join(root, 'dist/client/assets/studio.js'), 'export {};');
  await mkdir(path.join(root, 'dist/client/fonts'));
  const font=await readFile('public/fonts/science-gothic-bold.ttf');
  await writeFile(path.join(root,'dist/client/fonts/science-gothic-bold.ttf'),font);
  await writeFile(path.join(root,'dist/client/rama-icon.svg'),await readFile('public/rama-icon.svg')); 
  const app = await createStudioServer({ root, directory: store.root, development: false });
  t.after(() => app.close());
  const index = await app.inject({ url: '/' });
  assert.equal(index.statusCode, 200);
  assert.match(String(index.headers['content-type']), /text\/html/);
  assert.match(index.body, /Rama/);
  const fontResponse=await app.inject({url:'/fonts/science-gothic-bold.ttf'});
  assert.equal(fontResponse.statusCode,200);assert.match(String(fontResponse.headers['content-type']),/font\/ttf/);
  assert.deepEqual(fontResponse.rawPayload,font);
  const iconResponse=await app.inject({url:'/rama-icon.svg'});
  assert.equal(iconResponse.statusCode,200);assert.match(iconResponse.body,/stroke-width="5"/);
  const bundle = index.body.match(/src="([^"]+\.js)"/)![1];
  const script = await app.inject({ url: bundle });
  assert.equal(script.statusCode, 200);
  assert.match(String(script.headers['content-type']), /javascript/);
  assert.equal((await app.inject({ url: '/Derelict.mp3' })).statusCode, 404);
  assert.equal((await app.inject({ url: '/api/projects' })).statusCode, 200);
});

test('development app serves the Vite entry and assembles the renderer without opening a listener', {timeout:10000}, async t => {
  const { createStudioServer } = await import('../src/server/app');
  const store = await fixture(t);
  const app = await createStudioServer({ root: process.cwd(), directory: store.root, development: true });
  t.after(() => app.close());
  const html = await app.inject({ url: '/' });
  assert.equal(html.statusCode, 200);
  assert.match(html.body, /@vite\/client/);
  const entry = await app.inject({ url: '/src/client/main.tsx' });
  assert.equal(entry.statusCode, 200);
  assert.match(entry.body, /rama-engine/);
  const dependencies = [...entry.body.matchAll(/from "(\/node_modules\/\.vite\/deps\/[^"]+)"/g)].map(match => match[1]);
  for (const url of dependencies) assert.equal((await app.inject({ url })).statusCode, 200);
  const engine = await app.inject({ url: '/@id/__x00__rama-engine' });
  assert.equal(engine.statusCode, 200);
  assert.match(engine.body, /function initializeEngine/);
  assert.match(engine.body, /return createStudioBridge/);
  assert.doesNotMatch(engine.body, /localStorage/);
});

test('waveform API caches validated envelopes separately from FFT data and recovers from corruption', async t => {
  const { extractWaveform, WAVEFORM_VERSION } = await import('../src/shared/waveform');
  const store = await fixture(t), project = await store.create('Waveform');
  const hash = 'b'.repeat(64), app = createApi(store);
  t.after(() => app.close());
  const url = `/api/projects/${project.id}/waveform/${hash}`;
  const headers = { 'x-rama-client': '1' };
  const waveform = extractWaveform([new Float32Array([-.5, .5, -1, 1])], 22050);
  assert.equal((await app.inject({ url })).statusCode, 404);
  await store.cacheAnalysis(project.id, hash, { version: ANALYSIS_VERSION, bands: 96, frames: 1, fps: 32 }, Buffer.alloc(96, 17));
  assert.equal((await app.inject({ method: 'PUT', url, headers, payload: waveform })).statusCode, 204);
  assert.deepEqual((await app.inject({ url })).json(), waveform);
  assert.equal((await store.analysis(project.id, hash)).samples[0], 17);
  assert.equal((await store.load(project.id)).revision, 0, 'derived caches must not modify the project manifest');
  assert.equal((await app.inject({ method: 'PUT', url, headers, payload: { ...waveform, peaks: [[1, -1]] } })).statusCode, 400);
  assert.deepEqual((await app.inject({ url })).json(), waveform);
  await writeFile(path.join(store.directory(project.id), 'cache', `${hash}-${WAVEFORM_VERSION}.json`), 'broken');
  assert.equal((await app.inject({ url })).statusCode, 404);
});

test('scene colors persist on disk; legacy reads migrate without rewriting and empty scenes round trip', async t => {
  const store = await fixture(t), project = await store.create('Colors');
  const filename = path.join(store.directory(project.id), 'project.rama.json');
  const legacy = JSON.parse(await readFile(filename, 'utf8'));
  delete legacy.plugins[0].color;
  const source = JSON.stringify(legacy);
  await writeFile(filename, source);
  const migrated = await store.load(project.id);
  assert.match(migrated.plugins[0].color, /^#[a-f0-9]{6}$/);
  assert.equal(await readFile(filename, 'utf8'), source);
  const saved = await store.save(project.id, migrated);
  assert.equal(JSON.parse(await readFile(filename, 'utf8')).plugins[0].color, migrated.plugins[0].color);
  assert.equal((await store.load(project.id)).plugins[0].color, migrated.plugins[0].color);
  await store.save(project.id, { ...saved, plugins: [], cuts: [], activePluginId: null, initialSceneId: null });
  const empty = await store.load(project.id);
  assert.deepEqual(empty.plugins, []);
  assert.equal(empty.activePluginId, null);
});

test('cut timelines survive API save/load and reject dangling scene references', async t => {
  const store = await fixture(t), app = createApi(store);
  t.after(() => app.close());
  const project = await store.create('Sequence');
  const second = { ...project.plugins[0], id: crypto.randomUUID(), color: '#89a4bd', pluginId: 'spectrum' as const };
  const sequenced = { ...project, plugins: [...project.plugins, second], cuts: [{ time: 0, sceneId: project.plugins[0].id }, { time: 1.25, sceneId: second.id, transition: {type:'bloom' as const,duration:2,strength:4} }] };
  const response = await app.inject({ method: 'PUT', url: `/api/projects/${project.id}`, headers: { 'x-rama-client': '1' }, payload: sequenced });
  assert.equal(response.statusCode, 200);
  const loaded = (await app.inject({ url: `/api/projects/${project.id}` })).json();
  assert.deepEqual(loaded.cuts, sequenced.cuts);
  assert.equal(loaded.initialSceneId, project.initialSceneId);
  const before = await readFile(path.join(store.directory(project.id), 'project.rama.json'), 'utf8');
  await assert.rejects(store.save(project.id, { ...loaded, plugins: [loaded.plugins[0]] }));
  assert.equal(await readFile(path.join(store.directory(project.id), 'project.rama.json'), 'utf8'), before);
});

test('automation lanes round trip through the local API and reject out-of-range anchors without changing disk',async t=>{
  const store=await fixture(t),app=createApi(store);t.after(()=>app.close());
  const project=await store.create('Automation');
  const automation={'cyl-flow':{base:.35,points:[{id:crypto.randomUUID(),time:0,value:-1},{id:crypto.randomUUID(),time:10,value:1}]}};
  const payload={...project,plugins:[{...project.plugins[0],automation}]},url=`/api/projects/${project.id}`,headers={'x-rama-client':'1'};
  assert.equal((await app.inject({method:'PUT',url,headers,payload})).statusCode,200);
  const saved=await store.load(project.id);assert.deepEqual(saved.plugins[0].automation,automation);
  const invalid={...saved,plugins:[{...saved.plugins[0],automation:{'cyl-flow':{base:.35,points:[{id:crypto.randomUUID(),time:0,value:20}]}}}]};
  assert.equal((await app.inject({method:'PUT',url,headers,payload:invalid})).statusCode,400);
  assert.deepEqual((await store.load(project.id)).plugins[0].automation,automation);
});

test('duplicating projects copies audio/caches and the entire timeline into an independent folder',async t=>{
  const store=await fixture(t),initial=await store.create('Original');
  const audio=await store.importAudio(initial.id,'track.wav',2,Buffer.from('independent audio bytes'));
  const second={...initial.plugins[0],id:crypto.randomUUID(),name:'Interior',pluginId:'inside-rama' as const,color:'#88aabb',state:{controls:{'cyl-inside':true,'cyl-style':'9','cyl-rama-haze':.2}},automation:{'cyl-rama-haze':{base:.2,points:[{id:crypto.randomUUID(),time:0,value:.1},{id:crypto.randomUUID(),time:1,value:.4}]}}};
  const source=await store.save(initial.id,{...initial,audio,plugins:[...initial.plugins,second],cuts:[{time:0,sceneId:initial.plugins[0].id},{time:1,sceneId:second.id,transition:{type:'crossfade',duration:1}}],activePluginId:second.id,editor:{playbackTime:1.2,clipRange:{start:.1,end:1.5}}});
  const metadata={version:ANALYSIS_VERSION,bands:96,fps:32,frames:2} as const;
  await store.cacheAnalysis(source.id,audio.hash,metadata,Buffer.alloc(192,42));
  const {extractWaveform}=await import('../src/shared/waveform');
  const waveform=extractWaveform([new Float32Array(40).fill(.5)],20);await store.cacheWaveform(source.id,audio.hash,waveform);
  const filename=path.join(store.directory(source.id),'project.rama.json'),before=await readFile(filename,'utf8');
  const copies=await Promise.all([store.duplicate(source.id,source.revision),store.duplicate(source.id,source.revision)]);
  assert.deepEqual(copies.map(copy=>copy.name),['Original copy','Original copy 2']);
  const copy=copies[0];assert.notEqual(copy.id,source.id);assert.equal(copy.revision,0);
  assert.deepEqual(copy.plugins,source.plugins);assert.deepEqual(copy.cuts,source.cuts);assert.deepEqual(copy.editor,source.editor);
  assert.equal(copy.activePluginId,source.activePluginId);assert.equal(copy.initialSceneId,source.initialSceneId);
  assert.deepEqual(await readFile(path.join(store.directory(copy.id),audio.file)),Buffer.from('independent audio bytes'));
  assert.deepEqual((await store.analysis(copy.id,audio.hash)).samples,Buffer.alloc(192,42));
  assert.deepEqual(await store.waveform(copy.id,audio.hash),waveform);
  await writeFile(path.join(store.directory(copy.id),audio.file),'copy-only modification');
  assert.deepEqual(await readFile(path.join(store.directory(source.id),audio.file)),Buffer.from('independent audio bytes'));
  await store.renameProject(copy.id,'Independent copy',copy.revision);
  assert.equal(await readFile(filename,'utf8'),before);
  assert.equal((await store.list()).projects.length,3);
});

test('failed project copies clean staging files and optional caches do not prevent duplication',async t=>{
  const store=await fixture(t),project=await store.create('Missing audio');
  const audio=await store.importAudio(project.id,'track.wav',1,Buffer.from('audio'));
  const current=await store.save(project.id,{...project,audio});
  const noCache=await store.duplicate(current.id,current.revision);
  assert.deepEqual((await store.load(noCache.id)).audio,audio);
  await rm(path.join(store.directory(current.id),audio.file));
  await assert.rejects(store.duplicate(current.id,current.revision));
  const entries=await (await import('node:fs/promises')).readdir(store.root);
  assert.equal(entries.some(name=>name.startsWith('.duplicate-')),false);
  assert.equal(entries.length,2);
});

test('home-page rename and duplicate APIs validate revisions and preserve project contents',async t=>{
  const store=await fixture(t),app=createApi(store);t.after(()=>app.close());
  const project=await store.create('Home project'),url=`/api/projects/${project.id}`,headers={'x-rama-client':'1'};
  assert.equal((await app.inject({method:'POST',url:`${url}/duplicate`,payload:{revision:0}})).statusCode,403);
  assert.equal((await app.inject({method:'PATCH',url,headers,payload:{name:' ',revision:0}})).statusCode,400);
  const renamed=await app.inject({method:'PATCH',url,headers,payload:{name:' Renamed ',revision:0}});
  assert.equal(renamed.statusCode,200);assert.equal(renamed.json().name,'Renamed');assert.equal(renamed.json().revision,1);
  assert.deepEqual(renamed.json().plugins,project.plugins);
  assert.equal((await app.inject({method:'PATCH',url,headers,payload:{name:'Stale',revision:0}})).statusCode,409);
  assert.equal((await app.inject({method:'POST',url:`${url}/duplicate`,headers,payload:{revision:0}})).statusCode,409);
  const duplicated=await app.inject({method:'POST',url:`${url}/duplicate`,headers,payload:{revision:1}});
  assert.equal(duplicated.statusCode,201);assert.notEqual(duplicated.json().id,project.id);
  assert.equal(duplicated.json().name,'Renamed copy');assert.equal((await store.load(project.id)).name,'Renamed');
});

test('project deletion requires the local client and current revision and removes only its own files',async t=>{
  const store=await fixture(t),project=await store.create('Delete me'),other=await store.create('Keep me');
  const audio=await store.importAudio(project.id,'test.wav',1,Buffer.from('copied audio'));
  const saved=await store.save(project.id,{...project,audio});
  const app=createApi(store);t.after(()=>app.close());const url=`/api/projects/${project.id}`,headers={'x-rama-client':'1'};
  assert.equal((await app.inject({method:'DELETE',url,payload:{revision:saved.revision}})).statusCode,403);
  assert.equal((await app.inject({method:'DELETE',url,headers,payload:{}})).statusCode,400);
  assert.equal((await app.inject({method:'DELETE',url,headers,payload:{revision:0}})).statusCode,409);
  assert.equal((await store.load(project.id)).id,project.id);
  assert.equal((await app.inject({method:'DELETE',url,headers,payload:{revision:saved.revision}})).statusCode,204);
  await assert.rejects(readFile(path.join(store.directory(project.id),'project.rama.json')),/ENOENT/);
  await assert.rejects(readFile(path.join(store.directory(project.id),audio.file)),/ENOENT/);
  assert.equal((await store.load(other.id)).name,'Keep me');
  assert.deepEqual((await store.list()).projects.map(p=>p.id),[other.id]);
  assert.equal((await app.inject({method:'DELETE',url,headers,payload:{revision:saved.revision}})).statusCode,404);
});
