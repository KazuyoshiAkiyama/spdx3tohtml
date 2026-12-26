// Compares random series of edits, undo and redo with today's code: the exported JSON and the counts after each step, and all views after some steps.
// usage: node check-edits.mjs [--steps 200] [--views 25] [--seed 1] <document.json>...
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { parseArgs } from 'node:util';
import { PROTECTED } from '../src/model/cell-edit.ts';
import { isReadOnly, primaryType } from '../src/model/classify.ts';
import { elementId, graphOf, indentedPieces, parseDocument, withGraph } from '../src/model/document.ts';
import { changesReadOnly, createElement, removeElementCascade, renameElement, setProperty } from '../src/model/edit.ts';
import { documentIndex } from '../src/model/index.ts';
import { tableIndexOf } from '../src/model/table-index.ts';
import { compareViews } from './check-view.mjs';
import { editing } from './edits.ts';
import { openText } from './kernel-node.mjs';
import { readFindings } from './rows.ts';
import { differences, finish, hashOf, same } from './same.mjs';

const { values, positionals: paths } = parseArgs({ allowPositionals: true, options: { steps: { type: 'string', default: '200' }, views: { type: 'string', default: '25' }, seed: { type: 'string', default: '1' } } });
const steps = Number(values.steps), every = Number(values.views);
let seed = Number(values.seed);
const random = (below) => { seed = (seed * 48_271) % 2_147_483_647; return seed % below; };
const pick = (list) => list[random(list.length)];

// By decision, a rename also changes the references of the form {"@id": "a"}, which today's code leaves as they are.
function renameToday(document, index, key, id) {
  const former = graphOf(document)[index][key], { document: next } = renameElement(document, index, key, id, new Map());
  if (former === undefined || (documentIndex(document).byId.get(former) ?? []).some((at) => at !== index)) return next;
  const follow = (value) => {
    if (value === null || typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map(follow);
    const isReference = value['@id'] === former && Object.keys(value).length === 1;
    return isReference ? { '@id': id } : Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, follow(inner)]));
  };
  // An element without such a reference stays the same object, because today's code compares elements by identity.
  const graph = graphOf(next).map((element) => { const changed = follow(element); return JSON.stringify(changed) === JSON.stringify(element) ? element : changed; });
  return withGraph(next, graph);
}

// Today's side of an edit of a cell, as editCell and setValue of src/app/edit-commands.ts. Null if it is refused.
function setToday(document, index, key, value) {
  if (PROTECTED.has(key) && (value.trim() === '' || (documentIndex(document).byId.get(value) ?? []).some((at) => at !== index))) return null;
  const next = key === 'spdxId' || key === '@id' ? renameToday(document, index, key, value) : setProperty(document, index, key, value);
  return changesReadOnly(document, next, index) ? null : next;
}

// The nodes of the elements that a removal leaves: an element that it changes keeps its id.
function nodesLeft(before, after, nodes) {
  const old = graphOf(before), known = new Set(old);
  let from = 0;
  return graphOf(after).map((element) => {
    while (known.has(element) ? old[from] !== element : elementId(old[from]) !== elementId(element)) from++;
    return nodes[from++];
  });
}

const KEYS = ['name', 'name', 'software_packageVersion', 'comment', 'software_copyrightText', 'software_downloadLocation', 'software_homePage', 'software_primaryPurpose', 'contentType', 'suppliedBy', 'suppliedBy', 'software_snippetFromFile', 'spdxId', 'spdxId'];
const TEXTS = ['', 'a', 'new text', 'line 1\nline 2', 'NOASSERTION', 'https://example.org/x y', 'Größe 日本', 'urn:unknown:1', '10.2'];

async function check(name, text) {
  const document = parseDocument(text), side = await openText(text), edits = editing(side, await readFindings(side));
  const states = [{ document, nodes: graphOf(document).map((_, at) => at) }], done = {};
  let now = 0;
  for (let step = 0; step < steps; step++) {
    const { document, nodes } = states[now], graph = graphOf(document), make = (next) => { states.splice(now + 1); states.push(next); now++; };
    const isShown = (at) => at === graph.length || ['software_Package', 'software_File', 'software_Snippet'].includes(primaryType(graph[at]));
    let index = random(Math.max(1, graph.length));
    for (let tries = 0; tries < 20 && graph.length > 0 && random(4) > 0 && !isShown(index); tries++) index = random(graph.length);
    let action = pick(['set', 'set', 'set', 'add', 'remove', 'undo', 'undo', 'redo']);
    if (graph.length === 0) action = 'add';
    if (action === 'set') {
      // The cell of the id edits the property that holds it.
      const chosen = pick(KEYS), key = chosen === 'spdxId' && graph[index].spdxId === undefined ? '@id' : chosen, ids = graph.map(elementId).filter((id) => id !== undefined), value = chosen === 'spdxId' ? pick([`urn:new:${step}`, `urn:new:${step}`, ids[0] ?? '', '']) : key === 'suppliedBy' || key === 'software_snippetFromFile' ? pick([pick(ids), 'urn:unknown:2', 'urn:unknown:3']) : pick(TEXTS);
      const next = setToday(document, index, key, value);
      same(`${name}, step ${step}: is ${key} of ${index} set`, next !== null, edits.set({ index: nodes[index], key }, value));
      if (next) make({ document: next, nodes });
    } else if (action === 'add') {
      const type = pick(['software_Package', 'software_File']), id = () => `urn:added:${step}`;
      make({ document: createElement(document, { type, name: `New ${type}` }, id), nodes: [...nodes, edits.add(type, `New ${type}`, id)] });
    } else if (action === 'remove') {
      const isRemoved = edits.remove(nodes[index]);
      same(`${name}, step ${step}: is ${index} removed`, !isReadOnly(graph[index]), isRemoved);
      if (isRemoved) { const next = removeElementCascade(document, index).document; make({ document: next, nodes: nodesLeft(document, next, nodes) }); }
    } else if (action === 'undo') { edits.undo(); now = Math.max(0, now - 1); } else { edits.redo(); now = Math.min(states.length - 1, now + 1); }
    done[action] = (done[action] ?? 0) + 1;

    const today = states[now], label = `${name}, step ${step}, ${action} ${index}`, { counts, document: at } = tableIndexOf(today.document), facts = side.facts();
    same(`${label}: export`, hashOf(indentedPieces(today.document)), hashOf(side.exportPieces()));
    same(`${label}: counts, document, undo and redo`, [counts, at === null ? null : today.nodes[at], now > 0, now < states.length - 1], [facts.counts, facts.document, facts.canUndo, facts.canRedo]);
    if (step % every === every - 1) {
      const positions = new Map(today.nodes.map((node, at) => [node, at]));
      await compareViews(label, today.document, side, true, (node) => positions.get(node) ?? -1, edits.given());
    }
    if (differences() > 0) break;
  }
  console.log(name, JSON.stringify(done));
}

for (const path of paths) await check(basename(path), readFileSync(path, 'utf8').replace(/^\ufeff/, ''));
finish();
