import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseHTML } from 'linkedom';
import { attachCombobox } from '../src/app/combobox.ts';
import { parseDocument } from '../src/model/document.ts';
import { documentIndex } from '../src/model/index.ts';
import { CANDIDATE_LENGTH_LIMIT, filterCandidates, propertyCandidates, propertyVocabulary, SUGGESTION_LIMIT } from '../src/model/suggest.ts';

const PURPOSES = ['application', 'archive', 'container', 'install', 'library', 'operatingSystem', 'other'];

describe('candidate filter', () => {
  it('returns every value in the order given for an empty text', () => {
    assert.deepEqual(filterCandidates(PURPOSES, ''), { shown: PURPOSES, more: 0 });
    assert.deepEqual(filterCandidates(PURPOSES, '   ').shown, PURPOSES);
    assert.deepEqual(filterCandidates(['b', 'a', 'c'], '').shown, ['b', 'a', 'c']);
  });

  it('ranks the values that start with the text before those that only contain it', () => {
    assert.deepEqual(filterCandidates(PURPOSES, 'ins').shown, ['install']);
    assert.deepEqual(filterCandidates(PURPOSES, 'a').shown, ['application', 'archive', 'container', 'install', 'library', 'operatingSystem']);
    assert.deepEqual(filterCandidates(PURPOSES, 'o').shown, ['operatingSystem', 'other', 'application', 'container']);
    assert.deepEqual(filterCandidates(PURPOSES, 'zzz'), { shown: [], more: 0 });
  });

  it('compares without case', () => {
    assert.deepEqual(filterCandidates(PURPOSES, 'INS').shown, ['install']);
    assert.deepEqual(filterCandidates(PURPOSES, 'system').shown, ['operatingSystem']);
    assert.deepEqual(filterCandidates(['MIT', 'mit-0', 'Permit'], 'mit').shown, ['MIT', 'mit-0', 'Permit']);
  });

  it('shows no more than the limit and counts the rest', () => {
    assert.deepEqual(filterCandidates(PURPOSES, '', 3), { shown: ['application', 'archive', 'container'], more: 4 });
    assert.deepEqual(filterCandidates(PURPOSES, 'o', 1), { shown: ['operatingSystem'], more: 3 });
    const many = Array.from({ length: SUGGESTION_LIMIT + 5 }, (_, at) => `value-${at}`);
    assert.equal(filterCandidates(many, '').shown.length, SUGGESTION_LIMIT);
    assert.equal(filterCandidates(many, '').more, 5);
  });
});

const LONG = 'x'.repeat(CANDIDATE_LENGTH_LIMIT + 1);
const DOC = parseDocument(JSON.stringify({
  '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
  '@graph': [
    { type: 'software_Package', spdxId: 'urn:a', name: 'a', software_packageVersion: '2.0', suppliedBy: 'urn:acme', originatedBy: ['urn:acme', 'urn:zed'], software_primaryPurpose: 'library', software_copyrightText: 'one\ntwo', comment: LONG },
    { type: 'software_Package', spdxId: 'urn:b', name: 'b', software_packageVersion: '1.0', suppliedBy: 'urn:acme', originatedBy: ['urn:acme'], software_primaryPurpose: 'library', software_copyrightText: 'NOASSERTION', count: 3, verifiedUsing: [{ type: 'Hash', algorithm: 'sha256', hashValue: 'ab' }] },
    { type: 'software_Package', spdxId: 'urn:c', name: 'c', software_packageVersion: '1.0', suppliedBy: 'urn:zed', software_primaryPurpose: 'homemade', software_copyrightText: 'NOASSERTION', description: '' },
    { type: 'software_File', spdxId: 'urn:f', name: 'f', software_primaryPurpose: 'install' },
  ],
}));
const EMPTY = parseDocument(JSON.stringify({ '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld', '@graph': [] }));

