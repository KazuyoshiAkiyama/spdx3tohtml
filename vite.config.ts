import vue from '@vitejs/plugin-vue';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as esbuild from 'esbuild';
import { defineConfig, type Plugin } from 'vite';
import { collectNotices } from './src/notice/collect.ts';

function noticesPlugin(): Plugin {
  return {
    name: 'spdx3tohtml-notices',
    apply: 'build',
    generateBundle() {
      const notices = collectNotices({
        moduleIds: [...this.getModuleIds()],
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

const PART_WORKER = 'virtual:part-worker';

// The worker runs its own small bundle, inlined in app.js as a string, so that Save HTML copies it. dist/part-worker.js is a copy for the size budget and the tests.
function partWorkerPlugin(): Plugin {
  let code = '';
  return {
    name: 'spdx3tohtml-part-worker',
    resolveId: (id) => (id === PART_WORKER ? `\0${PART_WORKER}` : undefined),
    async load(id) {
      if (id !== `\0${PART_WORKER}`) return undefined;
      const built = await esbuild.build({ entryPoints: ['src/app/worker-entry.ts'], bundle: true, minify: true, format: 'iife', target: 'es2022', write: false, metafile: true, legalComments: 'none', logLevel: 'warning' });
      code = built.outputFiles[0]?.text ?? '';
      for (const input of Object.keys(built.metafile.inputs)) this.addWatchFile(resolve(input));
      return `export default ${JSON.stringify(code)};`;
    },
    generateBundle() {
      if (code !== '') this.emitFile({ type: 'asset', fileName: 'part-worker.js', source: code });
    },
  };
}

export default defineConfig(({ command }) => {
  const plugins = [vue(), noticesPlugin(), partWorkerPlugin()];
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
        },
      },
    },
  };
});
