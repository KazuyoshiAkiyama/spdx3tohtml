import { Ajv2020 } from 'ajv/dist/2020.js';
import standaloneCode from 'ajv/dist/standalone/index.js';
import { CORE_SCHEMA, load } from 'js-yaml';
import { COLUMN_CONFIG_SCHEMA } from '../src/config/schema.ts';

export function renderDefaultConfig(yamlText) {
  const config = load(yamlText, { schema: CORE_SCHEMA });
  return `import type { ColumnConfig } from './columns.ts';\n\nexport const DEFAULT_CONFIG: ColumnConfig = ${JSON.stringify(config, null, 2)};\n`;
}

export function renderConfigValidator() {
  const ajv = new Ajv2020({ code: { source: true, esm: true } });
  return standaloneCode(ajv, ajv.compile(COLUMN_CONFIG_SCHEMA));
}
