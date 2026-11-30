import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStudioServer } from './app.js';

const development = process.argv.includes('--dev');
const root = development ? fileURLToPath(new URL('../..', import.meta.url)) : fileURLToPath(new URL('../../..', import.meta.url));
const directory = path.resolve(process.env.RAMA_PROJECTS_DIR ?? path.join(root, 'projects'));
const port = Number(process.env.PORT ?? 3000);
const app = await createStudioServer({ root, directory, development });
const address = await app.listen({ host: '127.0.0.1', port });
console.log(`Rama Studio: ${address}\nProjects: ${directory}`);
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { void app.close().then(() => process.exit(0)); });
