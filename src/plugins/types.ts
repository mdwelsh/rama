import type { AudioAnalysis, PluginState } from '../shared/project.js';
import type { createCylinderController } from './shared/cylinder-controller.js';
import type { createSpectrumRuntime } from './shared/audio-runtime.js';

export type Parameter = { id: string; name: string; pluginId: string; min: number; max: number; step: number };
export type Control = Omit<HTMLElement, 'oninput' | 'onchange' | 'onclick' | 'onkeydown'> & {
  value: string | number; checked: boolean; disabled: boolean; min: string | number; max: string | number; step: string;
  options: Iterable<{ value: string }>; oninput(): void; onchange(): void; onclick(): void;
  onkeydown: (event: KeyboardEvent) => void;
};
export interface ControllerHost {
  settings: Record<string, number>;
  $(id: string): Control;
  music: HTMLAudioElement;
  canvas: HTMLCanvasElement;
  exportState: { active: boolean; time: number };
  isSceneEnabled(): boolean;
  notify(): void;
  controlReadout(id: string): string;
}
export type Beat = { pulse: number; wave: number; radius: number; id: number; age?: number; strength?: number };
export type Program = { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> };
export type RenderTarget = { texture: WebGLTexture; fbo: WebGLFramebuffer; width: number; height: number; maskTexture?: WebGLTexture };
export interface SceneFrame {
  cylinderMode: boolean; silhouette: boolean; interiorOpaque: boolean;
  // Enable the second framebuffer output only for shaders that write occupancy.
  writesMask: boolean;
  beat: Beat; effect: string; impact: number; flow: string;
  size: number; glow: number; sides: number; outlineBrightness: number; outlineDiffusion: number;
  echoes: number; echoSpacing: number; raster: boolean; rasterDensity: number;
}
export function sceneFrame(overrides: Partial<SceneFrame> = {}): SceneFrame {
  return { cylinderMode: true, silhouette: false, interiorOpaque: false, writesMask: false,
    beat: { pulse: 0, wave: 0, radius: 0, id: 0 }, effect: 'off', impact: 0, flow: 'inward',
    size: 1, glow: 0, sides: 0, outlineBrightness: 0, outlineDiffusion: 4,
    echoes: 1, echoSpacing: 1, raster: false, rasterDensity: 360, ...overrides };
}
export interface SceneControlContext {
  settings: Record<string,number>;
  $(id:string):Control;
  time:number;
  integrateControl(id:string,from:number,to:number):number;
}
export interface RenderServices {
  gl: WebGL2RenderingContext;
  program(vertex: string, fragment: string, uniforms: string[]): Program;
  screenVAO: WebGLVertexArrayObject;
  bindTexture(texture: WebGLTexture, unit: number): void;
  settings: Record<string, number>;
  $(id: string): Control;
  cylinder: ReturnType<typeof createCylinderController>;
  spectrum: ReturnType<typeof createSpectrumRuntime>;
  isExporting(): boolean;
  integrateControl(id:string,from:number,to:number):number;
}
export interface SceneRenderer {
  frame(time: number): SceneFrame;
  draw(time: number, width: number, height: number, frame: SceneFrame): void;
  environment?(program: Program, time: number): void;
  drawLasers?(time: number, width: number, height: number, frame: SceneFrame, occupancy: WebGLTexture): boolean;
  dispose(): void;
}
export interface ScenePlugin {
  id: string; name: string; description: string; needsAudioAnalysis: boolean; settingsVersion: 1;
  family: string; panelId: string; order: number;
  parameters: readonly Parameter[];
  defaults?: PluginState['controls'];
  controlsHtml?: string;
  numericDefaults?: Readonly<Record<string,number>>;
  prepare?(): Promise<void>;
  prepareState?(state:PluginState):Promise<void>;
  updateControls?(services: SceneControlContext): void;
  captureState?(): Partial<PluginState>;
  restoreState?(state:PluginState,services:SceneControlContext):void;
  createRenderer(services: RenderServices): SceneRenderer;
}
export type Analysis = AudioAnalysis;
