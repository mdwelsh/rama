declare module 'virtual:rama-engine' {
  import type { PluginId, PluginState, Project, AudioAnalysis } from '../shared/project';
  import type {ApplicationControl} from '../shared/application-tools';
  export interface TransitionFrame {
    base(): void;
    layers: { type: string; progress: number; strength?: number; apply(): void }[];
    restore(): void;
  }
  export interface Engine {
    beginTransition(): { state: PluginState; apply(pluginId: PluginId, state: PluginState): void; restore(): void };
    capture(): { state: PluginState; playbackTime: number; clipRange: Project['editor']['clipRange']; highPrecision: boolean };
    applyAutomation(values: Record<string, number>, motion?: Pick<PluginState, 'rotation' | 'orbit' | 'insideOrbit'>, curves?: Project['plugins'][number]['automation']): void;
    applyPlugin(pluginId: PluginId, state: PluginState): void;
    setSceneEnabled(enabled: boolean): void;
    setExportPreparation?(prepare:(start:number,end:number)=>Promise<void>):void;
    setSceneResolver(resolve: (time: number, exporting: boolean) => TransitionFrame | void): void;
    pause(): void;
    setPlaying?(playing:boolean):Promise<void>;
    seek?(time:number):void;
    describeControls?():ApplicationControl[];
    setParameters?(values:Record<string,number|string|boolean>):void;
    setOutput(highPrecision: boolean): void;
    setEditor(editor: Project['editor']): void;
    setAudio(url: string | null): void;
    setAnalysis(analysis: AudioAnalysis | null): void;
    timelineState(): { start: number; end: number; duration: number; time: number; paused: boolean; exporting: boolean };
    setTimelineView(start: number, end: number): void;
    readonly ready: boolean;
    readonly exporting: boolean;
  }
  export function initializeEngine(onChange: (controlId?: string) => void): Engine;
}
