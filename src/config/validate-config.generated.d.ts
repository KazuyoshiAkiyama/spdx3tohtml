import type { ValidateFunction } from 'ajv';
import type { ColumnConfig } from './schema.ts';

declare const validate: ValidateFunction<ColumnConfig>;
export default validate;
