import { Ajv2020 } from 'ajv/dist/2020.js';
import { _, _Code } from 'ajv/dist/compile/codegen/code.js';
import standaloneCode from 'ajv/dist/standalone/index.js';
import schemaJson from '../schema/spdx-json-schema-3.0.1.json' with { type: 'json' };
import openvexJson from '../schema/openvex_json_schema_0.2.0.json' with { type: 'json' };
import { renderSchemaFacts } from './schema-facts.mjs';

const REWRITES = [appendErrorsInPlace, copyEvaluatedProps, resetPropsPerPass, dispatchAnyClass, referenceFirst];

export function renderSpdxValidator() {
  const ajv = new Ajv2020({ allErrors: true, strict: false, code: { source: true, esm: true } });
  const validate = ajv.compile(schemaJson);
  return REWRITES.reduce((source, rewrite) => rewrite(source, validate), standaloneCode(ajv, validate));
}

export function renderSpdxSchemaFacts() {
  return renderSchemaFacts(schemaJson);
}

// Ajv compares every pair of items for uniqueItems, which takes 14 seconds for 20,000 statements, and it makes the generated code require a module of Ajv. One set of canonical texts takes the place of both.
const CANONICAL = new _Code('(function text(v){return v===null||typeof v!=="object"?JSON.stringify(v):Array.isArray(v)?"["+v.map(text).join()+"]":"{"+Object.keys(v).sort().map((k)=>JSON.stringify(k)+":"+text(v[k])).join()+"}"})');
export function renderOpenvexValidator() {
  const openvex = new Ajv2020({ strict: false, validateFormats: false, code: { source: true, esm: true } });
  openvex.removeKeyword('uniqueItems');
  openvex.addKeyword({ keyword: 'uniqueItems', type: 'array', schemaType: 'boolean', error: { message: 'must NOT have duplicate items' }, code: (cxt) => cxt.fail(_`new Set(${cxt.data}.map(${CANONICAL})).size < ${cxt.data}.length`) });
  const code = standaloneCode(openvex, openvex.compile(openvexJson));
  if (code.includes('require(')) throw new Error('The OpenVEX validator requires a module');
  return code;
}

// Ajv copies the errors so far with concat after each failed branch, and AnyClass tries 78 branches for each member: append in place instead.
function appendErrorsInPlace(source) {
  return source.replace(/vErrors = vErrors === null \? (validate\d+)\.errors : vErrors\.concat\(\1\.errors\);/g, 'if(vErrors === null){vErrors = $1.errors;}else {for(const e of $1.errors){vErrors.push(e);}}');
}

// Ajv declares what a $ref evaluated with `var` in the branch where the call passes. In a loop the variable keeps the value
// of an earlier pass when the call fails.
function resetPropsPerPass(source) {
  const loops = loopBodies(source);
  const props = new Map();
  for (const { index, 1: name } of source.matchAll(/var (props\d+) = /g)) {
    const body = innermost(loops, index)?.body;
    if (body !== undefined) props.set(body, (props.get(body) ?? new Set()).add(name));
  }
  let reset = source;
  for (const [body, names] of [...props].sort(([a], [b]) => b - a)) {
    reset = `${reset.slice(0, body)}${[...names].map((name) => `${name} = undefined;`).join('')}${reset.slice(body)}`;
  }
  const graph = innermost(loopBodies(reset), reset.indexOf('{instancePath:instancePath+"/@graph/"'));
  if (graph === undefined || !/^props\d+ = undefined;/.test(reset.slice(graph.body, graph.body + 40))) throw new Error('the loop over @graph does not start each pass with a reset of its evaluated properties');
  return reset;
}

function innermost(loops, at) {
  return loops.filter(({ body, end }) => body < at && at < end).at(-1);
}

