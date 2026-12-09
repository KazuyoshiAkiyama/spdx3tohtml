import { writeFileSync } from 'node:fs';
import { Ajv2020 } from 'ajv/dist/2020.js';
import standaloneCode from 'ajv/dist/standalone/index.js';
import schemaJson from '../schema/spdx-json-schema-3.0.1.json' with { type: 'json' };
import { renderSchemaFacts } from './schema-facts.mjs';

const ajv = new Ajv2020({ allErrors: true, strict: false, code: { source: true, esm: true } });
const validate = ajv.compile(schemaJson);
const code = standaloneCode(ajv, validate);
writeFileSync(new URL('../src/model/validate-spdx.generated.js', import.meta.url), code);
console.log('wrote src/model/validate-spdx.generated.js');
writeFileSync(new URL('../src/model/schema-facts.generated.ts', import.meta.url), renderSchemaFacts(schemaJson));
console.log('wrote src/model/schema-facts.generated.ts');
