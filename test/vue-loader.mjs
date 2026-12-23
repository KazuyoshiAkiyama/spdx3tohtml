import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { fileURLToPath } from 'node:url';
import { compileScript, parse } from '@vue/compiler-sfc';

const PART_WORKER = 'virtual:part-worker';

// Vite builds the worker bundle that app.js inlines. A test reads the copy in dist, which the build writes before the tests.
export const resolve = (specifier, context, nextResolve) => (specifier === PART_WORKER ? { url: PART_WORKER, shortCircuit: true } : nextResolve(specifier, context));

export async function load(url, context, nextLoad) {
  if (url === PART_WORKER) return { format: 'module', source: `export default ${JSON.stringify(readFileSync(new URL('../dist/part-worker.js', import.meta.url), 'utf8'))};`, shortCircuit: true };
  if (url.startsWith('file:') && url.endsWith('.css')) return { format: 'module', source: '', shortCircuit: true };
  if (!url.startsWith('file:') || !url.split('?')[0].endsWith('.vue')) return nextLoad(url, context);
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
