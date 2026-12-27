import type { ValidateFunction } from 'ajv';
import { VALIDATOR_SCRIPT } from '../html/page.ts';
import { runScript } from './graph-script.ts';

declare global {
  var Spdx3ToHtmlValidator: typeof import('../model/validate-spdx.generated.js') | undefined;
}

// `code` runs when the first validation starts.
export const validatorLoader = (code: string) => (): ValidateFunction => {
  if (!globalThis[VALIDATOR_SCRIPT.global]) runScript(code);
  return globalThis[VALIDATOR_SCRIPT.global]!.default;
};
