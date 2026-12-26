import type { ValidateFunction } from 'ajv';
import { modelIssuesInChunks, type ModelIssue } from '../../src/model/conformance.ts';
import type { SpdxDocument } from '../../src/model/document.ts';
import validateSpdx from '../../src/model/validate-spdx.generated.js';
import { schemaIssuesInChunks, type ValidationIssue } from '../../src/model/validate.ts';

export function drain<R>(run: Generator<unknown, R>): R {
  for (;;) {
    const step = run.next();
    if (step.done) return step.value;
  }
}

export const loadValidator = (): ValidateFunction => validateSpdx;

export const checkModelConformance = (doc: SpdxDocument): ModelIssue[] => drain(modelIssuesInChunks(doc, Infinity));

export const validateDocument = (doc: SpdxDocument): ValidationIssue[] => drain(schemaIssuesInChunks(doc, Infinity, loadValidator));
