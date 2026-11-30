import { analysisSchema, audioSchema, projectSchema, type AnalysisMetadata, type AudioAnalysis, type Project, type ProjectSummary } from '../shared/project';
import { waveformSchema, type Waveform } from '../shared/waveform';

async function request(url: string, init: RequestInit = {}) {
  const response = await fetch(url, { ...init, headers: { 'X-Rama-Client': '1', ...init.headers } });
  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: `Request failed (${response.status})` }));
    throw new Error(error.error ?? `Request failed (${response.status})`);
  }
  return response;
}
export interface ProjectRepository {
  list(): Promise<{ projects: ProjectSummary[]; errors: string[]; directory: string }>;
  create(name: string): Promise<Project>;
  load(id: string): Promise<Project>;
  save(project: Project): Promise<Project>;
  renameProject(id: string, name: string, revision: number): Promise<Project>;
  duplicate(id: string, revision: number): Promise<Project>;
  delete(id:string,revision:number):Promise<void>;
}
export class LocalProjectRepository implements ProjectRepository {
  async list() { return (await request('/api/projects')).json() as Promise<{ projects: ProjectSummary[]; errors: string[]; directory: string }>; }
  async create(name: string) { return projectSchema.parse(await (await request('/api/projects', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) })).json()); }
  async load(id: string) { return projectSchema.parse(await (await request(`/api/projects/${id}`)).json()); }
  async save(project: Project) { return projectSchema.parse(await (await request(`/api/projects/${project.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(project) })).json()); }
  async renameProject(id: string, name: string, revision: number) { return projectSchema.parse(await (await request(`/api/projects/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, revision }) })).json()); }
  async duplicate(id: string, revision: number) { return projectSchema.parse(await (await request(`/api/projects/${id}/duplicate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revision }) })).json()); }
  async delete(id:string,revision:number) { await request(`/api/projects/${id}`,{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision})}); }
  audioUrl(project: Project) { return project.audio ? `/api/projects/${project.id}/audio?hash=${project.audio.hash}` : null; }
  async importAudio(id: string, file: File, duration: number) {
    return audioSchema.parse(await (await request(`/api/projects/${id}/audio?${new URLSearchParams({ name: file.name, duration: String(duration) })}`, {
      method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file,
    })).json());
  }
  async cacheAnalysis(id: string, hash: string, analysis: AudioAnalysis) {
    const { samples, ...metadata } = analysis;
    await request(`/api/projects/${id}/analysis/${hash}`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream', 'X-Rama-Analysis': JSON.stringify(metadata) }, body: samples });
  }
  async analysis(id: string, hash: string): Promise<AudioAnalysis | null> {
    const response = await fetch(`/api/projects/${id}/analysis/${hash}`);
    if (response.status === 404) return null;
    if (!response.ok) throw new Error('Unable to load cached audio analysis.');
    const metadata: AnalysisMetadata = analysisSchema.parse(JSON.parse(response.headers.get('X-Rama-Analysis') ?? 'null'));
    const samples = new Uint8Array(await response.arrayBuffer());
    return samples.length === metadata.frames * metadata.bands ? { ...metadata, samples } : null;
  }
  async cacheWaveform(id: string, hash: string, waveform: Waveform) {
    // A regenerable cache must not block the waveform or an audio import when
    // disk writes fail, or while an older local dev server is still running.
    try {
      const response = await fetch(`/api/projects/${id}/waveform/${hash}`, { method: 'PUT', headers: { 'X-Rama-Client': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(waveform) });
      return response.ok;
    } catch { return false; }
  }
  async waveform(id: string, hash: string): Promise<Waveform | null> {
    const response = await fetch(`/api/projects/${id}/waveform/${hash}`);
    if (response.status === 404) return null;
    if (!response.ok) throw new Error('Unable to load the audio waveform.');
    const parsed = waveformSchema.safeParse(await response.json().catch(() => null));
    return parsed.success ? parsed.data : null;
  }
}
