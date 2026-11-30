import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractWaveform, waveformPath, waveformSchema, WAVEFORM_POINTS } from '../src/shared/waveform';
import { LocalProjectRepository } from '../src/client/repository';

test('silence produces an exact empty waveform, with deterministic bounded resolution', () => {
  const pcm = new Float32Array(22050);
  const waveform = extractWaveform([pcm], 22050);
  assert.equal(waveform.duration, 1);
  assert.equal(waveform.peaks.length, WAVEFORM_POINTS);
  assert.ok(waveform.peaks.every(([low, high]) => low === 0 && high === 0));
  assert.deepEqual(extractWaveform([pcm], 22050), waveform);
  assert.equal(waveformPath(waveform.peaks).path, '');
});
test('transients at both ends and inside the track survive envelope and display reduction', () => {
  const pcm = new Float32Array(WAVEFORM_POINTS * 3 + 1);
  pcm[0] = -.75; pcm[pcm.length - 1] = 1; pcm[8194] = .5;
  const waveform = extractWaveform([pcm], 22050);
  assert.equal(waveform.peaks[0][0], -.75);
  assert.equal(waveform.peaks.at(-1)![1], 1);
  assert.ok(waveform.peaks.some(([, high]) => high === .5));
  const drawing = waveformPath([[0, 0], [0, 1], [-.5, 0], [0, 0]], 2);
  assert.equal(drawing.width, 2);
  assert.equal(drawing.path, 'M0.5 2.00V50.00M1.5 50.00V74.00');
});
test('opposing stereo channels retain their amplitudes instead of cancelling', () => {
  const left = new Float32Array(100).fill(.25), right = new Float32Array(100).fill(-.25);
  assert.ok(extractWaveform([left, right], 22050).peaks.every(([low, high]) => low === -.25 && high === .25));
});
test('waveform validation rejects invalid envelopes and extraction handles invalid PCM safely', () => {
  assert.throws(() => extractWaveform([], 22050));
  assert.throws(() => extractWaveform([new Float32Array(1)], 0));
  assert.throws(() => extractWaveform([new Float32Array(1), new Float32Array(2)], 22050));
  const waveform = extractWaveform([new Float32Array([NaN, Infinity, -2, 2])], 22050);
  assert.deepEqual(waveform.peaks, [[0, 0], [0, 0], [-1, -1], [1, 1]]);
  assert.equal(waveformSchema.safeParse({ ...waveform, peaks: [[1, -1]] }).success, false);
  assert.equal(waveformSchema.safeParse({ ...waveform, duration: 0 }).success, false);
  assert.equal(waveformSchema.safeParse({ ...waveform, peaks: [[-2, 2]] }).success, false);
  assert.equal(waveformPath([]).path, '');
});
test('a missing waveform endpoint on an older running dev server does not block the graph', async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = async () => new Response('Not found', { status: 404 });
  try {
    const waveform = extractWaveform([new Float32Array([-.5, .5])], 22050);
    assert.equal(await new LocalProjectRepository().cacheWaveform(crypto.randomUUID(), '0'.repeat(64), waveform), false);
  } finally { globalThis.fetch = previous; }
});
