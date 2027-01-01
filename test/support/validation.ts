import type { ValidateFunction } from 'ajv';
import type { SpdxDocument } from '../../src/model/document.ts';
import validateSpdx from '../../src/model/validate-spdx.generated.js';
import { findingsInChunks, type Findings } from '../../src/model/validate.ts';
import { sourceOf } from '../today/validate.ts';

export function drain<R>(run: Generator<unknown, R>): R {
  for (;;) {
    const step = run.next();
    if (step.done) return step.value;
  }
}

export const loadValidator = (): ValidateFunction => validateSpdx;

export const findings = (doc: SpdxDocument): Findings => drain(findingsInChunks(sourceOf(doc), Infinity, loadValidator));

export const checkModelConformance = (doc: SpdxDocument): Findings['modelIssues'] => findings(doc).modelIssues;

export const validateDocument = (doc: SpdxDocument): Findings['issues'] => findings(doc).issues;
