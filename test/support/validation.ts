import { conforming, type ModelIssue } from '../../src/model/conformance.ts';
import type { SpdxDocument } from '../../src/model/document.ts';
import { validating, type ValidationIssue } from '../../src/model/validate.ts';

export function drain<R>(run: Generator<unknown, R>): R {
  for (;;) {
    const step = run.next();
    if (step.done) return step.value;
  }
}

export const checkModelConformance = (doc: SpdxDocument): ModelIssue[] => drain(conforming(doc, Infinity));

export const validateDocument = (doc: SpdxDocument): ValidationIssue[] => drain(validating(doc, Infinity));
