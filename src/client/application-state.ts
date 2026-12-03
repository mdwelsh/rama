import type {StudioSession} from './session';
import type {Engine} from 'virtual:rama-engine';
import {automationAt} from '../shared/automation';
import {pluginFor} from '../plugins/registry';
import {parseApplicationRequest,type ApplicationRequest} from '../shared/application-tools';

// State revisions deliberately exclude natural playback progression and disk-save
// metadata. Edits, selection and explicit transport commands invalidate them.
export class ApplicationState {
  private identity=crypto.randomUUID();
  private revision=0;
  private signature='';
  constructor(private session:StudioSession,private engine:Engine){}
  invalidate(){this.revision++;}
  private synchronize(){
    this.session.capture();
    const snapshot=this.session.getSnapshot(),project=snapshot.project;
    const clock=this.engine.timelineState();
    const signature=JSON.stringify(project&&{id:project.id,name:project.name,plugins:project.plugins,activePluginId:project.activePluginId,initialSceneId:project.initialSceneId,cuts:project.cuts,output:project.output,clipRange:project.editor.clipRange,paused:clock.paused,time:clock.paused?clock.time:undefined});
    if(signature!==this.signature){this.signature=signature;this.revision++;}
    return snapshot;
  }
  private get version(){return this.identity+':'+this.revision;}
  state(){
    const snapshot=this.synchronize(),project=snapshot.project,clock=this.engine.timelineState();
    return {revision:this.version,project:project?{id:project.id,name:project.name}:null,
      selectedSceneId:project?.activePluginId??null,scenes:project?.plugins.map(scene=>({id:scene.id,name:scene.name,pluginId:scene.pluginId,color:scene.color}))??[],
      playback:{time:clock.time,duration:clock.duration,playing:!clock.paused},audio:project?.audio?{name:project.audio.name,duration:project.audio.duration}:null,
      busy:snapshot.busy,exporting:snapshot.exporting||this.engine.exporting,dirty:snapshot.dirty,saveStatus:snapshot.status};
  }
  async execute(input:ApplicationRequest):Promise<unknown>{
    const request=parseApplicationRequest(input.name,input.arguments);
    if(request.name==='get_application_state')return this.state();
    const snapshot=this.synchronize(),project=snapshot.project,args=request.arguments;
    if(!project||project.id!==args.projectId)throw new Error('The requested project is not open in this browser. Call get_application_state.');
    if(request.name==='get_scene'){
      const scene=project.plugins.find(scene=>scene.id===request.arguments.sceneId);
      if(!scene)throw new Error('Scene does not exist in this project.');
      const time=this.engine.timelineState().time,selected=scene.id===project.activePluginId;
      const evaluated={...scene.state.controls};
      for(const [id,lane] of Object.entries(scene.automation))evaluated[id]=automationAt(lane,time);
      const controls=selected&&!snapshot.busy&&!snapshot.exporting&&!this.engine.exporting?(this.engine.describeControls?.()??[]):[];
      // Live controls include discretization and the complete selected instance.
      if(selected)for(const control of controls)evaluated[control.id]=control.value;
      return {revision:this.version,projectId:project.id,id:scene.id,name:scene.name,pluginId:scene.pluginId,selected,
        time,camera:scene.state.camera,motion:{rotation:scene.state.rotation,orbit:scene.state.orbit,insideOrbit:scene.state.insideOrbit},
        baseParameters:scene.state.controls,evaluatedParameters:evaluated,automation:scene.automation,cuts:project.cuts.filter(cut=>cut.sceneId===scene.id),
        controls,parameterDefinitions:pluginFor(scene.pluginId)?.parameters??[]};
    }
    if(request.arguments.expectedRevision!==this.version)throw new Error('Application state changed. Call get_application_state/get_scene and retry with the new revision.');
    if(snapshot.busy||snapshot.exporting||this.engine.exporting)throw new Error('Application controls are locked during loading or export.');
    switch(request.name){
      case 'select_scene':{
        if(!project.plugins.some(scene=>scene.id===request.arguments.sceneId))throw new Error('Scene does not exist.');
        this.session.selectPlugin(request.arguments.sceneId);break;
      }
      case 'set_scene_parameters':{
        if(project.activePluginId!==request.arguments.sceneId)throw new Error('Select this scene before editing its controls.');
        if(!pluginFor(project.plugins.find(scene=>scene.id===request.arguments.sceneId)!.pluginId))throw new Error('This scene plugin is not installed.');
        if(!this.engine.setParameters)throw new Error('Renderer does not support application tools. Reload Rama.');
        this.engine.setParameters(request.arguments.values);this.session.capture();break;
      }
      case 'seek':{
        const clock=this.engine.timelineState();
        if(!project.audio||clock.duration<=0||request.arguments.time>clock.duration)throw new Error('Seek time is outside the loaded audio.');
        if(!this.engine.seek)throw new Error('Renderer does not support seeking.');
        this.engine.seek(request.arguments.time);this.session.followApplicationTimeline();break;
      }
      case 'set_playback':{
        if(request.arguments.playing&&!project.audio)throw new Error('Import audio before playing.');
        if(!this.engine.setPlaying)throw new Error('Renderer does not support playback tools.');
        if(request.arguments.playing)this.session.followApplicationTimeline();
        await this.engine.setPlaying(request.arguments.playing);break;
      }
    }
    this.revision++;
    return this.state();
  }
}