describe('values of a document by property', () => {
  const values = (key: string): [string, number][] => [...(documentIndex(DOC).valuesByKey.get(key) ?? [])];

  it('counts each distinct string under a key, on its own or in a list', () => {
    assert.deepEqual(values('software_packageVersion'), [['2.0', 1], ['1.0', 2]]);
    assert.deepEqual(values('suppliedBy'), [['urn:acme', 2], ['urn:zed', 1]]);
    assert.deepEqual(values('originatedBy'), [['urn:acme', 2], ['urn:zed', 1]]);
    assert.deepEqual(values('software_primaryPurpose'), [['library', 2], ['homemade', 1], ['install', 1]]);
    assert.deepEqual(values('type'), [['software_Package', 3], ['software_File', 1]]);
  });

  it('reads no number, no nested object, and no key that the document lacks', () => {
    assert.deepEqual(values('count'), []);
    assert.deepEqual(values('verifiedUsing'), []);
    assert.deepEqual(values('algorithm'), []);
    assert.deepEqual(values('missing'), []);
  });

  it('is built once for a document', () => {
    assert.equal(documentIndex(DOC).valuesByKey, documentIndex(DOC).valuesByKey);
  });
});

describe('candidates of a property', () => {
  const texts = (doc: typeof DOC, type: string, key: string): string[] => propertyCandidates(doc, type, key).map((candidate) => candidate.value);

  it('offers the vocabulary of a single-valued enum property in the order of the schema', () => {
    const purposes = propertyVocabulary('software_Package', 'software_primaryPurpose');
    assert.deepEqual(purposes.slice(0, 3), ['application', 'archive', 'bom']);
    assert.ok(purposes.includes('install'));
    assert.deepEqual(texts(EMPTY, 'software_Package', 'software_primaryPurpose'), purposes);
    assert.ok(texts(EMPTY, 'Relationship', 'relationshipType').includes('dependsOn'));
    assert.ok(texts(EMPTY, 'software_File', 'software_primaryPurpose').includes('install'));
    assert.deepEqual(propertyVocabulary('software_Package', 'name'), []);
    assert.deepEqual(propertyVocabulary('software_Package', 'software_additionalPurpose'), []);
  });

  it('offers nothing where the schema has no vocabulary and the document stores no value', () => {
    assert.deepEqual(propertyCandidates(EMPTY, 'software_Package', 'name'), []);
    assert.deepEqual(propertyCandidates(EMPTY, 'software_Package', 'software_additionalPurpose'), []);
    assert.deepEqual(propertyCandidates(EMPTY, 'simplelicensing_LicenseExpression', 'simplelicensing_licenseExpression'), []);
    assert.deepEqual(propertyCandidates(EMPTY, 'x_Unknown', 'software_primaryPurpose'), []);
    assert.deepEqual(propertyCandidates(DOC, 'software_Package', 'software_downloadLocation'), []);
  });

  it('offers the values that the document stores under a property that is not an enum, the most frequent first', () => {
    assert.deepEqual(propertyCandidates(DOC, 'software_Package', 'software_packageVersion'), [{ value: '1.0', count: 2 }, { value: '2.0', count: 1 }]);
    assert.deepEqual(propertyCandidates(DOC, 'software_Package', 'suppliedBy'), [{ value: 'urn:acme', count: 2 }, { value: 'urn:zed', count: 1 }]);
    assert.deepEqual(texts(DOC, 'software_Package', 'name'), ['a', 'b', 'c', 'f']);
    assert.deepEqual(propertyCandidates(DOC, 'x_Unknown', 'software_packageVersion'), [{ value: '1.0', count: 2 }, { value: '2.0', count: 1 }]);
  });

  it('counts the vocabulary in the document and lists a stored value outside it after the vocabulary', () => {
    const purposes = propertyCandidates(DOC, 'software_Package', 'software_primaryPurpose');
    const vocabulary = propertyVocabulary('software_Package', 'software_primaryPurpose');
    assert.deepEqual(purposes.map((candidate) => candidate.value), [...vocabulary, 'homemade']);
    assert.deepEqual(purposes.filter((candidate) => candidate.count > 0), [{ value: 'install', count: 1 }, { value: 'library', count: 2 }, { value: 'homemade', count: 1 }]);
  });

  it('leaves out an identifier, an empty text, a text of several lines, and a long text', () => {
    assert.deepEqual(propertyCandidates(DOC, 'software_Package', 'spdxId'), []);
    assert.deepEqual(propertyCandidates(DOC, 'x_Custom', '@id'), []);
    assert.deepEqual(propertyCandidates(DOC, 'software_Package', 'description'), []);
    assert.deepEqual(propertyCandidates(DOC, 'software_Package', 'comment'), []);
    assert.deepEqual(propertyCandidates(DOC, 'software_Package', 'software_copyrightText'), [{ value: 'NOASSERTION', count: 2 }]);
  });

  it('keeps the list of a property while the document is the same', () => {
    assert.equal(propertyCandidates(DOC, 'software_Package', 'name'), propertyCandidates(DOC, 'software_Package', 'name'));
  });
});

