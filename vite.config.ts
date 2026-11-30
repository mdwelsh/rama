import { defineConfig } from 'vite';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

// The legacy renderer relies on shared classic-script bindings. Assemble it in
// one module scope until its subsystems can be converted individually to TS.
export default defineConfig({
  build: { outDir: 'dist/client' },
  plugins: [{
    name: 'rama-renderer-adapter',
    resolveId(id) { if (id === 'virtual:rama-engine') return '\0rama-engine'; },
    async load(id) {
      if (id !== '\0rama-engine') return;
      const files = ['cylinder-stars.js', 'floating-cylinder.js', 'visualizer.js', 'video-muxer.js', 'exports.js', 'src/engine/bridge.js'];
      const sources = await Promise.all(files.map(async file => {
        const filename = fileURLToPath(new URL(file, import.meta.url));
        this.addWatchFile(filename);
        return readFile(filename, 'utf8');
      }));
      return `export function initializeEngine(onChange) {\n${sources.join('\n;\n')}\nreturn createStudioBridge(onChange);\n}`;
    },
  }],
});
