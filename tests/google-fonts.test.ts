import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ensureGoogleFont,fontStatus} from '../src/plugins/shared/google-fonts';

test('Google font loading deduplicates requests, awaits font bytes, and retries failures',async t=>{
  const previous=globalThis.document;
  t.after(()=>{globalThis.document=previous;});
  const links:{href:string;onload():void;onerror():void;remove():void}[]=[];
  let fail=false,loaded=0,removed=0,release:(value:FontFace[])=>void=()=>{};
  globalThis.document={
    createElement:()=>({href:'',onload(){},onerror(){},remove(){removed++;}}),
    head:{append(link:typeof links[number]){links.push(link);queueMicrotask(()=>fail?link.onerror():link.onload());}},
    fonts:{load:async()=>{loaded++;return new Promise<FontFace[]>(resolve=>{release=resolve;});}},
  } as unknown as Document;
  const first=ensureGoogleFont('Loader Test One');assert.equal(ensureGoogleFont('Loader Test One'),first);
  assert.equal(fontStatus('Loader Test One').state,'loading');
  await new Promise<void>(resolve=>setTimeout(resolve,0));assert.equal(loaded,1);
  assert.ok(links[0].href.startsWith('https://fonts.googleapis.com/css2?family=Loader%20Test%20One'));
  release([{} as FontFace]);await first;assert.equal(fontStatus('Loader Test One').state,'ready');
  await ensureGoogleFont('Loader Test One');assert.equal(links.length,1);
  fail=true;await assert.rejects(ensureGoogleFont('Loader Test Two'),/Could not load/);
  assert.equal(fontStatus('Loader Test Two').state,'error');assert.equal(removed,1);
  await assert.rejects(ensureGoogleFont('Loader Test Two'),/Could not load/);assert.equal(links.length,2);
  fail=false;const retry=ensureGoogleFont('Loader Test Two',true);
  await new Promise<void>(resolve=>setTimeout(resolve,0));release([{} as FontFace]);await retry;
  assert.equal(fontStatus('Loader Test Two').state,'ready');assert.equal(links.length,3);
});

test('font preparation waits for subsets used by the actual text and caches completed characters',async t=>{
  const previous=globalThis.document;t.after(()=>{globalThis.document=previous;});
  const samples:string[]=[];
  globalThis.document={
    createElement:()=>({onload(){},remove(){}}),
    head:{append(link:{onload():void}){queueMicrotask(()=>link.onload());}},
    fonts:{load:async(_spec:string,text:string)=>{samples.push(text);return [{} as FontFace];}},
  } as unknown as Document;
  const {prepareGoogleText}=await import('../src/plugins/shared/google-fonts');
  await prepareGoogleText('Subset Test','Café漢');assert.deepEqual(samples,['Rama','Café漢']);
  await prepareGoogleText('Subset Test','漢Café');assert.equal(samples.length,2);
  await prepareGoogleText('Subset Test','漢λ');assert.equal(samples[2],'λ');
});