function loopBodies(source) {
  const close = new Map();
  const open = [];
  const heads = [];
  let inString = false;
  for (let at = 0; at < source.length; at++) {
    const char = source[at];
    if (inString) {
      if (char === '\\') at++;
      else if (char === '"') inString = false;
    } else if (char === '"') inString = true;
    else if (char === "'" || char === '`' || char === '/') throw new Error(`the scan of the code of Ajv does not handle ${char} outside a double-quoted string, at:\n${source.slice(Math.max(0, at - 60), at + 40)}`);
    else if (char === '{') open.push(at);
    else if (char === '}') close.set(open.pop(), at);
    else if (source.startsWith('for(', at)) heads.push(at);
  }
  if (inString || open.length > 0 || close.has(undefined)) throw new Error('the braces of the code of Ajv do not balance');
  const HEAD = /for\([^(){}"]*\)\{/y;
  return heads.map((at) => {
    HEAD.lastIndex = at;
    if (HEAD.exec(source) === null) throw new Error(`cannot find the body of the loop at:\n${source.slice(at, at + 100)}`);
    return { body: HEAD.lastIndex, end: close.get(HEAD.lastIndex - 1) };
  });
}

// After a call, Ajv adds the caller's properties to the object of properties that the callee evaluated. A callee with
// fixed properties returns the same object on every call, so one call hid unevaluated properties from every later call.
function copyEvaluatedProps(source) {
  const READ = /= ((?:validate\d+|wrapper\d+\.validate)\.evaluated\.props);/g;
  const unknown = [...source.matchAll(/\.evaluated\b/g)].map(({ index }) => index).filter((at) => !isKnownUse(source, at));
  if (unknown.length > 0) throw new Error(`found ${unknown.length} uses of .evaluated that are neither copied nor known, first at:\n${unknown.slice(0, 3).map((at) => source.slice(at - 60, at + 40)).join('\n')}`);
  return `${source.replace(READ, '= evaluatedCopy($1);')}function evaluatedCopy(props){return props === undefined || props === true ? props : {__proto__: null, ...props};}`;
}

function isKnownUse(source, at) {
  const [before, after] = [source.slice(Math.max(0, at - 60), at), source.slice(at, at + 30)];
  // `items` is a number or true, never a shared object.
  if (/^\.evaluated = (?:Object\.assign\()?\{/.test(after) || after.startsWith('.evaluated.items;')) return true;
  if (after.startsWith('.evaluated.props;')) return /= (?:validate\d+|wrapper\d+\.validate)$/.test(before);
  const alias = /const evaluated\d+ = (validate\d+)$/.exec(before)?.[1];
  return after.startsWith('.evaluated;') && alias !== undefined && source.startsWith(`function ${alias}(`, source.lastIndexOf('function ', at));
}

// AnyClass tries all 78 classes on each member of @graph, but each class is `if type is X then ... else fail`, so a member
// can pass only the class its type names. Try that class first; when it fails, the full anyOf runs and gives the same errors.
function dispatchAnyClass(source) {
  const classes = schemaJson.$defs.AnyClass.anyOf.map(({ $ref }) => {
    const def = schemaJson.$defs[$ref.split('/').pop()];
    const type = def.if?.properties?.type?.const;
    if (typeof type !== 'string' || def.if.required?.[0] !== 'type' || def.else?.const !== `Not a ${type}`) throw new Error(`AnyClass member ${$ref} is not a class picked by its type`);
    return type;
  });
  const name = /validate(\d+)\(data1, \{instancePath:instancePath\+"\/@graph\/"/.exec(source)?.[0].split('(')[0];
  const header = `function ${name}(data, {instancePath="", parentData, parentDataProperty, rootData=data, dynamicAnchors={}}={}){`;
  const start = source.indexOf(header);
  const body = source.slice(start, source.indexOf(`${name}.evaluated = `, start));
  const branches = [...body.matchAll(/if\(!\((validate\d+)\(data, \{instancePath,parentData,parentDataProperty,rootData,dynamicAnchors\}\)\)\)/g)].map((match) => match[1]);
  if (start < 0 || branches.length !== classes.length) throw new Error(`found ${branches.length} AnyClass branches for ${classes.length} classes`);
  const fast = `const branch = data && typeof data == "object" && !Array.isArray(data) ? anyClass.get(data.type) : undefined;`
    + 'if(branch !== undefined && branch(data, {instancePath,parentData,parentDataProperty,rootData,dynamicAnchors})){'
    + `${name}.errors = null;${name}.evaluated.props = branch.evaluated.props;${name}.evaluated.items = branch.evaluated.items;return true;}`;
  const table = `const anyClass = new Map([${classes.map((type, at) => `[${JSON.stringify(type)},${branches[at]}]`).join(',')}]);`;
  return `${source.replace(header, header + fast)}${table}`;
}

const takesReference = (def) => def.anyOf?.at(-1)?.$ref === '#/$defs/BlankNodeOrIRI' && def.anyOf.length > 1;

// The functions Ajv compiled for the defs: one for each place that refers to a def, none for a def that nothing refers to.
function functionsOf(validate, defs) {
  const names = new Set();
  const seen = new Set();
  const visit = (env) => {
    if (seen.has(env)) return;
    seen.add(env);
    if (defs.has(env.schema)) names.add(env.validateName.str);
    for (const ref of Object.values(env.refs)) if (ref.refs) visit(ref);
  };
  visit(validate.schemaEnv);
  return names;
}

// Each *_derived anyOf puts its inline classes, 41 for Element, before its BlankNodeOrIRI branch, so Ajv runs every class on a reference.
function referenceFirst(source, validate) {
  const pattern = source.indexOf('schemaPath:"#/$defs/IRI/pattern"');
  const reference = /^function (validate\d+)\(/.exec(source.slice(source.lastIndexOf('function ', pattern)))?.[1];
  if (reference === undefined || !source.includes('schemaPath:"#/$defs/BlankNode/pattern"', pattern)) throw new Error('cannot find the check of a reference');
  const call = `${reference}(data, {instancePath,parentData,parentDataProperty,rootData,dynamicAnchors})`;
  const last = `if(!(${call})){if(vErrors === null){vErrors = ${reference}.errors;}else {for(const e of ${reference}.errors){vErrors.push(e);}}errors = vErrors.length;}var _valid0 = `;
  for (const [name, def] of Object.entries(schemaJson.$defs)) {
    if (takesReference(def) && def.anyOf[0].type !== 'object') throw new Error(`${name} lets a string pass a branch before BlankNodeOrIRI, so a reference could evaluate properties`);
  }
  const names = [];
  let rewritten = source;
  for (let at = source.indexOf(last); at >= 0; at = source.indexOf(last, at + 1)) {
    if (!/^_errs\d+ === errors;valid0 = valid0 \|\| _valid0;if\(!valid0\)\{const err\d+ = \{instancePath,schemaPath:"#\/anyOf",keyword:"anyOf"/.test(source.slice(at + last.length))) continue;
    const name = /^function (validate\d+)\(/.exec(source.slice(source.lastIndexOf('function ', at)))?.[1];
    if (name === undefined) throw new Error('cannot find the function of a reference branch');
    names.push(name);
  }
  for (const name of names) {
    const head = `function ${name}(data, {instancePath="", parentData, parentDataProperty, rootData=data, dynamicAnchors={}}={}){let vErrors = null;let errors = 0;const evaluated0 = ${name}.evaluated;if(evaluated0.dynamicProps){evaluated0.props = undefined;}if(evaluated0.dynamicItems){evaluated0.items = undefined;}`;
    if (!rewritten.includes(head)) throw new Error(`${name} does not start as a function with evaluated properties`);
    rewritten = rewritten.replace(head, `${head}if(typeof data === "string" && ${call}){${name}.errors = null;return true;}`);
  }
  const expected = functionsOf(validate, new Set(Object.values(schemaJson.$defs).filter(takesReference)));
  if (expected.size === 0 || names.length !== expected.size || !names.every((name) => expected.has(name))) throw new Error(`rewrote ${names.length} of the ${expected.size} functions of the defs that end in BlankNodeOrIRI`);
  return rewritten;
}
