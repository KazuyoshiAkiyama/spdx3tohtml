import vue from '@vitejs/plugin-vue';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { bundle } from './scripts/bundle.ts';
import { PART_WORKER_FILE, PART_WORKER_MODULE } from './src/app/part-worker-asset.ts';
import { escapeEmbeddedSource } from './src/html/escape.ts';
import { GRAPH_SCRIPT } from './src/html/page.ts';
import { collectNotices } from './src/notice/collect.ts';

const buildGraphScript = () => bundle({ entryPoints: ['src/app/graph.ts'], bundle: true, minify: true, format: 'iife', globalName: GRAPH_SCRIPT.global, target: 'es2022', write: false, metafile: true, legalComments: 'none', charset: 'ascii', logLevel: 'warning' });

function noticesPlugin(graphInputs: () => readonly string[]): Plugin {
  return {
    name: 'spdx3tohtml-notices',
    apply: 'build',
    generateBundle() {
      const notices = collectNotices({
        moduleIds: [...this.getModuleIds(), ...graphInputs().map((input) => resolve(input).replaceAll('\\', '/'))],
        root: resolve('.').replaceAll('\\', '/'),
        source: {
          read: (path) => {
            try {
              return readFileSync(path, 'utf8');
            } catch {
              return undefined;
            }
          },
          list: (dir) => {
            try {
              return readdirSync(dir);
            } catch {
              return [];
            }
          },
        },
      });
      this.emitFile({ type: 'asset', fileName: 'notices.json', source: JSON.stringify(notices) });
    },
  };
}

// dist/part-worker.js is a copy for the size budget and the tests.
function inlinePartWorkerPlugin(): Plugin {
  let code = '';
  return {
    name: 'spdx3tohtml-inline-part-worker',
    resolveId: (id) => (id === PART_WORKER_MODULE ? `\0${PART_WORKER_MODULE}` : undefined),
    load(id) {
      if (id !== `\0${PART_WORKER_MODULE}`) return undefined;
      const built = bundle({ entryPoints: ['src/app/worker-entry.ts'], bundle: true, minify: true, format: 'iife', target: 'es2022', write: false, metafile: true, legalComments: 'none', logLevel: 'warning' });
      code = built.outputFiles[0]?.text ?? '';
      for (const input of Object.keys(built.metafile.inputs)) this.addWatchFile(resolve(input));
      return `export default ${JSON.stringify(code)};`;
    },
    generateBundle() {
      if (code !== '') this.emitFile({ type: 'asset', fileName: PART_WORKER_FILE, source: code });
    },
  };
}

function graphScriptPlugin(): Plugin & { inputs: () => readonly string[] } {
  let inputs: string[] = [];
  return {
    name: 'spdx3tohtml-graph-script',
    inputs: () => inputs,
    generateBundle() {
      const built = buildGraphScript();
      inputs = Object.keys(built.metafile.inputs);
      this.emitFile({ type: 'asset', fileName: GRAPH_SCRIPT.file, source: built.outputFiles[0]?.text ?? '' });
    },
    transformIndexHtml() {
      const built = buildGraphScript();
      return [{ tag: 'script', attrs: { type: 'text/plain', id: GRAPH_SCRIPT.id }, children: escapeEmbeddedSource(built.outputFiles[0]?.text ?? ''), injectTo: 'body' }];
    },
  };
}

export default defineConfig(({ command }) => {
  const graphScript = graphScriptPlugin();
  const plugins = [vue(), graphScript, noticesPlugin(graphScript.inputs), inlinePartWorkerPlugin()];
  const define = {
    'process.env.NODE_ENV': JSON.stringify(command === 'serve' ? 'development' : 'production'),
  };
  if (command === 'serve') {
    return {
      plugins,
      define,
      server: { host: '127.0.0.1' },
    };
  }
  return {
    plugins,
    define,
    build: {
      target: 'es2022',
      outDir: 'dist',
      emptyOutDir: true,
      sourcemap: false,
      cssCodeSplit: false,
      modulePreload: false,
      lib: {
        entry: resolve('src/app/main.ts'),
        name: 'Spdx3ToHtmlApp',
        formats: ['iife'],
        fileName: () => 'app.js',
        cssFileName: 'app',
      },
      rollupOptions: {
        external: () => false,
        output: {
          assetFileNames: 'app.css',
          // V8 holds a source with any character above U+00FF as two-byte text; docs/size-limits.md
          charset: 'ascii',
        },
      },
    },
  };
});
