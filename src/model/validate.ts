import type { ErrorObject } from 'ajv';
import schemaJson from '../../schema/spdx-json-schema-3.0.1.json' with { type: 'json' };
import type { SpdxDocument } from './document.ts';
import { cloneJson } from './json.ts';
import validateSpdx from './validate-spdx.generated.js';

export interface ValidationIssue {
  instancePath: string;
  message: string;
  graphIndex: number | null;
}

export function validateDocument(doc: SpdxDocument): ValidationIssue[] {
  const valid = validateSpdx(cloneJson(doc.root));
  if (valid) return [];
  return (validateSpdx.errors ?? []).map(toIssue);
}

export function relationshipTypeValues(): string[] {
  const values = readPath(schemaJson, ['$defs', 'prop_Relationship_relationshipType', 'enum']);
  if (!Array.isArray(values)) return [];
  return values.filter((item): item is string => typeof item === 'string');
}

function toIssue(error: ErrorObject): ValidationIssue {
  return {
    instancePath: error.instancePath,
    message: error.message ?? error.keyword,
    graphIndex: graphIndex(error.instancePath),
  };
}

function graphIndex(instancePath: string): number | null {
  const match = /^\/@graph\/(\d+)(?:\/|$)/.exec(instancePath);
  if (!match?.[1]) return null;
  return Number(match[1]);
}

function readPath(value: unknown, path: string[]): unknown {
  let current = value;
  for (const key of path) {
    if (typeof current !== 'object' || current === null || Array.isArray(current)) return undefined;
    if (!Object.hasOwn(current, key)) return undefined;
    current = Reflect.get(current, key);
  }
  return current;
}
