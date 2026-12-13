import { readFileSync, writeFileSync } from 'node:fs';
import { renderConfigValidator, renderDefaultConfig } from './columns-source.mjs';

writeFileSync(new URL('../src/config/default-config.generated.ts', import.meta.url), renderDefaultConfig(readFileSync(new URL('../config/default.yaml', import.meta.url), 'utf8')));
console.log('wrote src/config/default-config.generated.ts');
writeFileSync(new URL('../src/config/validate-config.generated.js', import.meta.url), renderConfigValidator());
console.log('wrote src/config/validate-config.generated.js');
