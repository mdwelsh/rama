import { useMemo } from 'react';
import { waveformPath, type Waveform as AudioWaveform } from '../shared/waveform';
import type { BeatAnalysis } from '../shared/beats';
import { beatLines } from '../shared/timeline';

export function Waveform({ waveform, beats, start=0, end=waveform?.duration??0, duration=waveform?.duration??0 }: {
  waveform: AudioWaveform | null; beats?: BeatAnalysis | null; start?: number; end?: number; duration?: number;
}) {
  const drawing = useMemo(() => waveform && duration>0 ? waveformPath(waveform.peaks,2048,start/duration,end/duration) : null, [waveform,start,end,duration]);
  const markers = useMemo(() => beatLines(beats?.beats??[],{start,end}),[beats,start,end]);
  return <div className="timeline-waveform" aria-hidden="true" data-waveform-ready={!!drawing}>
    {markers && <svg className="timeline-beats" viewBox="0 0 1000 100" preserveAspectRatio="none"><path d={markers} vectorEffect="non-scaling-stroke" /></svg>}
    {drawing && <>
      <svg viewBox={`0 0 ${drawing.width} 100`} preserveAspectRatio="none"><path className="waveform-unplayed" d={drawing.path} /></svg>
      <svg className="waveform-played-layer" viewBox={`0 0 ${drawing.width} 100`} preserveAspectRatio="none"><path className="waveform-played" d={drawing.path} /></svg>
    </>}
    <span className="waveform-playhead" />
  </div>;
}
