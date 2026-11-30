import type { AudioAnalysis } from './project.js';

export type BeatAnalysis = { bpm: number | null; confidence: number; beats: number[] };

// Overview beat tracking from the cached spectrum. Positive spectral flux finds
// actual attacks; autocorrelation estimates tempo, then each marker snaps to an
// observed onset. Missing attacks remain gaps instead of invented grid lines.
export function analyzeBeats(source: AudioAnalysis): BeatAnalysis {
  const empty = { bpm: null, confidence: 0, beats: [] };
  const { frames, bands, fps, samples } = source;
  if (frames < fps * 2 || samples.length !== frames * bands) return empty;
  const flux = new Float64Array(frames), previous = new Float64Array(bands);
  for (let frame = 0; frame < frames; frame++) {
    let sum = 0;
    for (let band = 0; band < bands; band++) {
      const magnitude = Math.max(0, (samples[frame * bands + band] - 12) / 243) ** 2;
      sum += Math.max(0, magnitude - previous[band]) * (band < bands * .32 ? 1.5 : 1);
      previous[band] = magnitude;
    }
    flux[frame] = sum / bands;
  }
  const prefix = new Float64Array(frames + 1), novelty = new Float64Array(frames);
  for (let i = 0; i < frames; i++) prefix[i + 1] = prefix[i] + flux[i];
  const radius = Math.round(fps * .4);
  let maximum = 0;
  for (let i = 0; i < frames; i++) {
    const low = Math.max(0, i - radius), high = Math.min(frames, i + radius + 1);
    novelty[i] = Math.max(0, flux[i] - (prefix[high] - prefix[low]) / (high - low) * 1.25);
    maximum = Math.max(maximum, novelty[i]);
  }
  if (maximum < 1e-5) return empty;
  const onsets: { time: number; strength: number }[] = [];
  const impulses = new Float64Array(frames);
  for (let i = 0; i < frames; i++) {
    if (novelty[i] < maximum * .07 || novelty[i] < (novelty[i - 1] ?? 0) || novelty[i] <= (novelty[i + 1] ?? 0)) continue;
    const onset = { time: i / fps, strength: Math.sqrt(novelty[i] / maximum) };
    const last = onsets.at(-1);
    if (last && onset.time - last.time < .1) {
      if (onset.strength > last.strength) { impulses[Math.round(last.time * fps)] = 0; onsets[onsets.length - 1] = onset; }
      else continue;
    } else onsets.push(onset);
    impulses[i] = onset.strength;
  }
  if (onsets.length < 4) return empty;
  const at = (frame: number) => {
    const low = Math.floor(frame), fraction = frame - low;
    return (impulses[low] ?? 0) * (1 - fraction) + (impulses[low + 1] ?? 0) * fraction;
  };
  let bpm = 120, best = 0;
  for (let candidate = 60; candidate <= 200; candidate += .5) {
    const period = fps * 60 / candidate;
    const phases = new Float64Array(32);
    let phaseWeight = 0;
    let score = 0;
    for (const onset of onsets) {
      const frame = onset.time * fps;
      score += onset.strength * (at(frame + period) + .4 * at(frame + 2 * period));
      if (onset.time < onsets[0].time + 12) {
        phases[Math.round((frame % period) / period * phases.length) % phases.length] += onset.strength;
        phaseWeight += onset.strength;
      }
    }
    // Penalize subharmonics that explain only every second/third attack. A short
    // phase window avoids long-track drift caused by the 32 Hz frame resolution.
    let phaseMass = 0;
    for (let i = 0; i < phases.length; i++) phaseMass = Math.max(phaseMass, phases[i] + phases[(i+1)%32] + phases[(i+31)%32]);
    score *= (phaseMass / Math.max(1e-9, phaseWeight)) ** .8;
    score *= Math.exp(-.08 * Math.log2(candidate / 120) ** 2);
    if (score > best) { best = score; bpm = candidate; }
  }
  const energy = onsets.reduce((sum, onset) => sum + onset.strength ** 2, 0);
  const confidence = Math.min(1, best / Math.max(1e-9, energy * 1.4));
  if (confidence < .12) return empty;
  let period = 60 / bpm;
  let intervalSum = 0, intervalWeight = 0;
  for (let i = 1; i < onsets.length; i++) {
    const gap = onsets[i].time - onsets[i-1].time, multiple = Math.max(1, Math.round(gap / period));
    if (multiple > 4 || Math.abs(gap / multiple / period - 1) > .15) continue;
    const weight = Math.min(onsets[i].strength, onsets[i-1].strength);
    intervalSum += gap / multiple * weight; intervalWeight += weight;
  }
  if (intervalWeight) period = intervalSum / intervalWeight;
  bpm = Number((60 / period).toFixed(2));
  // Choose a phase supported by the strongest repeated attacks.
  const phases = new Float64Array(64);
  for (const onset of onsets) {
    const phase = Math.round((onset.time % period) / period * phases.length) % phases.length;
    for (let delta = -2; delta <= 2; delta++) phases[(phase + delta + phases.length) % phases.length] += onset.strength * (3 - Math.abs(delta));
  }
  let phase = 0;
  for (let i = 1; i < phases.length; i++) if (phases[i] > phases[phase]) phase = i;
  const beats: number[] = [];
  let expected = phase / phases.length * period, cursor = 0;
  while (expected < frames / fps) {
    const tolerance = period * .22;
    while (cursor < onsets.length && onsets[cursor].time < expected - tolerance) cursor++;
    let selected: typeof onsets[number] | undefined, score = -1;
    for (let i = cursor; i < onsets.length && onsets[i].time <= expected + tolerance; i++) {
      const candidate = onsets[i], value = candidate.strength * (1 - .5 * Math.abs(candidate.time - expected) / tolerance);
      if (value > score) { selected = candidate; score = value; }
    }
    if (selected && (!beats.length || selected.time > beats[beats.length - 1] + period * .5)) {
      const last = beats.at(-1);
      if (last !== undefined) {
        const gap = selected.time - last, skipped = Math.max(1, Math.round(gap / period));
        if (skipped <= 4) period = period * .95 + gap / skipped * .05;
      }
      beats.push(selected.time); expected = selected.time + period;
    } else expected += period;
  }
  return beats.length >= 4 ? { bpm, confidence, beats } : empty;
}
