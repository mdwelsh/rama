import { ANALYSIS_VERSION, type AudioAnalysis } from './project.js';

// Fixed sample rate and window layout make each frame independently addressable.
// Input is mono PCM at 22050 Hz. Cached bytes use the legacy -67..-9 dB scale.
export function analyzeAudio(pcm: Float32Array, progress: (fraction: number) => void = () => {}): AudioAnalysis {
  const size = 2048, sampleRate = 22050, bands = 96, fps = 32;
  const frames = Math.ceil(pcm.length / sampleRate * fps);
  const samples = new Uint8Array(frames * bands);
  const real = new Float64Array(size), imaginary = new Float64Array(size);
  const window = Float64Array.from({ length: size }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / (size - 1)));
  const reverse = Uint16Array.from({ length: size }, (_, i) => {
    let result = 0;
    for (let j = 0; j < 11; j++) result = (result << 1) | ((i >> j) & 1);
    return result;
  });
  const bins = Array.from({ length: bands }, (_, band) => {
    const low = 32 * (10000 / 32) ** ((band - .5) / (bands - 1));
    const high = 32 * (10000 / 32) ** ((band + .5) / (bands - 1));
    return [Math.max(1, Math.floor(low * size / sampleRate)), Math.min(size / 2, Math.max(Math.floor(low * size / sampleRate) + 1, Math.ceil(high * size / sampleRate)))];
  });
  for (let frame = 0; frame < frames; frame++) {
    const start = Math.round(frame / fps * sampleRate) - size / 2;
    for (let i = 0; i < size; i++) { real[reverse[i]] = (pcm[start + i] ?? 0) * window[i]; imaginary[i] = 0; }
    for (let width = 2; width <= size; width *= 2) {
      const half = width / 2, angle = -2 * Math.PI / width;
      for (let base = 0; base < size; base += width) {
        for (let j = 0; j < half; j++) {
          const cos = Math.cos(angle * j), sin = Math.sin(angle * j), a = base + j, b = a + half;
          const r = real[b] * cos - imaginary[b] * sin, im = real[b] * sin + imaginary[b] * cos;
          real[b] = real[a] - r; imaginary[b] = imaginary[a] - im;
          real[a] += r; imaginary[a] += im;
        }
      }
    }
    for (let band = 0; band < bands; band++) {
      const [low, high] = bins[band];
      let magnitude = 0;
      for (let bin = low; bin < high; bin++) magnitude = Math.max(magnitude, Math.hypot(real[bin], imaginary[bin]) * 4 / size);
      const db = 20 * Math.log10(Math.max(1e-12, magnitude));
      samples[frame * bands + band] = Math.round(Math.max(0, Math.min(255, (db + 67) / 58 * 255)));
    }
    if (frame % 64 === 0) progress(frame / frames);
  }
  progress(1);
  return { version: ANALYSIS_VERSION, bands, fps, frames, samples };
}
