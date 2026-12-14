import type { ErrorObject } from 'ajv';
import type { SpdxDocument } from './document.ts';
import type { JsonObject } from './json.ts';
import { RELATIONSHIP_TYPES } from './schema-facts.generated.ts';
import validateSpdx from './validate-spdx.generated.js';

export interface ValidationIssue {
  instancePath: string;
  message: string;
  graphIndex: number | null;
  // The property of the object in @graph, or of the root, that holds the cause.
  field: string | null;
}

const issuesByRoot = new WeakMap<JsonObject, ValidationIssue[]>();

export function validateDocument(doc: SpdxDocument): ValidationIssue[] {
  const known = issuesByRoot.get(doc.root);
  if (known) return known;
  const issues = validateSpdx(doc.root) ? [] : focusIssues((validateSpdx.errors ?? []).map(toIssue));
  issuesByRoot.set(doc.root, issues);
  return issues;
}

export function relationshipTypeValues(): string[] {
  return [...RELATIONSHIP_TYPES];
}

const DETAIL_PARAMS = ['unevaluatedProperty', 'missingProperty', 'additionalProperty', 'allowedValues', 'allowedValue', 'pattern'] as const;

function toIssue(error: ErrorObject): ValidationIssue {
  return {
    instancePath: error.instancePath,
    message: describe(error),
    ...placeOf(error),
  };
}

function describe(error: ErrorObject): string {
  const message = error.message ?? error.keyword;
  const params: unknown = error.params;
  if (typeof params !== 'object' || params === null) return message;
  for (const name of DETAIL_PARAMS) {
    if (!Object.hasOwn(params, name)) continue;
    const value: unknown = Reflect.get(params, name);
    const shown = typeof value === 'string' ? value : JSON.stringify(value);
    if (shown === undefined || message.includes(shown)) continue;
    return `${message}: ${shown}`;
  }
  return message;
}

function focusIssues(issues: ValidationIssue[]): ValidationIssue[] {
  const seen = new Set<string>();
  const unique = issues.filter((issue) => {
    const mark = `${issue.instancePath}\0${issue.message}`;
    if (seen.has(mark)) return false;
    seen.add(mark);
    return true;
  });
  const located = unique.filter((issue) => issue.graphIndex !== null);
  if (located.length === 0) return unique;
  const specific = new Set<number>();
  for (const issue of located) {
    if (issue.graphIndex !== null && !isUmbrella(issue)) specific.add(issue.graphIndex);
  }
  return unique.filter((issue) => {
    if (issue.graphIndex === null) return !isUmbrella(issue) && !isGraphEcho(issue);
    return !specific.has(issue.graphIndex) || !isUmbrella(issue);
  });
}

// An error inside @graph leaves @graph unevaluated at the root, so the root
// repeats it in this form.
function isGraphEcho(issue: ValidationIssue): boolean {
  return issue.instancePath === '' && issue.message === 'must NOT have unevaluated properties: @graph';
}

const UMBRELLA = /^must match "(?:then|else|if)" schema$|^must match a schema in anyOf$|^must match exactly one schema in oneOf$|^must be equal to constant: Not a /;

function isUmbrella(issue: ValidationIssue): boolean {
  return UMBRELLA.test(issue.message);
}

const FIELD_PARAMS = ['missingProperty', 'unevaluatedProperty', 'additionalProperty'] as const;

function placeOf(error: ErrorObject): Pick<ValidationIssue, 'graphIndex' | 'field'> {
  const steps = error.instancePath.split('/').slice(1).map((step) => step.replaceAll('~1', '/').replaceAll('~0', '~'));
  const inGraph = steps[0] === '@graph' && /^\d+$/.test(steps[1] ?? '');
  return {
    graphIndex: inGraph ? Number(steps[1]) : null,
    field: steps[inGraph ? 2 : 0] ?? namedProperty(error.params),
  };
}

function namedProperty(params: unknown): string | null {
  if (typeof params !== 'object' || params === null) return null;
  for (const name of FIELD_PARAMS) {
    const value: unknown = Reflect.get(params, name);
    if (typeof value === 'string') return value;
  }
  return null;
}