describe('combobox', () => {
  const { document, Event } = parseHTML('<!DOCTYPE html><body></body></html>');
  const start = (value: string, candidates: readonly string[] = PURPOSES, counts: Record<string, number> = {}, tag: 'input' | 'textarea' = 'input') => {
    document.body.replaceChildren();
    const wrap = document.createElement('div');
    const input = document.createElement(tag);
    input.value = value;
    wrap.append(input);
    document.body.append(wrap);
    const log: string[] = [];
    attachCombobox(input, { lang: 'en', candidates: candidates.map((entry) => ({ value: entry, count: counts[entry] ?? 0 })), multiline: tag === 'textarea' }, { enter: () => log.push(`enter ${input.value}`), cancel: () => log.push('cancel') });
    const fire = (type: string, key?: string, target: Element = input): void => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      if (key !== undefined) Object.defineProperty(event, 'key', { value: key });
      target.dispatchEvent(event);
    };
    const list = (): HTMLElement | null => wrap.querySelector<HTMLElement>('[data-role="combobox-list"]');
    const options = (): string[] => [...wrap.querySelectorAll('[data-role="combobox-option"]')].map((item) => item.textContent ?? '');
    const highlighted = (): string | undefined => wrap.querySelector('[data-role="combobox-option"][aria-selected="true"]')?.textContent ?? undefined;
    const type = (next: string): void => {
      input.value = next;
      fire('input');
    };
    return { wrap, input, log, fire, list, options, highlighted, type };
  };

  it('lists every candidate on focus, whatever the input holds, and names the list for a screen reader', () => {
    const { input, fire, list, options, highlighted } = start('library');
    assert.equal(input.getAttribute('role'), 'combobox');
    assert.equal(input.getAttribute('aria-expanded'), 'false');
    fire('focus');
    assert.deepEqual(options(), PURPOSES);
    assert.equal(list()?.hidden, false);
    assert.equal(list()?.getAttribute('role'), 'listbox');
    assert.equal(list()?.getAttribute('aria-label'), 'Candidates');
    assert.equal(input.getAttribute('aria-expanded'), 'true');
    assert.equal(input.getAttribute('aria-controls'), list()?.id);
    assert.equal(highlighted(), undefined);
  });

  it('narrows the list while the person types', () => {
    const { type, options, list } = start('');
    type('ins');
    assert.deepEqual(options(), ['install']);
    type('o');
    assert.deepEqual(options(), ['operatingSystem', 'other', 'application', 'container']);
    type('zzz');
    assert.equal(list()?.hidden, true);
    type('');
    assert.deepEqual(options(), PURPOSES);
  });

  it('moves the highlight with the arrow keys and chooses the highlighted candidate on Enter', () => {
    const { input, log, fire, type, highlighted, list } = start('');
    type('o');
    fire('keydown', 'ArrowDown');
    assert.equal(highlighted(), 'operatingSystem');
    assert.equal(input.getAttribute('aria-activedescendant'), list()?.querySelector('[aria-selected="true"]')?.id);
    fire('keydown', 'ArrowDown');
    assert.equal(highlighted(), 'other');
    fire('keydown', 'ArrowUp');
    fire('keydown', 'ArrowUp');
    assert.equal(highlighted(), 'container');
    fire('keydown', 'ArrowDown');
    assert.equal(highlighted(), 'operatingSystem');
    fire('keydown', 'Enter');
    assert.deepEqual(log, ['enter operatingSystem']);
    assert.equal(input.value, 'operatingSystem');
    assert.equal(list()?.hidden, true);
  });

  it('opens the closed list on an arrow key', () => {
    const { fire, list, highlighted } = start('library');
    fire('keydown', 'ArrowDown');
    assert.equal(list()?.hidden, false);
    assert.equal(highlighted(), undefined);
  });

  it('enters the typed text when no candidate is highlighted, on the list or off it', () => {
    const { log, fire, type } = start('');
    type('homemade');
    fire('keydown', 'Enter');
    type('ins');
    fire('keydown', 'Enter');
    assert.deepEqual(log, ['enter homemade', 'enter ins']);
  });

  it('chooses a clicked candidate and keeps the focus in the input while it is pressed', () => {
    const { wrap, input, log, fire, type } = start('');
    type('ins');
    const option = wrap.querySelector('[data-role="combobox-option"]');
    assert.ok(option);
    const press = new Event('mousedown', { bubbles: true, cancelable: true });
    option.dispatchEvent(press);
    assert.equal(press.defaultPrevented, true);
    fire('click', undefined, option);
    assert.equal(input.value, 'install');
    assert.deepEqual(log, ['enter install']);
  });

  it('closes the list on the first Escape and cancels on the second', () => {
    const { log, fire, list } = start('library');
    fire('focus');
    fire('keydown', 'Escape');
    assert.equal(list()?.hidden, true);
    assert.deepEqual(log, []);
    fire('keydown', 'Escape');
    assert.deepEqual(log, ['cancel']);
  });

  it('closes the list when the input loses the focus, and keeps it open while the page scrolls', () => {
    const { fire, list } = start('');
    fire('focus');
    document.dispatchEvent(new Event('scroll'));
    assert.equal(list()?.hidden, false);
    fire('blur');
    assert.equal(list()?.hidden, true);
  });

  it('says how many candidates the limit left out', () => {
    const many = Array.from({ length: SUGGESTION_LIMIT + 7 }, (_, at) => `value-${at}`);
    const { wrap, fire, options } = start('', many);
    fire('focus');
    assert.equal(options().length, SUGGESTION_LIMIT);
    assert.equal(wrap.querySelector('[data-role="combobox-more"]')?.textContent, '7 more. Type to narrow them.');
  });

  it('marks a candidate with the number of times the document stores it and keeps its text the value', () => {
    const { wrap, fire, options } = start('', ['1.0', '2.0', '3.0'], { '1.0': 12, '2.0': 1 });
    fire('focus');
    assert.deepEqual(options(), ['1.0', '2.0', '3.0']);
    assert.deepEqual([...wrap.querySelectorAll<HTMLElement>('[data-role="combobox-option"]')].map((item) => item.dataset['count']), ['12', '1', undefined]);
  });

  it('leaves Enter, the arrow keys, and Escape to a text of several lines while no candidate is highlighted', () => {
    const { input, log, fire, list, type, highlighted } = start('', PURPOSES, {}, 'textarea');
    const pressed = (key: string): boolean => {
      const event = new Event('keydown', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'key', { value: key });
      input.dispatchEvent(event);
      return event.defaultPrevented;
    };
    assert.equal(pressed('ArrowDown'), false);
    assert.equal(list(), null);
    assert.equal(pressed('Escape'), false);
    type('o');
    assert.equal(list()?.hidden, false);
    assert.equal(pressed('Enter'), false);
    assert.deepEqual(log, []);
    assert.equal(pressed('ArrowDown'), true);
    assert.equal(highlighted(), 'operatingSystem');
    assert.equal(pressed('Enter'), true);
    assert.deepEqual(log, ['enter operatingSystem']);
    assert.equal(input.value, 'operatingSystem');
    fire('focus');
    assert.equal(pressed('Escape'), true);
    assert.equal(list()?.hidden, true);
    assert.deepEqual(log, ['enter operatingSystem']);
    type('one\ntwo');
    assert.equal(list()?.hidden, true);
  });

  it('opens no list for a read-only input', () => {
    const { input, fire, list } = start('library');
    input.setAttribute('readonly', '');
    fire('focus');
    fire('keydown', 'ArrowDown');
    assert.equal(list(), null);
  });
});
