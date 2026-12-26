import { existsSync, readFileSync } from 'node:fs';
import { createRequire, stripTypeScriptTypes } from 'node:module';
import { fileURLToPath } from 'node:url';
import { REPLACED } from './support/replaced.ts';
import { PART_WORKER_FILE, PART_WORKER_MODULE as PART_WORKER } from '../src/app/part-worker-asset.ts';

const PART_WORKER_BUNDLE = new URL(`../dist/${PART_WORKER_FILE}`, import.meta.url);

function partWorkerSource() {
  if (!existsSync(PART_WORKER_BUNDLE)) throw new Error(`dist/${PART_WORKER_FILE} is missing: run vite build first`);
  return readFileSync(PART_WORKER_BUNDLE, 'utf8');
}

const fileUrl = (path) => new URL(`../${path}`, import.meta.url).href;
const replaced = Object.fromEntries(process.env.PAGE === 'kernel' ? Object.entries(REPLACED).map(([path, by]) => [fileUrl(path), fileUrl(by)]) : []);

export function resolve(specifier, context, nextResolve) {
  if (specifier === PART_WORKER) return { url: PART_WORKER, shortCircuit: true };
  const found = nextResolve(specifier, context);
  return { ...found, url: replaced[found.url] ?? found.url };
}

const require = createRequire(import.meta.url);

export function load(url, context, nextLoad) {
  if (url === PART_WORKER) return { format: 'module', source: `export default ${JSON.stringify(partWorkerSource())};`, shortCircuit: true };
  if (url.startsWith('file:') && url.endsWith('.css')) return { format: 'module', source: '', shortCircuit: true };
  if (!url.startsWith('file:') || !url.split('?')[0].endsWith('.vue')) return nextLoad(url, context);
  // Most test files import no .vue file, so the compiler loads with the first one.
  const { compileScript, parse } = require('@vue/compiler-sfc');
  const filename = fileURLToPath(url);
  const source = readFileSync(filename, 'utf8');
  const parsed = parse(source, { filename });
  if (parsed.errors.length > 0) throw parsed.errors[0];
  if (!parsed.descriptor.scriptSetup || !parsed.descriptor.template) {
    throw new Error(`Expected script setup and a template in ${filename}`);
  }
  const compiled = compileScript(parsed.descriptor, {
    id: filename,
    inlineTemplate: true,
    isProd: true,
    sourceMap: false,
    templateOptions: { filename, id: filename, isProd: true },
  });
  return {
    format: 'module',
    source: stripTypeScriptTypes(compiled.content, { mode: 'strip' }),
    shortCircuit: true,
  };
}
