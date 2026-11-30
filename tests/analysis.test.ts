import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeAudio } from '../src/shared/analysis';

test('analysis is deterministic and silence remains exactly empty', () => {
  const pcm = new Float32Array(22050);
  const silence = analyzeAudio(pcm);
  assert.equal(silence.frames, 32); assert.equal(silence.samples.length, 32 * 96);
  assert.ok(silence.samples.every(value => value === 0));
  for (let i = 0; i < pcm.length; i++) pcm[i] = .1 * Math.sin(i / 22050 * 2 * Math.PI * 1000);
  const first = analyzeAudio(pcm), second = analyzeAudio(pcm);
  assert.deepEqual(first, second);
  const middle = first.samples.slice(16 * 96, 17 * 96);
  const peak = middle.indexOf(Math.max(...middle));
  const frequency = 32 * (10000 / 32) ** (peak / 95);
  assert.ok(Math.abs(frequency - 1000) < 100, `Expected 1kHz peak, got ${frequency}`);
  assert.ok(middle[peak] > 150);
});
