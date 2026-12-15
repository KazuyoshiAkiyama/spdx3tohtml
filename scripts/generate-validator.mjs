import { writeFileSync } from 'node:fs';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { _, _Code } from 'ajv/dist/compile/codegen/code.js';
import standaloneCode from 'ajv/dist/standalone/index.js';
import schemaJson from '../schema/spdx-json-schema-3.0.1.json' with { type: 'json' };
import openvexJson from '../schema/openvex_json_schema_0.2.0.json' with { type: 'json' };
import { renderSchemaFacts } from './schema-facts.mjs';

const ajv = new Ajv2020({ allErrors: true, strict: false, code: { source: true, esm: true } });
const validate = ajv.compile(schemaJson);
// Ajv copies the errors so far with concat after each failed branch, and AnyClass tries 78 branches for each member: append in place instead.
const CONCAT = /vErrors = vErrors === null \? (validate\d+)\.errors : vErrors\.concat\(\1\.errors\);/g;
const code = standaloneCode(ajv, validate).replace(CONCAT, 'if(vErrors === null){vErrors = $1.errors;}else {for(const e of $1.errors){vErrors.push(e);}}');
writeFileSync(new URL('../src/model/validate-spdx.generated.js', import.meta.url), code);
console.log('wrote src/model/validate-spdx.generated.js');
writeFileSync(new URL('../src/model/schema-facts.generated.ts', import.meta.url), renderSchemaFacts(schemaJson));
console.log('wrote src/model/schema-facts.generated.ts');

// Ajv compares every pair of items for uniqueItems, which takes 14 seconds for 20,000 statements, and it makes the generated code require a module of Ajv. One set of canonical texts takes the place of both.
const CANONICAL = new _Code('(function text(v){return v===null||typeof v!=="object"?JSON.stringify(v):Array.isArray(v)?"["+v.map(text).join()+"]":"{"+Object.keys(v).sort().map((k)=>JSON.stringify(k)+":"+text(v[k])).join()+"}"})');
const openvex = new Ajv2020({ strict: false, validateFormats: false, code: { source: true, esm: true } });
openvex.removeKeyword('uniqueItems');
openvex.addKeyword({ keyword: 'uniqueItems', type: 'array', schemaType: 'boolean', error: { message: 'must NOT have duplicate items' }, code: (cxt) => cxt.fail(_`new Set(${cxt.data}.map(${CANONICAL})).size < ${cxt.data}.length`) });
const openvexCode = standaloneCode(openvex, openvex.compile(openvexJson));
if (openvexCode.includes('require(')) throw new Error('The OpenVEX validator requires a module');
writeFileSync(new URL('../src/cli/validate-openvex.generated.js', import.meta.url), openvexCode);
console.log('wrote src/cli/validate-openvex.generated.js');
