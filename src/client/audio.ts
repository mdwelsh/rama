import type { AudioAnalysis } from '../shared/project';
import { extractWaveform } from '../shared/waveform';

async function decodeTrack(bytes: ArrayBuffer) {
  const context = new OfflineAudioContext(1, 1, 22050);
  const decoded = await context.decodeAudioData(bytes);
  if (!decoded.duration || decoded.duration > 86400) throw new Error('Choose an audio track shorter than 24 hours.');
  return decoded;
}
function waveformFromBuffer(decoded: AudioBuffer) {
  return extractWaveform(Array.from({ length: decoded.numberOfChannels }, (_, channel) => decoded.getChannelData(channel)), decoded.sampleRate);
}
export async function decodeWaveform(bytes: ArrayBuffer) {
  return waveformFromBuffer(await decodeTrack(bytes));
}
export async function decodeAndAnalyze(bytes: ArrayBuffer, progress: (message: string) => void) {
  progress('Decoding audio…');
  const decoded = await decodeTrack(bytes);
  const waveform = waveformFromBuffer(decoded);
  const mono = new Float32Array(decoded.length);
  for (let channel = 0; channel < decoded.numberOfChannels; channel++) {
    const source = decoded.getChannelData(channel);
    for (let i = 0; i < mono.length; i++) mono[i] += source[i] / decoded.numberOfChannels;
  }
  const worker = new Worker(new URL('./analysis.worker.ts', import.meta.url), { type: 'module' });
  try {
    const analysis = await new Promise<AudioAnalysis>((resolve, reject) => {
      worker.onmessage = event => {
        if (event.data.error) reject(new Error(event.data.error));
        else if (event.data.analysis) resolve(event.data.analysis);
        else progress(`Analyzing audio · ${Math.round(event.data.progress * 100)}%`);
      };
      worker.onerror = () => reject(new Error('Audio analysis worker failed.'));
      worker.postMessage(mono, [mono.buffer]);
    });
    return { duration: decoded.duration, analysis, waveform };
  } finally { worker.terminate(); }
}
