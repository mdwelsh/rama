import path from 'node:path';
import { readFile } from 'node:fs/promises';
import {DesignerService} from './designer/service.js';
import {registerDesigner} from './designer/routes.js';
import {BrowserBroker} from './designer/browser-broker.js';
import {registerApplicationTools} from './designer/application-routes.js';
import { ProjectStore } from './projects.js';
import { createApi } from './api.js';

export async function createStudioServer(options: { root: string; directory: string; development: boolean }) {
  const { root, directory, development } = options;
  const app = createApi(new ProjectStore(directory));
  const browsers=new BrowserBroker(),mcp=registerApplicationTools(app,browsers);
  registerDesigner(app,new DesignerService({pluginsDirectory:path.join(root,'src/plugins'),development,browsers,mcp}));
  if (development) {
    const { createServer } = await import('vite');
    const vite = await createServer({ root, server: { middlewareMode: true, hmr: { server: app.server } } });
    app.all('/*', (request, reply) => {
      reply.hijack();
      vite.middlewares(request.raw, reply.raw, () => { reply.raw.statusCode = 404; reply.raw.end('Not found'); });
    });
    app.addHook('onClose', async () => { await vite.close(); });
  } else {
    const assetsRoot = path.join(root, 'dist/client');
    const mime: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.ttf': 'font/ttf' };
    app.get('/*', async (request, reply) => {
      const pathname = decodeURIComponent(request.url.split('?')[0]);
      const filename = path.resolve(assetsRoot, `.${pathname === '/' ? '/index.html' : pathname}`);
      if (!filename.startsWith(assetsRoot + path.sep)) return reply.code(403).send();
      try { return reply.type(mime[path.extname(filename)] ?? 'application/octet-stream').send(await readFile(filename)); }
      catch { return reply.code(404).send('Not found'); }
    });
  }
  return app;
}
