import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeBeats } from '../src/shared/beats';
import { ANALYSIS_VERSION, type AudioAnalysis } from '../src/shared/project';

function pulseTrack(bpm: number, duration = 12, silent?: [number, number]): AudioAnalysis {
  const fps = 32, bands = 96, frames = duration * fps, samples = new Uint8Array(frames * bands);
  for (let time = .25; time < duration - .1; time += 60 / bpm) {
    if (silent && time >= silent[0] && time < silent[1]) continue;
    const frame = Math.round(time * fps);
    for (let tail = 0; tail < 3 && frame + tail < frames; tail++)
      for (let band = 0; band < bands; band++) samples[(frame + tail) * bands + band] = [220, 130, 40][tail];
  }
  return { version: ANALYSIS_VERSION, fps, bands, frames, samples };
}
test('beat analysis estimates tempo and follows repeated observed attacks deterministically', () => {
  for (const bpm of [60, 90, 120, 150, 180]) {
    const source = pulseTrack(bpm), result = analyzeBeats(source);
    assert.ok(result.bpm !== null && Math.abs(result.bpm - bpm) < 3, `${bpm} BPM estimated as ${result.bpm}`);
    assert.ok(result.beats.length >= bpm / 60 * 9);
    assert.ok(result.confidence > .2);
    for (const time of result.beats) assert.equal(source.samples[Math.round(time * source.fps) * source.bands], 220);
    assert.deepEqual(analyzeBeats(source), result);
  }
});
test('silence and steady tones never produce a fabricated beat grid', () => {
  const source = pulseTrack(120);
  source.samples.fill(0);assert.deepEqual(analyzeBeats(source), { bpm: null, confidence: 0, beats: [] });
  source.samples.fill(180);assert.deepEqual(analyzeBeats(source), { bpm: null, confidence: 0, beats: [] });
});
test('silent passages remain unmarked and detected beats stay sorted and within the source', () => {
  const source = pulseTrack(120, 12, [3, 6]), result = analyzeBeats(source);
  assert.ok(result.beats.length > 10);
  assert.ok(result.beats.every(time => time < 3 || time >= 6));
  assert.ok(result.beats.some(time => time > 7));
  assert.ok(result.beats.every((time, i) => time >= 0 && time < 12 && (!i || time > result.beats[i - 1])));
});
