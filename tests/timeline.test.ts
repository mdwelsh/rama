import { test } from 'node:test';
import assert from 'node:assert/strict';
import { timelineWindow, panTimeline, beatLines, formatTimelineTime } from '../src/shared/timeline';
import { waveformPath } from '../src/shared/waveform';

test('zoom centers on the playhead and clamps to the start/end without changing duration', () => {
  assert.deepEqual(timelineWindow(100, 1, 25), { start: 0, end: 100 });
  assert.deepEqual(timelineWindow(100, 4, 50), { start: 37.5, end: 62.5 });
  assert.deepEqual(timelineWindow(100, 4, 1), { start: 0, end: 25 });
  assert.deepEqual(timelineWindow(100, 4, 99), { start: 75, end: 100 });
  assert.deepEqual(timelineWindow(0, 4, 1), { start: 0, end: 0 });
  const short = timelineWindow(.3, 64, .15);
  assert.ok(Math.abs(short.end - short.start - .1) < 1e-12);
});
test('manual scrolling keeps the visible span and stays inside the track', () => {
  const view = timelineWindow(100, 4, 50);
  assert.deepEqual(panTimeline(100, view, 65), { start: 65, end: 90 });
  assert.deepEqual(panTimeline(100, view, 99), { start: 75, end: 100 });
  assert.deepEqual(panTimeline(100, view, -20), { start: 0, end: 25 });
});
test('beat lines and waveform crop use the same absolute visible time interval', () => {
  assert.equal(beatLines([1, 10, 15, 20, 22], { start: 10, end: 20 }), 'M0.000 0V100M500.000 0V100M1000.000 0V100');
  assert.equal(beatLines([1], { start: 0, end: 0 }), '');
  const peaks: [number, number][] = [[0, .1], [0, .2], [0, .8], [0, .4]];
  assert.equal(waveformPath(peaks, 2048, .5, 1).path, 'M0.5 11.60V50.00M1.5 30.80V50.00');
});
test('visible timestamps carry rounded seconds into minutes and match whole-track time labels', () => {
  assert.equal(formatTimelineTime(59.999, 5), '1:00.00');
  assert.equal(formatTimelineTime(316.7, 316.7), '5:16');
  assert.equal(formatTimelineTime(8.17, 5), '0:08.17');
});
