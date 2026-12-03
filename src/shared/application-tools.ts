import {z} from 'zod';

export const applicationToolNames=['get_application_state','get_scene','select_scene','set_scene_parameters','seek','set_playback'] as const;
export type ApplicationToolName=typeof applicationToolNames[number];
const identity={projectId:z.string().uuid()},scene={...identity,sceneId:z.string().uuid()},mutation={...identity,expectedRevision:z.string().min(1).max(100)};
const values=z.record(z.union([z.number().finite(),z.boolean(),z.string().max(2000)]))
  .refine(value=>Object.keys(value).length>0&&Object.keys(value).length<=100,'Supply between 1 and 100 controls.');
export const applicationSchemas={
  get_application_state:z.object({}).strict(),
  get_scene:z.object(scene).strict(),
  select_scene:z.object({...mutation,sceneId:scene.sceneId}).strict(),
  set_scene_parameters:z.object({...mutation,sceneId:scene.sceneId,values}).strict(),
  seek:z.object({...mutation,time:z.number().finite().min(0).max(86400)}).strict(),
  set_playback:z.object({...mutation,playing:z.boolean()}).strict(),
};
export type ApplicationRequest={ [K in ApplicationToolName]:{name:K;arguments:z.infer<typeof applicationSchemas[K]>} }[ApplicationToolName];
export function parseApplicationRequest(name:string,args:unknown):ApplicationRequest{
  if(!Object.hasOwn(applicationSchemas,name))throw new Error('Unknown Rama tool.');
  return {name,arguments:applicationSchemas[name as ApplicationToolName].parse(args)} as ApplicationRequest;
}
const uuid={type:'string',format:'uuid'},revision={type:'string',description:'The revision returned by the latest state/tool result. Refresh state after a conflict.'};
const object=(properties:Record<string,unknown>,required=Object.keys(properties))=>({type:'object',properties,required,additionalProperties:false});
const projectProperties={projectId:uuid},sceneProperties={...projectProperties,sceneId:uuid},mutationProperties={...projectProperties,expectedRevision:revision};
export const applicationTools=[
  {name:'get_application_state',description:'Get fresh live state from the browser tab that sent this Designer turn: project, selected scene, scene list, playhead, playback, busy/export/save status and revision. Read this before modifying the app.',inputSchema:object({}),readOnly:true},
  {name:'get_scene',description:'Inspect a scene instance: base parameters, automation, evaluated values and editable controls. Selection is unchanged. Control metadata is complete for the selected scene.',inputSchema:object(sceneProperties),readOnly:true},
  {name:'select_scene',description:'Select a scene instance for editing and pause playback, using Rama’s normal scene selection.',inputSchema:object({...mutationProperties,sceneId:uuid}),readOnly:false},
  {name:'set_scene_parameters',description:'Set controls on the currently selected scene. Use control IDs and physical numeric values from get_scene, not slider coordinates. Updates immediately and autosaves. Existing automation follows normal UI editing behavior: update an unanchored lane base, or insert/update an anchor at the playhead for an anchored lane. All values are validated before editing.',inputSchema:object({...mutationProperties,sceneId:uuid,values:{type:'object',minProperties:1,maxProperties:100,additionalProperties:{anyOf:[{type:'number'},{type:'boolean'},{type:'string'}]}}}),readOnly:false},
  {name:'seek',description:'Seek to an absolute time in seconds within the loaded audio. Follows scene cuts normally; updates the UI and autosaves the playhead.',inputSchema:object({...mutationProperties,time:{type:'number',minimum:0,maximum:86400}}),readOnly:false},
  {name:'set_playback',description:'Play or pause the loaded audio/video. Playing requires imported audio and may require an initial user interaction with the browser.',inputSchema:object({...mutationProperties,playing:{type:'boolean'}}),readOnly:false},
].map(({readOnly,...tool})=>({...tool,annotations:{readOnlyHint:readOnly,destructiveHint:false,idempotentHint:readOnly,openWorldHint:false}}));
export type ApplicationControl={id:string;name:string;type:string;value:number|string|boolean;disabled:boolean;min?:number;max?:number;step?:number;options?:{value:string;label:string}[]};
export type BrowserCommand={id:string;expiresAt:number;request:ApplicationRequest};
