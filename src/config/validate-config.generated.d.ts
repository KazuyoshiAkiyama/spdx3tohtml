import type { ValidateFunction } from 'ajv';
import type { ColumnConfig } from './columns.ts';

declare const validate: ValidateFunction<ColumnConfig>;
export default validate;
