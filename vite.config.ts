import {createRequire} from 'node:module';
import { defineConfig } from 'vite';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const require=createRequire(import.meta.url);
// The legacy renderer relies on shared classic-script bindings. Assemble it in
// one module scope until its subsystems can be converted individually to TS.
export default defineConfig({
  build: { outDir: 'dist/client' },
  server:{watch:{ignored:['**/src/plugins/.designer/**']}},
  plugins: [{
    name:'rama-fontpicker',
    resolveId(id){if(id==='virtual:rama-fontpicker')return '\0rama-fontpicker';},
    load(id){
      if(id!=='\0rama-fontpicker')return;
      try{require.resolve('react-fontpicker-ts');}
      catch{this.warn('react-fontpicker-ts is not installed. Run npm install to enable the searchable picker.');return 'export default null;';}
      return "import FontPicker from 'react-fontpicker-ts';import 'react-fontpicker-ts/dist/index.css';export default FontPicker;";
    },
  },{
    name: 'rama-renderer-adapter',
    resolveId(id) { if (id === 'virtual:rama-engine') return '\0rama-engine'; },
    async load(id) {
      if (id !== '\0rama-engine') return;
      const files = ['visualizer.js', 'video-muxer.js', 'exports.js', 'src/engine/bridge.js'];
      const sources = await Promise.all(files.map(async file => {
        const filename = fileURLToPath(new URL(file, import.meta.url));
        this.addWatchFile(filename);
        return readFile(filename, 'utf8');
      }));
      return `import {plugins,pluginFor} from '/src/plugins/registry.ts';
import {createCylinderController} from '/src/plugins/shared/cylinder-controller.ts';
import {createSpectrumRuntime} from '/src/plugins/shared/audio-runtime.ts';
import {shapeSource,screenVertex} from '/src/plugins/shared/shaders.ts';
import {starsSource} from '/src/plugins/shared/stars.ts';
import {environmentUniforms} from '/src/plugins/shared/cylinder-renderer.ts';
import {automationIntegral} from '/src/shared/automation.ts';
export function initializeEngine(onChange) {\n${sources.join('\n;\n')}\nreturn createStudioBridge(onChange);\n}`;
    },
  }],
});
