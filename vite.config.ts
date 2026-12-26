import vue from '@vitejs/plugin-vue';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { defineConfig, type Plugin } from 'vite';
import { bundle, noticeFiles, slashed } from './scripts/bundle.ts';
import { PART_WORKER_FILE, PART_WORKER_MODULE } from './src/app/part-worker-asset.ts';
import { IMAGE_ID, KERNEL_ID } from './src/html/documents.ts';
import { escapeEmbeddedSource } from './src/html/escape.ts';
import { GRAPH_SCRIPT, VALIDATOR_SCRIPT } from './src/html/page.ts';
import { collectNotices } from './src/notice/collect.ts';
import { withoutParts } from './src/parts/index.ts';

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

// The code that the page contains as text and runs when it first needs it.
const TEXT_SCRIPTS = [
  { ...GRAPH_SCRIPT, entry: 'src/app/graph.ts' },
  { ...VALIDATOR_SCRIPT, entry: 'src/model/validate-spdx.generated.js' },
];

const buildTextScripts = () => TEXT_SCRIPTS.map(({ file, global, id, entry }) => ({ file, id, ...buildIife(entry, { globalName: global, charset: 'ascii' }) }));

function noticesPlugin(textInputs: readonly string[]): Plugin {
  return {
    name: 'spdx3tohtml-notices',
    apply: 'build',
    generateBundle() {
      const notices = collectNotices({
        moduleIds: [...this.getModuleIds(), ...textInputs.map(slashed)],
        root: slashed('.'),
        source: noticeFiles,
      });
      this.emitFile({ type: 'asset', fileName: 'notices.json', source: JSON.stringify(notices) });
    },
  };
}

// dist/part-worker.js is a copy for the size limit and the tests.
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

function textScriptsPlugin(built: ReturnType<typeof buildTextScripts>): Plugin {
  return {
    name: 'spdx3tohtml-text-scripts',
    generateBundle() {
      for (const { file, text } of built) this.emitFile({ type: 'asset', fileName: file, source: text });
    },
    // Only the dev server has an index.html. It builds again for each request, so a reload shows an edit of their code.
    transformIndexHtml: () => buildTextScripts().map(({ id, text }) => ({ tag: 'script', attrs: { type: 'text/plain', id }, children: escapeEmbeddedSource(text), injectTo: 'body' as const })),
  };
}

// Only the dev server has an index.html. It makes the data of the page on the kernel again for each request.
function kernelPagePlugin(): Plugin {
  return {
    name: 'spdx3tohtml-kernel-page',
    async transformIndexHtml(html) {
      const { encode } = await import('./src/kernel/node.ts');
      const data = { [KERNEL_ID]: gzipSync(readFileSync('kernel/kernel.wasm')), [IMAGE_ID.main]: gzipSync(encode([readFileSync('fixtures/minimum-elements.spdx.json')]).image) };
      const tags = Object.entries(data).map(([id, bytes]) => ({ tag: 'script', attrs: { type: 'text/plain', id }, children: bytes.toString('base64'), injectTo: 'body-prepend' as const }));
      return { html: withoutParts(html).replace('/src/app/main.ts', '/src/app/start.ts'), tags };
    },
  };
}

// PAGE=kernel builds or serves the page on the kernel, into the folder of the command that writes it.
const ON_KERNEL = process.env['PAGE'] === 'kernel';

export default defineConfig(({ command }) => {
  const textScripts = buildTextScripts();
  const plugins = [vue(), textScriptsPlugin(textScripts), noticesPlugin(textScripts.flatMap(({ inputs }) => inputs)), inlinePartWorkerPlugin()];
  const define = {
    'process.env.NODE_ENV': JSON.stringify(command === 'serve' ? 'development' : 'production'),
  };
  if (command === 'serve') {
    return {
      plugins: ON_KERNEL ? [...plugins, kernelPagePlugin()] : plugins,
      define,
      server: { host: '127.0.0.1' },
    };
  }
  return {
    plugins,
    define,
    build: {
      target: 'es2022',
      outDir: ON_KERNEL ? 'dist-kernel' : 'dist',
      emptyOutDir: !ON_KERNEL,
      sourcemap: false,
      cssCodeSplit: false,
      modulePreload: false,
      lib: {
        entry: resolve(ON_KERNEL ? 'src/app/start.ts' : 'src/app/main.ts'),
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
