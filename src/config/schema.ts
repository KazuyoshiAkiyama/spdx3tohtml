import { COLUMN_LEVELS, DEFAULT_COLUMN_WIDTH, type ColumnAlign, type ColumnLevel } from '../model/tables.ts';
import { GRID_TABS, type GridTab } from '../model/tabs.ts';

const COLUMN_ALIGNS = ['left', 'center', 'right'] as const;

export interface ColumnSettings {
  level?: ColumnLevel;
  width?: number;
  minWidth?: number;
  maxWidth?: number;
  align?: ColumnAlign;
  help?: string;
  monospace?: boolean;
  wrap?: boolean;
}

export interface TableSettings {
  pinned?: boolean;
  columns: Record<string, ColumnSettings>;
}

export interface ColumnConfig {
  version: 1;
  tables: Partial<Record<GridTab, TableSettings>>;
}

export const COLUMN_WIDTH_RULES = [
  { setting: 'minWidth', relation: 'greater', bound: 'maxWidth' },
  { setting: 'width', relation: 'less', bound: 'minWidth' },
  { setting: 'width', relation: 'greater', bound: 'maxWidth' },
] as const;

export const COLUMN_CONFIG_SCHEMA = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  additionalProperties: false,
  required: ['version', 'tables'],
  properties: {
    version: { const: 1, description: 'The version of the configuration format. The only value is 1.' },
    tables: {
      type: 'object',
      description: 'One entry for each table that the file changes. A table that the file names is replaced as a whole, pinned included. A table that the file leaves out keeps the default.',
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
        pinned: { type: 'boolean', description: 'Whether the first column stays in view while the table scrolls sideways. Default: true, also when the table is named without it. Only the first column can be pinned; no column has a pin of its own.' },
        columns: { type: 'object', minProperties: 1, description: 'The columns of the table, as a map from a column name to its settings. The order of the map is the order of the columns. A column that is not listed is not shown. Write {} for a column with no setting.', additionalProperties: { $ref: '#/$defs/settings' } },
      },
    },
    settings: {
      type: 'object',
      additionalProperties: false,
      properties: {
        level: { enum: [...COLUMN_LEVELS], description: 'Tints the heading by how much a missing value matters in an SBOM: required is a defect, recommended leaves room to improve, optional is supplementary. Default: unset, and the heading has no tint.' },
        width: { type: 'number', exclusiveMinimum: 0, description: `Width of the column in pixels. Default: ${DEFAULT_COLUMN_WIDTH}.` },
        minWidth: { type: 'number', exclusiveMinimum: 0, description: 'The least width in pixels. Dragging the edge of the heading stops here. Also bounds the default width and the width of the first column on a narrow screen. Default: none.' },
        maxWidth: { type: 'number', exclusiveMinimum: 0, description: 'The greatest width in pixels. Dragging the edge of the heading stops here. Also bounds the default width and the width of the first column on a narrow screen. Default: none.' },
        align: { enum: [...COLUMN_ALIGNS], description: 'Alignment of the cells. Default: right for a number column, left for every other column.' },
        help: { type: 'string', description: 'A line of your own below the hint that the heading shows on hover. The hint is the name and the level of the column. Default: none.' },
        monospace: { type: 'boolean', description: 'Draw the cells in a monospace font. Default: false.' },
        wrap: { type: 'boolean', description: 'Wrap the text of the cells, and let the row grow to hold it. Default: false, and a long text ends with an ellipsis.' },
      },
    },
  },
};
