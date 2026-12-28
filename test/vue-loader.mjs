import { readFileSync } from 'node:fs';
import { createRequire, stripTypeScriptTypes } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);

export function load(url, context, nextLoad) {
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
