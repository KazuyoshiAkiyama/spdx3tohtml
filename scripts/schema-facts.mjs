const DEFS = '#/$defs/';

export function schemaFacts(schema) {
  const defs = schema.$defs;
  return {
    relationshipTypes: [...defs.prop_Relationship_relationshipType.enum],
    referenceKeys: referenceKeys(defs),
    classParents: classParents(defs),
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
