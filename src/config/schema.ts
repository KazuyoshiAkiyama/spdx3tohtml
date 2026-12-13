import { COLUMN_LEVELS, GRID_TABS } from '../model/tables.ts';

export const COLUMN_ALIGNS = ['left', 'center', 'right'] as const;

export const COLUMN_CONFIG_SCHEMA = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  additionalProperties: false,
  required: ['version', 'tables'],
  properties: {
    version: { const: 1 },
    tables: {
      type: 'object',
      additionalProperties: false,
      properties: Object.fromEntries(GRID_TABS.map((tab) => [tab, { $ref: '#/$defs/table' }])),
    },
  },
  $defs: {
    table: {
      type: 'object',
      additionalProperties: false,
      required: ['columns'],
      properties: {
        pinned: { type: 'boolean' },
        columns: { type: 'object', minProperties: 1, additionalProperties: { $ref: '#/$defs/settings' } },
      },
    },
    settings: {
      type: 'object',
      additionalProperties: false,
      properties: {
        level: { enum: [...COLUMN_LEVELS] },
        width: { type: 'number', exclusiveMinimum: 0 },
        minWidth: { type: 'number', exclusiveMinimum: 0 },
        maxWidth: { type: 'number', exclusiveMinimum: 0 },
        align: { enum: [...COLUMN_ALIGNS] },
        help: { type: 'string' },
        monospace: { type: 'boolean' },
        wrap: { type: 'boolean' },
      },
    },
  },
};
