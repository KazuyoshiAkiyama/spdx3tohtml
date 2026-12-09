const DEFS = '#/$defs/';

export function schemaFacts(schema) {
  const defs = schema.$defs;
  return {
    relationshipTypes: [...defs.prop_Relationship_relationshipType.enum],
    referenceKeys: referenceKeys(defs),
    classParents: classParents(defs),
    concreteClasses: concreteClasses(defs),
    classProperties: classProperties(defs),
  };
}

export function renderSchemaFacts(schema) {
  const facts = schemaFacts(schema);
  return [
    `export const RELATIONSHIP_TYPES: readonly string[] = ${JSON.stringify(facts.relationshipTypes, null, 2)};`,
    '',
    `export const REFERENCE_KEYS: readonly string[] = ${JSON.stringify(facts.referenceKeys, null, 2)};`,
    '',
    `export const CLASS_PARENTS: readonly (readonly [string, readonly string[]])[] = ${JSON.stringify(facts.classParents, null, 2)};`,
    '',
    `export const CONCRETE_CLASSES: readonly string[] = ${JSON.stringify(facts.concreteClasses, null, 2)};`,
    '',
    PROPERTY_FACT_TYPE,
    '',
    'export const CLASS_PROPERTIES: readonly (readonly [string, readonly PropertyFact[]])[] = [',
    ...facts.classProperties.map(([name, props]) => `  [${JSON.stringify(name)}, [${props.map((prop) => `\n    ${JSON.stringify(prop)},`).join('')}${props.length > 0 ? '\n  ' : ''}]],`),
    '];',
    '',
  ].join('\n');
}

function leaf(ref) {
  return ref.slice(ref.lastIndexOf('/') + 1);
}

function acceptsReference(defs, name) {
  const def = defs[name];
  return Array.isArray(def?.anyOf) && def.anyOf.some((item) => item.$ref === `${DEFS}BlankNodeOrIRI`);
}

function rangeOf(defs, node) {
  if (!node || typeof node !== 'object') return undefined;
  if (typeof node.$ref === 'string') {
    const name = leaf(node.$ref);
    if (name.endsWith('_derived')) return name;
    return rangeOf(defs, defs[name]);
  }
  if (Array.isArray(node.anyOf)) {
    for (const item of node.anyOf) {
      const found = rangeOf(defs, item);
      if (found) return found;
    }
  }
  if (node.items) return rangeOf(defs, node.items);
  return undefined;
}

function referenceKeys(defs) {
  const keys = new Set();
  for (const name of Object.keys(defs)) {
    if (!name.endsWith('_props')) continue;
    for (const part of defs[name].allOf ?? []) {
      for (const [key, node] of Object.entries(part.properties ?? {})) {
        const range = rangeOf(defs, node);
        if (range && acceptsReference(defs, range)) keys.add(key);
      }
    }
  }
  return [...keys].sort();
}

function classParents(defs) {
  const rows = [];
  for (const key of Object.keys(defs)) {
    if (!key.endsWith('_props')) continue;
    const name = key.slice(0, -'_props'.length);
    if (name === '') continue;
    const parents = [];
    for (const part of defs[key].allOf ?? []) {
      if (typeof part.$ref !== 'string' || !part.$ref.endsWith('_props')) continue;
      const parent = leaf(part.$ref).replace(/_props$/, '');
      if (parent !== '' && !parents.includes(parent)) parents.push(parent);
    }
    rows.push([name, parents]);
  }
  return rows.sort((left, right) => (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0));
}

const PROPERTY_FACT_TYPE = `export type PropertyKind = 'string' | 'dateTime' | 'uri' | 'number' | 'integer' | 'boolean' | 'enum' | 'ref' | 'object';

export interface PropertyFact {
  key: string;
  kind: PropertyKind;
  required: boolean;
  many: boolean;
  minItems?: number;
  minimum?: number;
  of?: string;
  values?: readonly string[];
}`;

// A class the schema lets a document instantiate has its own definition
// beside its _props definition. An abstract class has only _props.
function concreteClasses(defs) {
  return Object.keys(defs)
    .filter((name) => Object.hasOwn(defs, `${name}_props`) && typeof defs[name]?.if === 'object')
    .sort();
}

function isElementClass(defs, name) {
  const seen = new Set();
  const queue = [name];
  while (queue.length > 0) {
    const current = queue.shift();
    if (seen.has(current)) continue;
    seen.add(current);
    if (current === 'Element') return true;
    for (const part of defs[`${current}_props`]?.allOf ?? []) {
      if (typeof part.$ref === 'string' && part.$ref.endsWith('_props')) queue.push(leaf(part.$ref).replace(/_props$/, ''));
    }
  }
  return false;
}

function valueFact(defs, node) {
  if (typeof node.$ref === 'string') {
    const name = leaf(node.$ref);
    if (name === 'anyURI') return { kind: 'uri' };
    if (name.endsWith('_derived')) {
      const of = name.slice(0, -'_derived'.length);
      return { kind: isElementClass(defs, of) ? 'ref' : 'object', of };
    }
    return valueFact(defs, defs[name]);
  }
  if (Array.isArray(node.enum)) return { kind: 'enum', values: [...node.enum] };
  if (node.type === 'boolean') return { kind: 'boolean' };
  if (node.type === 'integer') return { kind: 'integer', ...(typeof node.minimum === 'number' ? { minimum: node.minimum } : {}) };
  if (Array.isArray(node.anyOf) && node.anyOf.some((item) => item.type === 'number')) return { kind: 'number' };
  if (node.type === 'string' && Array.isArray(node.allOf) && node.allOf.some((item) => typeof item.pattern === 'string' && item.pattern.includes('T'))) {
    return { kind: 'dateTime' };
  }
  if (node.type === 'string') return { kind: 'string' };
  throw new Error(`schema-facts: unknown property shape ${JSON.stringify(node).slice(0, 120)}`);
}

function classProperties(defs) {
  const rows = [];
  for (const key of Object.keys(defs)) {
    if (!key.endsWith('_props')) continue;
    const name = key.slice(0, -'_props'.length);
    if (name === '') continue;
    const props = [];
    for (const part of defs[key].allOf ?? []) {
      const required = new Set(part.required ?? []);
      for (const [prop, node] of Object.entries(part.properties ?? {})) {
        const list = Array.isArray(node.anyOf) ? node.anyOf.find((item) => item.type === 'array') : undefined;
        const fact = valueFact(defs, list ? list.items : node);
        props.push({
          key: prop,
          kind: fact.kind,
          required: required.has(prop),
          many: list !== undefined,
          ...(list && typeof list.minItems === 'number' ? { minItems: list.minItems } : {}),
          ...(fact.minimum !== undefined ? { minimum: fact.minimum } : {}),
          ...(fact.of !== undefined ? { of: fact.of } : {}),
          ...(fact.values !== undefined ? { values: fact.values } : {}),
        });
      }
    }
    rows.push([name, props]);
  }
  return rows.sort((left, right) => (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0));
}
