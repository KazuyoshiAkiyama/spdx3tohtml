import { writeFileSync } from 'node:fs';
import { renderOpenvexValidator, renderSpdxSchemaFacts, renderSpdxValidator } from './validator-source.mjs';

for (const [path, text] of [['src/model/validate-spdx.generated.js', renderSpdxValidator()], ['src/model/schema-facts.generated.ts', renderSpdxSchemaFacts()], ['src/model/validate-openvex.generated.js', renderOpenvexValidator()]]) {
  writeFileSync(new URL(`../${path}`, import.meta.url), text);
  console.log(`wrote ${path}`);
}
