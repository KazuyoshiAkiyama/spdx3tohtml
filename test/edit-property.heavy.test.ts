import assert from 'node:assert/strict';
import { editProperty } from './support/edit-property.ts';

const variable = process.env['EDIT_SEEDS'] ?? '8';
const last = Number(variable);
assert.ok(Number.isInteger(last) && last >= 3, `EDIT_SEEDS names the last seed of this file, which starts at seed 3, so it must be a whole number of 3 or more, not ${JSON.stringify(variable)}`);
editProperty(Array.from({ length: last - 2 }, (_, at) => at + 3), 'test/edit-property.heavy.test.ts');
