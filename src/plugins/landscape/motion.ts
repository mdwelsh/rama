import type {PluginState} from '../../shared/project.js';
import type {SceneControlContext} from '../types.js';
let anchor={time:0,angle:0},rate=0;
export function landscapeAngle(time:number,integral:(id:string,from:number,to:number)=>number,enabled:boolean):number {
  return anchor.angle+(enabled?integral('sl-rotation-speed',anchor.time,time):0);
}
export function editLandscapeMotion({settings,$,time}:SceneControlContext){
  const next=$('sl-cube-rotation').checked?settings['sl-rotation-speed']:0;
  if(next!==rate){
    // Preserve the old orientation at the edit time before adopting a new rate.
    anchor={time,angle:anchor.angle+(time-anchor.time)*rate};
    rate=next;
  }
}
export function restoreLandscapeMotion(state:PluginState,{settings,$}:SceneControlContext){
  anchor={time:state.rotation?.time??0,angle:state.rotation?.angles[0]??0};
  rate=$('sl-cube-rotation').checked?settings['sl-rotation-speed']:0;
}
export function captureLandscapeMotion(){return {rotation:{time:anchor.time,angles:[anchor.angle,0,0] as [number,number,number]}};}
