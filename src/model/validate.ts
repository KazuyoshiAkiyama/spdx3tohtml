import type { ErrorObject, ValidateFunction } from 'ajv';
import { graphOf, type SpdxDocument } from './document.ts';
import type { JsonObject } from './json.ts';
import { RELATIONSHIP_TYPES } from './schema-facts.generated.ts';
import { modelIssuesInChunks, type ModelIssue } from './conformance.ts';

export interface ValidationIssue {
  instancePath: string;
  message: string;
  graphIndex: number | null;
  // The property of the object in @graph, or of the root, that holds the cause.
  field: string | null;
}

const issuesByRoot = new WeakMap<JsonObject, ValidationIssue[]>();

const IN_GRAPH = /^\/@graph\/(\d+)/;

// The schema checks each member by itself, so a part of @graph gives the errors of the whole at shifted indexes.
export function* schemaIssuesInChunks(doc: SpdxDocument, chunk: number, loadValidator: () => ValidateFunction): Generator<number, ValidationIssue[]> {
  const known = issuesByRoot.get(doc.root);
  if (known) return known;
  const validateSpdx = loadValidator();
  const graph = graphOf(doc);
  const inGraph: ValidationIssue[] = [];
  const atRoot: ValidationIssue[] = [];
  for (let from = 0; from === 0 || from < graph.length; from += chunk) {
    if (from > 0) yield from;
    if (validateSpdx({ ...doc.root, '@graph': graph.slice(from, from + chunk) })) continue;
    const found = (validateSpdx.errors ?? []).map((error) => toIssue(error, from));
    const specific = new Set<number>();
    for (const issue of found) {
      if (issue.graphIndex !== null && !isWrapperError(issue)) specific.add(issue.graphIndex);
    }
    for (const issue of found) {
      if (issue.graphIndex === null) atRoot.push(issue);
      else if (!specific.has(issue.graphIndex) || !isWrapperError(issue)) inGraph.push(issue);
    }
  }
  const root = inGraph.length === 0 ? atRoot : atRoot.filter((issue) => !isWrapperError(issue) && !isRepeatedGraphError(issue));
  const issues = unique([...inGraph, ...root]);
  issuesByRoot.set(doc.root, issues);
  return issues;
}

export interface Findings {
  issues: readonly ValidationIssue[];
  modelIssues: readonly ModelIssue[];
}

export function* allIssuesInChunks(doc: SpdxDocument, chunk: number, loadValidator: () => ValidateFunction): Generator<number, Findings> {
  const issues = yield* schemaIssuesInChunks(doc, chunk, loadValidator);
  const modelIssues = yield* modelIssuesInChunks(doc, chunk);
  return { issues, modelIssues };
}

export function relationshipTypeValues(): string[] {
  return [...RELATIONSHIP_TYPES];
}

const DETAIL_PARAMS = ['unevaluatedProperty', 'missingProperty', 'additionalProperty', 'allowedValues', 'allowedValue', 'pattern'] as const;

function toIssue(error: ErrorObject, from: number): ValidationIssue {
  const at = IN_GRAPH.exec(error.instancePath);
  const below = error.instancePath.slice(at?.[0].length ?? 0);
  const graphIndex = at ? Number(at[1]) + from : null;
  return {
    instancePath: at ? `/@graph/${graphIndex}${below}` : below,
    message: describe(error),
    graphIndex,
    field: below.split('/', 2)[1]?.replaceAll('~1', '/').replaceAll('~0', '~') ?? namedProperty(error.params),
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

function unique(issues: ValidationIssue[]): ValidationIssue[] {
  const seen = new Set<string>();
  return issues.filter((issue) => {
    const mark = `${issue.instancePath}\0${issue.message}`;
    if (seen.has(mark)) return false;
    seen.add(mark);
    return true;
  });
}

// An error inside @graph leaves @graph unevaluated at the root, so the root
// repeats it in this form.
function isRepeatedGraphError(issue: ValidationIssue): boolean {
  return issue.instancePath === '' && issue.message === 'must NOT have unevaluated properties: @graph';
}

const WRAPPER_ERROR = /^must match "(?:then|else|if)" schema$|^must match a schema in anyOf$|^must match exactly one schema in oneOf$|^must be equal to constant: Not a /;

function isWrapperError(issue: ValidationIssue): boolean {
  return WRAPPER_ERROR.test(issue.message);
}

const FIELD_PARAMS = ['missingProperty', 'unevaluatedProperty', 'additionalProperty'] as const;

function namedProperty(params: unknown): string | null {
  if (typeof params !== 'object' || params === null) return null;
  for (const name of FIELD_PARAMS) {
    const value: unknown = Reflect.get(params, name);
    if (typeof value === 'string') return value;
  }
  return null;
}
