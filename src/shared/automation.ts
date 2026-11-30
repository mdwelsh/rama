import { z } from 'zod';
export const AUTOMATION_EPSILON = 1e-6;
export const anchorSchema = z.object({ id: z.string().uuid(), time: z.number().finite().min(0).max(86400), value: z.number().finite() });
export const automationLaneSchema = z.object({ base: z.number().finite(), points: z.array(anchorSchema).max(4096) }).superRefine((lane, ctx) => {
  if (new Set(lane.points.map(point => point.id)).size !== lane.points.length) ctx.addIssue({ code: 'custom', message: 'Automation anchor IDs must be unique' });
  for (let index=1; index<lane.points.length; index++) if (lane.points[index].time <= lane.points[index-1].time + AUTOMATION_EPSILON)
    ctx.addIssue({ code: 'custom', message: 'Automation anchors must have distinct increasing times' });
});
export type AutomationLane = z.infer<typeof automationLaneSchema>;
export type AutomationPoint = z.infer<typeof anchorSchema>;
export function automationAt(lane: AutomationLane, time: number): number {
  const points=lane.points;
  if (!points.length) return lane.base;
  let low=0, high=points.length;
  while(low<high){ const middle=(low+high)>>>1;if(points[middle].time<=time)low=middle+1;else high=middle; }
  if(!low)return points[0].value;
  if(low===points.length)return points[low-1].value;
  const a=points[low-1],b=points[low];
  return a.value+(b.value-a.value)*(time-a.time)/(b.time-a.time);
}
// Exact integral of a piecewise-linear lane, including held endpoint values.
export function automationIntegral(lane: AutomationLane, from: number, to: number): number {
  if(to<from)return -automationIntegral(lane,to,from);
  let time=from,value=automationAt(lane,from),sum=0;
  for(const point of lane.points)if(point.time>from&&point.time<to){sum+=(point.time-time)*(value+point.value)/2;time=point.time;value=point.value;}
  return sum+(to-time)*(value+automationAt(lane,to))/2;
}
export function putAutomationPoint(points: readonly AutomationPoint[], point: AutomationPoint): AutomationPoint[] {
  return [...points.filter(existing=>existing.id!==point.id&&Math.abs(existing.time-point.time)>AUTOMATION_EPSILON),point].sort((a,b)=>a.time-b.time);
}
export function moveAutomationPoint(points: readonly AutomationPoint[], point: AutomationPoint): AutomationPoint[] {
  const index=points.findIndex(existing=>existing.id===point.id);
  if(index<0)return [...points];
  const previous=points[index-1],next=points[index+1];
  // Leave floating-point headroom so a clamped point also passes schema validation.
  const headroom=Number.EPSILON*Math.max(1,Math.abs(previous?.time??0),Math.abs(next?.time??0))*4;
  const minimum=previous?previous.time+AUTOMATION_EPSILON+headroom:0;
  const maximum=next?next.time-AUTOMATION_EPSILON-headroom:86400;
  const time=minimum<=maximum?Math.max(minimum,Math.min(maximum,point.time)):points[index].time;
  return points.map((existing,i)=>i===index?{...point,time}:existing);
}
