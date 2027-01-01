import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { renderConfigReference, renderConfigValidator, renderDefaultConfig, renderLayoutGolden } from './columns-source.mjs';

const write = (path, text) => {
  const target = new URL(`../${path}`, import.meta.url);
  mkdirSync(new URL('./', target), { recursive: true });
  writeFileSync(target, text);
  console.log(`wrote ${path}`);
};

const defaults = readFileSync(new URL('../config/default.yaml', import.meta.url), 'utf8');
write('src/config/default-config.generated.ts', renderDefaultConfig(defaults));
write('src/config/validate-config.generated.js', renderConfigValidator());
write('docs/command/config-reference.yaml', await renderConfigReference(defaults));
const { DEFAULT_LAYOUT } = await import('../src/config/columns.ts');
write('test/golden/default-layout.json', renderLayoutGolden(DEFAULT_LAYOUT));
