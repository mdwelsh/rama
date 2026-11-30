import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Engine } from 'virtual:rama-engine';
import type { Waveform as AudioWaveform } from '../shared/waveform';
import type { BeatAnalysis } from '../shared/beats';
import { MAX_TIMELINE_ZOOM, formatTimelineTime, panTimeline, timelineWindow, type TimelineWindow } from '../shared/timeline';
import { Waveform } from './Waveform';
import { AutomationLane } from './AutomationLane';
import { parameterById } from '../shared/parameters';
import type { AutomationPoint } from '../shared/automation';
import { TransitionPane } from './TransitionPane';
import type { CutTransition } from '../shared/cuts';
import { SceneCuts } from './SceneCuts';
import type { Project } from '../shared/project';

export function Timeline({ engine, waveform, beats, timelineHost, toolsHost, sourceKey, disabled, cuts, plugins, onMoveCut, onDeleteCut, automationEditor, automationHost, onAutomationChange, onAutomationClose, onAutomationRemove, selectedCutTime, onSelectCut, onTransitionChange }: {
  selectedCutTime:number|null;onSelectCut(time:number|null):void;onTransitionChange(time:number,transition:CutTransition):void;
  automationEditor: {sceneId:string;parameterId:string}|null; automationHost: HTMLElement|null;
  onAutomationChange(sceneId:string,parameterId:string,points:AutomationPoint[]):void;
  onAutomationClose():void;onAutomationRemove(sceneId:string,parameterId:string):void;
  cuts: Project['cuts']; plugins: Project['plugins'];
  onMoveCut(from: number, to: number): void; onDeleteCut(time: number): void;
  engine: Engine; waveform: AudioWaveform | null; beats: BeatAnalysis | null;
  timelineHost: HTMLElement; toolsHost: HTMLElement; sourceKey: string; disabled: boolean;
}) {
  const initial = engine.timelineState();
  const current = useRef({ ...initial, zoom: 1, follow: true });
  const [view, setView] = useState(current.current);
  function apply(window: TimelineWindow, zoom: number, follow: boolean) {
    const source = engine.timelineState();
    current.current = { ...source, ...window, zoom, follow };
    setView(current.current);
    engine.setTimelineView(window.start, window.end);
  }
  useEffect(() => {
    function sync() {
      const source = engine.timelineState(), last = current.current;
      let window = { start: source.start, end: source.end }, zoom = last.zoom;
      if (source.duration !== last.duration) { window = timelineWindow(source.duration, 1, source.time); zoom = 1; }
      else if (last.follow && !source.exporting && !last.exporting && source.time !== last.time &&
        (source.time < window.start || source.time > window.end)) window = timelineWindow(source.duration, zoom, source.time);
      current.current = { ...source, ...window, zoom, follow: last.follow };
      setView(current.current);
      if (window.start !== source.start || window.end !== source.end) engine.setTimelineView(window.start, window.end);
    }
    timelineHost.addEventListener('rama-time', sync);
    sync();
    return () => timelineHost.removeEventListener('rama-time', sync);
  }, [engine, timelineHost]);
  useEffect(() => {
    const source = engine.timelineState();
    apply(timelineWindow(source.duration, 1, source.time), 1, true);
  }, [engine, sourceKey]);
  const span = view.end - view.start;
  const maxZoom = Math.min(MAX_TIMELINE_ZOOM, Math.max(1, view.duration / .1));
  function zoomTo(factor: number) {
    const source = engine.timelineState(), zoom = Math.max(1, Math.min(maxZoom, factor));
    apply(timelineWindow(source.duration, zoom, source.time), zoom, true);
  }
  const automatedScene=plugins.find(scene=>scene.id===automationEditor?.sceneId);
  const parameter=automationEditor?parameterById.get(automationEditor.parameterId):undefined;
  const lane=parameter&&automatedScene?.automation[parameter.id];
  const selectedCut=cuts.find(cut=>cut.time===selectedCutTime);
  return <>
    {automationHost&&selectedCut&&createPortal(<TransitionPane cut={selectedCut} sceneName={plugins.find(scene=>scene.id===selectedCut.sceneId)?.name??'Scene'} disabled={disabled} onChange={transition=>onTransitionChange(selectedCut.time,transition)} onClose={()=>onSelectCut(null)} />,automationHost)}
    {automationHost&&!selectedCut&&automatedScene&&parameter&&lane&&createPortal(<AutomationLane key={`${sourceKey}/${automatedScene.id}/${parameter.id}`} sceneName={automatedScene.name} parameter={parameter} lane={lane} start={view.start} end={view.end} time={view.time} duration={view.duration} timelineHost={timelineHost} disabled={disabled}
      onChange={points=>onAutomationChange(automatedScene.id,parameter.id,points)} onClose={onAutomationClose} onRemove={()=>onAutomationRemove(automatedScene.id,parameter.id)} onEditStart={()=>engine.pause()} />,automationHost)}
    {createPortal(<SceneCuts selected={selectedCutTime} onSelect={onSelectCut} key={sourceKey} cuts={cuts} plugins={plugins} start={view.start} end={view.end} duration={view.duration} disabled={disabled} onMove={onMoveCut} onDelete={onDeleteCut} onEditStart={() => engine.pause()} />, timelineHost)}
    {createPortal(<Waveform waveform={waveform} beats={beats} start={view.start} end={view.end} duration={view.duration} />, timelineHost)}
    {createPortal(<div className="timeline-navigation" data-timeline-view>
      <div className="timeline-zoom" role="group" aria-label="Scrubber zoom">
        <button aria-label="Zoom out scrubber" title="Zoom out" disabled={disabled || view.zoom <= 1} onClick={() => zoomTo(view.zoom / 2)}>−</button>
        <span title="Timeline magnification">{Number(view.zoom.toFixed(1))}×</span>
        <button aria-label="Zoom in scrubber" title="Zoom in around the playhead" disabled={disabled || !view.duration || view.zoom >= maxZoom} onClick={() => zoomTo(view.zoom * 2)}>+</button>
        <button disabled={disabled || !view.duration || view.zoom === 1} onClick={() => zoomTo(1)}>Fit</button>
        <button aria-label="Center scrubber on playhead" title="Center on playhead and follow playback" disabled={disabled || !view.duration} onClick={() => zoomTo(view.zoom)}>⌖</button>
      </div>
      <label className="timeline-pan">Scroll <input aria-label="Scrubber view position" type="range" min="0" max={Math.max(0, view.duration - span)} step="0.01" value={view.start} disabled={disabled || view.zoom <= 1} onChange={event => apply(panTimeline(view.duration, view, Number(event.target.value)), view.zoom, false)} /></label>
      <span className="timeline-window">{formatTimelineTime(view.start, span)} – {formatTimelineTime(view.end, span)}</span>
    </div>, toolsHost)}
  </>;
}
