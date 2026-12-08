import { Ajv2020 } from 'ajv/dist/2020.js';
import type { ErrorObject, ValidateFunction } from 'ajv';
import schemaJson from '../../schema/spdx-json-schema-3.0.1.json' with { type: 'json' };
import type { SpdxDocument } from './document.ts';
import { cloneJson } from './json.ts';

export interface ValidationIssue {
  instancePath: string;
  message: string;
  graphIndex: number | null;
}

let validator: ValidateFunction | undefined;

export function validateDocument(doc: SpdxDocument): ValidationIssue[] {
  const validate = compiled();
  const valid = validate(cloneJson(doc.root));
  if (valid) return [];
  return (validate.errors ?? []).map(toIssue);
}

export function relationshipTypeValues(): string[] {
  const values = readPath(schemaJson, ['$defs', 'prop_Relationship_relationshipType', 'enum']);
  if (!Array.isArray(values)) return [];
  return values.filter((item): item is string => typeof item === 'string');
}

function compiled(): ValidateFunction {
  if (validator) return validator;
  if (typeof schemaJson !== 'object' || schemaJson === null) {
    throw new Error('Cannot read the schema');
  }
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  validator = ajv.compile(schemaJson);
  return validator;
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
