import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { Project } from '../shared/project';
import { dragCutTime, visibleCuts } from '../shared/cuts';
import { formatTimelineTime } from '../shared/timeline';

type DragEvent = Pick<PointerEvent<HTMLButtonElement>, 'pointerId' | 'clientX' | 'preventDefault' | 'stopPropagation'>;
type Drag = { from: number; time: number; x: number; width: number; start: number; end: number; pointerId: number; handle: HTMLButtonElement };
export function SceneCuts({ cuts, plugins, start, end, duration, disabled, onMove, onDelete, onEditStart, selected, onSelect }: {
  selected: number|null; onSelect(time:number|null):void;
  cuts: Project['cuts']; plugins: Project['plugins']; start: number; end: number; duration: number; disabled: boolean;
  onMove(from: number, to: number): void; onDelete(time: number): void; onEditStart(): void;
}) {
  const selection=useRef(onSelect); selection.current=onSelect;
  const [draft, setDraft] = useState<number | null>(null);
  const layer = useRef<HTMLDivElement>(null), drag = useRef<Drag | null>(null);
  const cutKeys = useRef(new Map<number, number>()), nextKey = useRef(0);
  for (const cut of cuts) if (!cutKeys.current.has(cut.time)) cutKeys.current.set(cut.time, nextKey.current++);
  const scenes = new Map(plugins.map(scene => [scene.id, scene]));
  function release() {
    const current = drag.current;
    drag.current = null;
    if (current?.handle.hasPointerCapture(current.pointerId)) current.handle.releasePointerCapture(current.pointerId);
  }
  function cancel() { release(); setDraft(null); }
  useEffect(() => {
    if (disabled || (drag.current && (drag.current.start !== start || drag.current.end !== end || !cuts.some(cut => cut.time === drag.current!.from)))) cancel();
  }, [disabled, cuts, start, end]);
  useEffect(() => () => release(), []);
  useEffect(() => {
    const scrubber = layer.current?.parentElement;
    const deselect = (event: globalThis.PointerEvent) => {
      if (!(event.target instanceof Element) || event.target.closest('[data-cut-controls] button')) return;
      cancel();
      selection.current(null);
    };
    scrubber?.addEventListener('pointerdown', deselect, true);
    return () => scrubber?.removeEventListener('pointerdown', deselect, true);
  }, []);
  function begin(event: PointerEvent<HTMLButtonElement>, time: number) {
    if (disabled || !duration || event.button !== 0) return;
    event.preventDefault(); event.stopPropagation(); onEditStart();
    const width = layer.current!.getBoundingClientRect().width;
    drag.current = { from: time, time, x: event.clientX, width, start, end, pointerId: event.pointerId, handle: event.currentTarget };
    event.currentTarget.setPointerCapture(event.pointerId);
    setDraft(time);
  }
  function update(event: DragEvent) {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    event.preventDefault(); event.stopPropagation();
    current.time = dragCutTime(current.from, event.clientX - current.x, current.width, current.start, current.end, duration);
    setDraft(current.time);
  }
  function finish(event: DragEvent) {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    update(event); release(); setDraft(null);
    if (!disabled) commitMove(current.from, current.time);
  }
  // Listen at the window as well: a moving handle can lose pointer capture in
  // native browser integrations or when a layout change replaces the target.
  const handlers = useRef({ update, finish, cancel });
  handlers.current = { update, finish, cancel };
  useEffect(() => {
    const move = (event: globalThis.PointerEvent) => handlers.current.update(event);
    const up = (event: globalThis.PointerEvent) => handlers.current.finish(event);
    const abort = () => { if (drag.current) handlers.current.cancel(); };
    const key = (event: KeyboardEvent) => {
      if (drag.current && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); abort(); }
    };
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', abort, true);
    window.addEventListener('keydown', key, true);
    window.addEventListener('blur', abort);
    return () => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', abort, true);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('blur', abort);
    };
  }, []);
  function commitMove(from: number, to: number) {
    const key = cutKeys.current.get(from);
    cutKeys.current.delete(from);
    if (key !== undefined) cutKeys.current.set(to, key);
    onMove(from, to); selection.current(to);
  }
  function remove(time: number) { cutKeys.current.delete(time); onDelete(time); selection.current(null); }
  return <div ref={layer} className="timeline-cuts" role="list" aria-label="Scene cuts" data-cut-controls data-timeline-view>
    {visibleCuts(cuts, start, end).map(cut => {
      const scene = scenes.get(cut.sceneId);
      if (!scene) return null;
      const isSelected = selected === cut.time;
      const time = isSelected && draft !== null ? draft : cut.time;
      const position = (time - start) / (end - start) * 100;
      const label = `${formatTimelineTime(time, 1)} · ${scene.name}`;
      return <span key={cutKeys.current.get(cut.time)} className={`timeline-cut${position > 95 ? ' flag-left' : ''}${isSelected ? ' selected' : ''}`} role="listitem" aria-label={label}
        data-cut-time={time} data-scene-id={cut.sceneId} style={{ left: `min(${position}%, calc(100% - 1px))`, color: scene.color }}>
        <button className="cut-flag" aria-label={`Select cut ${label}`} aria-pressed={isSelected} title={`${label}${cut.transition&&cut.transition.type!=='none'?' · Transition':''}`} disabled={disabled}
          onClick={event => { event.stopPropagation(); onEditStart(); selection.current(cut.time); }}
          onKeyDown={event => { if (isSelected && ['Delete', 'Backspace'].includes(event.key)) { event.preventDefault(); event.stopPropagation(); remove(cut.time); } }} >{cut.transition&&cut.transition.type!=='none'&&<span className="cut-transition-mark" aria-label="Transition applied">T</span>}</button>
        {isSelected && <>
          <button className="cut-delete" aria-label={`Delete cut ${label}`} title="Delete cut" disabled={disabled} onClick={event => { event.stopPropagation(); remove(cut.time); }}>×</button>
          <button className="cut-drag" role="slider" aria-label={`Move cut ${scene.name}`} aria-valuemin={0} aria-valuemax={duration} aria-valuenow={time} aria-valuetext={formatTimelineTime(time, 1)} title={`Drag cut · ${label}`}
            disabled={disabled || !duration} onPointerDown={event => begin(event, cut.time)} onPointerMove={update} onPointerUp={finish} onPointerCancel={cancel} onLostPointerCapture={cancel}
            onKeyDown={event => {
              if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancel(); }
              else if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); event.stopPropagation(); remove(cut.time); }
              else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                event.preventDefault(); event.stopPropagation(); onEditStart();
                const next = Math.max(0, Math.min(duration, cut.time + (event.key === 'ArrowRight' ? 1 : -1) * (event.shiftKey ? .1 : .01)));
                commitMove(cut.time, next);
              }
            }}>↔</button>
          <span className="cut-time">{formatTimelineTime(time, 1)}</span>
        </>}
      </span>;
    })}
  </div>;
}
