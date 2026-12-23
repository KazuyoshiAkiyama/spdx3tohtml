import vue from '@vitejs/plugin-vue';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { bundle } from './scripts/bundle.ts';
import { PART_WORKER_FILE, PART_WORKER_MODULE } from './src/app/part-worker-asset.ts';
import { escapeEmbeddedSource } from './src/html/escape.ts';
import { GRAPH_SCRIPT } from './src/html/page.ts';
import { collectNotices } from './src/notice/collect.ts';

interface Iife {
  text: string;
  inputs: string[];
}

function buildIife(entry: string, extra: Pick<Parameters<typeof bundle>[0], 'globalName' | 'charset'> = {}): Iife {
  const built = bundle({ entryPoints: [entry], bundle: true, minify: true, format: 'iife', target: 'es2022', write: false, metafile: true, legalComments: 'none', logLevel: 'warning', ...extra });
  const text = built.outputFiles[0]?.text ?? '';
  if (text === '') throw new Error(`esbuild wrote no code for ${entry}`);
  return { text, inputs: Object.keys(built.metafile.inputs) };
}

const buildGraphScript = (): Iife => buildIife('src/app/graph.ts', { globalName: GRAPH_SCRIPT.global, charset: 'ascii' });

function noticesPlugin(graphInputs: readonly string[]): Plugin {
  return {
    name: 'spdx3tohtml-notices',
    apply: 'build',
    generateBundle() {
      const notices = collectNotices({
        moduleIds: [...this.getModuleIds(), ...graphInputs.map((input) => resolve(input).replaceAll('\\', '/'))],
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
      const built = buildIife('src/app/worker-entry.ts');
      code = built.text;
      for (const input of built.inputs) this.addWatchFile(resolve(input));
      return `export default ${JSON.stringify(code)};`;
    },
    generateBundle() {
      if (code !== '') this.emitFile({ type: 'asset', fileName: PART_WORKER_FILE, source: code });
    },
  };
}

// The dev server rebuilds the graph script when one of its inputs changes, and reloads the page.
function graphScriptPlugin(initial: Iife): Plugin {
  let graph = initial;
  return {
    name: 'spdx3tohtml-graph-script',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: GRAPH_SCRIPT.file, source: graph.text });
    },
    configureServer(server) {
      server.watcher.on('change', (file) => {
        if (!graph.inputs.some((input) => resolve(input) === resolve(file))) return;
        try {
          graph = buildGraphScript();
        } catch {
          // esbuild has logged the error; the server keeps the last graph script and runs on
          return;
        }
        server.ws.send({ type: 'full-reload' });
      });
    },
    transformIndexHtml: () => [{ tag: 'script', attrs: { type: 'text/plain', id: GRAPH_SCRIPT.id }, children: escapeEmbeddedSource(graph.text), injectTo: 'body' }],
  };
}

export default defineConfig(({ command }) => {
  const graph = buildGraphScript();
  const plugins = [vue(), graphScriptPlugin(graph), noticesPlugin(graph.inputs), inlinePartWorkerPlugin()];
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
