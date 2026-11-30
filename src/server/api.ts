import Fastify from 'fastify';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { z, ZodError } from 'zod';
import { analysisSchema } from '../shared/project.js';
import { ProjectError, ProjectStore } from './projects.js';

export function createApi(store: ProjectStore) {
  const app = Fastify({ bodyLimit: 512 * 1024 * 1024, logger: false });
  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_request, body, done) => done(null, body));
  app.addHook('onRequest', async (request, reply) => {
    const host = request.headers.host ?? '';
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) return reply.code(403).send({ error: 'Rama accepts local connections only.' });
    if (!request.url.startsWith('/api/')) return;
    if (request.headers.origin && request.headers.origin !== `http://${host}`) return reply.code(403).send({ error: 'Cross-origin requests are not allowed.' });
    if (!['GET', 'HEAD'].includes(request.method) && request.headers['x-rama-client'] !== '1') return reply.code(403).send({ error: 'Missing Rama client header.' });
    reply.header('Cache-Control', 'no-store');
  });
  app.setErrorHandler((error, _request, reply) => {
    const status = error instanceof ZodError ? 400 : error.statusCode ?? 500;
    reply.code(status).send({ error: error instanceof ZodError ? `Invalid project data: ${error.issues.map(issue => issue.message).join('; ')}` : status >= 500 ? 'Local file operation failed. Check directory permissions and available disk space.' : error.message });
  });
  app.get('/api/projects', () => store.list());
  app.post('/api/projects', async (request, reply) => {
    const { name } = z.object({ name: z.string().trim().min(1).max(120) }).parse(request.body);
    return reply.code(201).send(await store.create(name));
  });
  app.delete<{Params:{id:string}}>('/api/projects/:id',async(request,reply)=>{
    const {revision}=z.object({revision:z.number().int().nonnegative()}).strict().parse(request.body);
    await store.delete(request.params.id,revision);
    return reply.code(204).send();
  });
  app.get<{ Params: { id: string } }>('/api/projects/:id', request => store.load(request.params.id));
  app.put<{ Params: { id: string } }>('/api/projects/:id', request => store.save(request.params.id, request.body));
  app.patch<{ Params: { id: string } }>('/api/projects/:id', request => {
    const { name, revision } = z.object({ name: z.string().trim().min(1).max(120), revision: z.number().int().nonnegative() }).parse(request.body);
    return store.renameProject(request.params.id, name, revision);
  });
  app.post<{ Params: { id: string } }>('/api/projects/:id/duplicate', async (request, reply) => {
    const { revision } = z.object({ revision: z.number().int().nonnegative() }).parse(request.body);
    return reply.code(201).send(await store.duplicate(request.params.id, revision));
  });
  app.post<{ Params: { id: string }; Querystring: { name: string; duration: string } }>('/api/projects/:id/audio', async request => {
    const name = z.string().min(1).max(255).parse(request.query.name);
    const duration = z.coerce.number().positive().max(86400).parse(request.query.duration);
    return store.importAudio(request.params.id, name, duration, z.instanceof(Buffer).parse(request.body));
  });
  app.get<{ Params: { id: string } }>('/api/projects/:id/audio', async (request, reply) => {
    const project = await store.load(request.params.id);
    if (!project.audio) throw new ProjectError('No audio has been imported.', 404);
    const filename = path.join(store.directory(project.id), project.audio.file);
    let size: number;
    try { size = (await stat(filename)).size; } catch { throw new ProjectError('The project audio file is missing. Import it again.', 404); }
    const types: Record<string, string> = { mp3: 'audio/mpeg', wav: 'audio/wav', flac: 'audio/flac', ogg: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac', opus: 'audio/ogg', webm: 'audio/webm' };
    reply.type(types[path.extname(filename).slice(1)]).header('Accept-Ranges', 'bytes');
    if (request.headers.range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range);
      if (!match || (!match[1] && !match[2])) return reply.code(416).header('Content-Range', `bytes */${size}`).send();
      const suffix = !match[1];
      const start = suffix ? Math.max(0, size - Number(match[2])) : Number(match[1]);
      const end = suffix || !match[2] ? size - 1 : Math.min(size - 1, Number(match[2]));
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= size) return reply.code(416).header('Content-Range', `bytes */${size}`).send();
      return reply.code(206).header('Content-Range', `bytes ${start}-${end}/${size}`).header('Content-Length', end - start + 1).send(createReadStream(filename, { start, end }));
    }
    return reply.header('Content-Length', size).send(createReadStream(filename));
  });
  app.get<{ Params: { id: string; hash: string } }>('/api/projects/:id/analysis/:hash', async (request, reply) => {
    const { metadata, samples } = await store.analysis(request.params.id, request.params.hash);
    return reply.header('X-Rama-Analysis', JSON.stringify(metadata)).type('application/octet-stream').send(samples);
  });
  app.put<{ Params: { id: string; hash: string } }>('/api/projects/:id/analysis/:hash', async (request, reply) => {
    let metadata;
    try { metadata = analysisSchema.parse(JSON.parse(String(request.headers['x-rama-analysis']))); }
    catch { throw new ProjectError('Invalid audio analysis metadata.'); }
    await store.cacheAnalysis(request.params.id, request.params.hash, metadata, z.instanceof(Buffer).parse(request.body));
    return reply.code(204).send();
  });
  app.get<{ Params: { id: string; hash: string } }>('/api/projects/:id/waveform/:hash', request => store.waveform(request.params.id, request.params.hash));
  app.put<{ Params: { id: string; hash: string } }>('/api/projects/:id/waveform/:hash', async (request, reply) => {
    await store.cacheWaveform(request.params.id, request.params.hash, request.body);
    return reply.code(204).send();
  });
  return app;
}
