import { z } from 'zod';

export const WAVEFORM_VERSION = 'pcm-minmax-8192-v1';
export const WAVEFORM_POINTS = 8192;
const amplitude = z.number().finite().min(-1).max(1);
export const waveformSchema = z.object({
  version: z.literal(WAVEFORM_VERSION),
  duration: z.number().positive().max(86400),
  peaks: z.array(z.tuple([amplitude, amplitude])).min(1).max(WAVEFORM_POINTS),
}).refine(value => value.peaks.every(([low, high]) => low <= high), 'Invalid waveform envelope');
export type Waveform = z.infer<typeof waveformSchema>;

// Preserve the extrema of every channel so opposing stereo signals do not
// disappear through mono cancellation. Bin edges partition the complete track.
export function extractWaveform(channels: readonly Float32Array[], sampleRate: number): Waveform {
  const length = channels[0]?.length ?? 0;
  if (!length || !Number.isFinite(sampleRate) || sampleRate <= 0 || channels.some(channel => channel.length !== length))
    throw new Error('Waveform requires nonempty, equally sized audio channels and a valid sample rate.');
  const count = Math.min(WAVEFORM_POINTS, length);
  const peaks: Waveform['peaks'] = [];
  for (let bin = 0; bin < count; bin++) {
    const start = Math.floor(bin * length / count), end = Math.floor((bin + 1) * length / count);
    let low = 1, high = -1;
    for (const channel of channels) for (let i = start; i < end; i++) {
      const value = Number.isFinite(channel[i]) ? Math.max(-1, Math.min(1, channel[i])) : 0;
      low = Math.min(low, value); high = Math.max(high, value);
    }
    peaks.push([low, high]);
  }
  return { version: WAVEFORM_VERSION, duration: length / sampleRate, peaks };
}

// Reduce to display columns using extrema rather than averages, retaining short
// attacks when the timeline is narrower than the cached envelope.
export function waveformPath(peaks: Waveform['peaks'], columns = 2048, start = 0, end = 1): { path: string; width: number } {
  start=Math.max(0,Math.min(1,start));end=Math.max(start,Math.min(1,end));
  if (!peaks.length || end<=start) return { path: '', width: 1 };
  const width = Math.max(1, Math.min(Math.floor(columns), Math.ceil(peaks.length*(end-start))));
  let path = '';
  for (let column = 0; column < width; column++) {
    const first = Math.floor((start+column/width*(end-start))*peaks.length);
    const last = Math.min(peaks.length,Math.ceil((start+(column+1)/width*(end-start))*peaks.length));
    let low = 1, high = -1;
    for (let i = first; i < last; i++) { low = Math.min(low, peaks[i][0]); high = Math.max(high, peaks[i][1]); }
    if (low === 0 && high === 0) continue;
    const top = (50 - high * 48).toFixed(2), bottom = (50 - low * 48).toFixed(2);
    path += `M${column + .5} ${top}V${bottom}`;
  }
  return { path, width };
}
