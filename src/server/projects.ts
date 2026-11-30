import { mkdir, readFile, readdir, rename, writeFile, open, stat, copyFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { ANALYSIS_VERSION, analysisSchema, createProject, projectSchema, type AudioAsset, type AnalysisMetadata, type Project } from '../shared/project.js';
import { WAVEFORM_VERSION, waveformSchema } from '../shared/waveform.js';

export class ProjectError extends Error {
  constructor(message: string, public statusCode = 400) { super(message); }
}
const validId = z.string().uuid();
const validHash = z.string().regex(/^[a-f0-9]{64}$/);

// Serialize mutations per project. A rejected write must never block later saves.
export class ProjectStore {
  private writes = new Map<string, Promise<unknown>>();
  constructor(readonly root: string) {}
  directory(id: string) { return path.join(this.root, validId.parse(id)); }
  private async locked<T>(id: string, action: () => Promise<T>): Promise<T> {
    const pending = (this.writes.get(id) ?? Promise.resolve()).catch(() => {}).then(action);
    this.writes.set(id, pending);
    try { return await pending; } finally { if (this.writes.get(id) === pending) this.writes.delete(id); }
  }
  private async atomic(filename: string, data: string | Uint8Array) {
    const temporary = `${filename}.${randomUUID()}.tmp`;
    const handle = await open(temporary, 'wx');
    try { await handle.writeFile(data); await handle.sync(); } finally { await handle.close(); }
    await rename(temporary, filename);
  }
  async delete(id: string, revision: number): Promise<void> {
    validId.parse(id);z.number().int().nonnegative().parse(revision);
    await this.locked(id, async()=>{
      const project=await this.load(id);
      if(project.revision!==revision)throw new ProjectError('Project changed in another window. Reopen it before deleting.',409);
      await rm(this.directory(id),{recursive:true});
    });
  }
  async list() {
    await mkdir(this.root, { recursive: true });
    const entries = await readdir(this.root, { withFileTypes: true });
    const projects = [], errors: string[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || !validId.safeParse(entry.name).success) continue;
      try {
        const { id, name, updatedAt, revision } = await this.load(entry.name);
        projects.push({ id, name, updatedAt, revision });
      } catch { errors.push(`${entry.name}: cannot read project.rama.json`); }
    }
    return { projects: projects.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), errors, directory: this.root };
  }
  async load(id: string): Promise<Project> {
    let contents: string;
    try { contents = await readFile(path.join(this.directory(id), 'project.rama.json'), 'utf8'); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new ProjectError('Project not found.', 404);
      throw error;
    }
    try {
      const project = projectSchema.parse(JSON.parse(contents));
      if (project.id !== id) throw new Error('ID mismatch');
      return project;
    } catch { throw new ProjectError('This project is invalid or uses an unsupported version. Its file has been left untouched.', 422); }
  }
  async create(name: string) {
    const project = createProject(name), dir = this.directory(project.id);
    await mkdir(path.join(dir, 'assets'), { recursive: true });
    await mkdir(path.join(dir, 'cache'), { recursive: true });
    await this.atomic(path.join(dir, 'project.rama.json'), JSON.stringify(project, null, 2) + '\n');
    return project;
  }
  async renameProject(id: string, name: string, revision: number) {
    const current = await this.load(id);
    return this.save(id, { ...current, name, revision });
  }
  async duplicate(id: string, revision: number) {
    return this.locked(id, async () => {
      const source = await this.load(id);
      if (source.revision !== revision) throw new ProjectError('This project changed in another window. Refresh the project list before duplicating.', 409);
      const names = new Set((await this.list()).projects.map(project => project.name));
      let name = '', number = 1;
      do {
        const suffix = number === 1 ? ' copy' : ` copy ${number}`;
        name = source.name.slice(0, 120 - suffix.length) + suffix;
        number++;
      } while (names.has(name));
      const now = new Date().toISOString();
      const project = projectSchema.parse({ ...source, id: randomUUID(), name, revision: 0, createdAt: now, updatedAt: now });
      const staging = path.join(this.root, `.duplicate-${project.id}.tmp`);
      await mkdir(staging);
      try {
        await mkdir(path.join(staging, 'assets'));
        await mkdir(path.join(staging, 'cache'));
        if (source.audio) {
          // Copy bytes into the new project, never hard-link the source audio.
          await copyFile(path.join(this.directory(id), source.audio.file), path.join(staging, source.audio.file));
          const base = `${source.audio.hash}-${ANALYSIS_VERSION}`;
          for (const filename of [`${base}.bin`, `${base}.json`, `${source.audio.hash}-${WAVEFORM_VERSION}.json`]) {
            // Derived caches are optional; missing or unreadable caches regenerate.
            await copyFile(path.join(this.directory(id), 'cache', filename), path.join(staging, 'cache', filename)).catch(() => {});
          }
        }
        await this.atomic(path.join(staging, 'project.rama.json'), JSON.stringify(project, null, 2) + '\n');
        // Publish only after the manifest and its audio are ready for opening.
        await rename(staging, this.directory(project.id));
        return project;
      } catch (error) {
        await rm(staging, { recursive: true, force: true });
        throw error;
      }
    });
  }
  async save(id: string, input: unknown) {
    const candidate = projectSchema.parse(input);
    if (candidate.id !== id) throw new ProjectError('Project ID cannot change.');
    return this.locked(id, async () => {
      const current = await this.load(id);
      if (candidate.revision !== current.revision) throw new ProjectError('This project changed in another window. Reopen it before saving; your edits are still in this window.', 409);
      if (candidate.audio) {
        try { await stat(path.join(this.directory(id), candidate.audio.file)); }
        catch { throw new ProjectError('Import the audio asset before saving its reference.'); }
      }
      const next = { ...candidate, createdAt: current.createdAt, revision: current.revision + 1, updatedAt: new Date().toISOString() };
      const filename = path.join(this.directory(id), 'project.rama.json');
      await this.atomic(`${filename}.bak`, JSON.stringify(current, null, 2) + '\n');
      await this.atomic(filename, JSON.stringify(next, null, 2) + '\n');
      return next;
    });
  }
  async importAudio(id: string, name: string, duration: number, data: Buffer): Promise<AudioAsset> {
    await this.load(id);
    const extension = path.extname(name).toLowerCase().slice(1);
    if (!['mp3', 'wav', 'flac', 'ogg', 'm4a', 'aac', 'opus', 'webm'].includes(extension)) throw new ProjectError('Choose an MP3, WAV, FLAC, OGG, M4A, AAC, Opus, or WebM audio file.');
    if (!data.length) throw new ProjectError('The audio file is empty.');
    const hash = createHash('sha256').update(data).digest('hex');
    const file = `assets/${hash}.${extension}`;
    await mkdir(path.join(this.directory(id), 'assets'), { recursive: true });
    await this.atomic(path.join(this.directory(id), file), data);
    return { name: path.basename(name).slice(0, 255), hash, file, duration };
  }
  private cachePath(id: string, hash: string) {
    return path.join(this.directory(id), 'cache', `${validHash.parse(hash)}-${ANALYSIS_VERSION}`);
  }
  async cacheAnalysis(id: string, hash: string, metadata: AnalysisMetadata, samples: Buffer) {
    await this.load(id);
    const parsed = analysisSchema.parse(metadata);
    if (samples.length !== parsed.frames * parsed.bands) throw new ProjectError('Invalid spectrum byte count.');
    const base = this.cachePath(id, hash);
    await mkdir(path.dirname(base), { recursive: true });
    await this.locked(id, async () => {
      await this.atomic(`${base}.bin`, samples);
      await this.atomic(`${base}.json`, JSON.stringify(parsed));
    });
  }
  async analysis(id: string, hash: string) {
    const base = this.cachePath(id, hash);
    try {
      const metadata = analysisSchema.parse(JSON.parse(await readFile(`${base}.json`, 'utf8')));
      const samples = await readFile(`${base}.bin`);
      if (samples.length !== metadata.frames * metadata.bands) throw new Error('Bad byte count');
      return { metadata, samples };
    } catch { throw new ProjectError('Audio analysis needs to be generated.', 404); }
  }
  private waveformPath(id: string, hash: string) {
    return path.join(this.directory(id), 'cache', `${validHash.parse(hash)}-${WAVEFORM_VERSION}.json`);
  }
  async cacheWaveform(id: string, hash: string, input: unknown) {
    await this.load(id);
    const waveform = waveformSchema.parse(input), filename = this.waveformPath(id, hash);
    await mkdir(path.dirname(filename), { recursive: true });
    await this.locked(id, () => this.atomic(filename, JSON.stringify(waveform)));
  }
  async waveform(id: string, hash: string) {
    const filename = this.waveformPath(id, hash);
    try { return waveformSchema.parse(JSON.parse(await readFile(filename, 'utf8'))); }
    catch { throw new ProjectError('Audio waveform needs to be generated.', 404); }
  }
}
