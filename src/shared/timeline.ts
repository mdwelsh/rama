export type TimelineWindow = { start: number; end: number };
export const MAX_TIMELINE_ZOOM = 64;
export function formatTimelineTime(seconds: number, span: number): string {
  const precision = span < 10 ? 2 : span < 60 ? 1 : 0, scale = 10 ** precision;
  const rounded = precision ? Math.round(seconds * scale) / scale : Math.floor(seconds);
  return `${Math.floor(rounded / 60)}:${(rounded % 60).toFixed(precision).padStart(precision ? precision + 3 : 2, '0')}`;
}

export function timelineWindow(duration: number, zoom: number, center: number): TimelineWindow {
  if (!Number.isFinite(duration) || duration <= 0) return { start: 0, end: 0 };
  const factor = Math.max(1, Math.min(MAX_TIMELINE_ZOOM, zoom));
  const span = Math.max(Math.min(.1, duration), duration / factor);
  const start = Math.max(0, Math.min(duration - span, center - span / 2));
  return { start, end: start + span };
}
export function panTimeline(duration: number, window: TimelineWindow, start: number): TimelineWindow {
  const span = Math.max(0, Math.min(duration, window.end - window.start));
  const bounded = Math.max(0, Math.min(duration - span, start));
  return { start: bounded, end: bounded + span };
}
export function beatLines(beats: readonly number[], window: TimelineWindow): string {
  const span = window.end - window.start;
  if (span <= 0) return '';
  let path = '';
  for (const beat of beats) if (beat >= window.start && beat <= window.end)
    path += `M${((beat - window.start) / span * 1000).toFixed(3)} 0V100`;
  return path;
}
