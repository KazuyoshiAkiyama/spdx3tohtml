import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseHTML } from 'linkedom';
import { attachCombobox } from '../src/app/combobox.ts';
import { parseDocument } from '../src/model/document.ts';
import { setProperty } from '../src/model/edit.ts';
import { filterCandidates, propertyCandidates, propertyVocabulary } from '../src/model/suggest.ts';

const PURPOSES = ['application', 'archive', 'container', 'install', 'library', 'operatingSystem', 'other'];

describe('candidate filter', () => {
  it('keeps the order given for an empty text, ranks the values that start with the text first, and compares without case', () => {
    assert.deepEqual(filterCandidates(['b', 'a', 'c'], '').shown, ['b', 'a', 'c']);
    assert.deepEqual(filterCandidates(PURPOSES, 'a').shown, ['application', 'archive', 'container', 'install', 'library', 'operatingSystem']);
    assert.deepEqual(filterCandidates(PURPOSES, 'o').shown, ['operatingSystem', 'other', 'application', 'container']);
    assert.deepEqual(filterCandidates(PURPOSES, 'INS').shown, ['install']);
    assert.deepEqual(filterCandidates(['MIT', 'mit-0', 'Permit'], 'mit').shown, ['MIT', 'mit-0', 'Permit']);
  });
});

const LONG = 'x'.repeat(201);
const DOC = parseDocument(JSON.stringify({
  '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld',
  '@graph': [
    { type: 'software_Package', spdxId: 'urn:a', name: 'a', software_packageVersion: '2.0', suppliedBy: 'urn:acme', originatedBy: ['urn:acme', 'urn:zed'], software_primaryPurpose: 'library', software_copyrightText: 'one\ntwo', comment: LONG },
    { type: 'software_Package', spdxId: 'urn:b', name: 'b', software_packageVersion: '1.0', suppliedBy: 'urn:acme', originatedBy: ['urn:acme'], software_primaryPurpose: 'library', software_copyrightText: 'NOASSERTION', count: 3 },
    { type: 'software_Package', spdxId: 'urn:c', name: 'c', software_packageVersion: '1.0', suppliedBy: 'urn:zed', software_primaryPurpose: 'homemade', software_copyrightText: 'NOASSERTION', description: '' },
    { type: 'software_File', spdxId: 'urn:f', name: 'f', software_primaryPurpose: 'install' },
  ],
}));
const EMPTY = parseDocument(JSON.stringify({ '@context': 'https://spdx.org/rdf/3.0.1/spdx-context.jsonld', '@graph': [] }));

describe('values of a document by property', () => {
  const counted = (key: string): string[] => propertyCandidates(DOC, 'software_Package', key).filter(({ count }) => count > 0).map(({ value, count }) => `${value} ${count}`).sort();

  it('counts each distinct reference and purpose under a key, on its own or in a list', () => {
    assert.deepEqual(counted('suppliedBy'), ['urn:acme 2', 'urn:zed 1']);
    assert.deepEqual(counted('originatedBy'), ['urn:acme 2', 'urn:zed 1']);
    assert.deepEqual(counted('software_primaryPurpose'), ['homemade 1', 'install 1', 'library 2']);
  });

  it('reads no number', () => {
    assert.deepEqual(propertyCandidates(DOC, 'software_Package', 'count'), []);
  });
});

describe('candidates of a property', () => {
  const texts = (doc: typeof DOC, type: string, key: string): string[] => propertyCandidates(doc, type, key).map((candidate) => candidate.value);

  it('offers the vocabulary of a single-valued enum property to a document that stores no value, and none for a property that is no enum', () => {
    const purposes = propertyVocabulary('software_Package', 'software_primaryPurpose');
    assert.deepEqual(texts(EMPTY, 'software_Package', 'software_primaryPurpose'), purposes);
    assert.deepEqual(propertyVocabulary('software_Package', 'name'), []);
  });

  it('offers nothing where the schema has no vocabulary and the document stores no value', () => {
    assert.deepEqual(propertyCandidates(EMPTY, 'software_Package', 'name'), []);
    assert.deepEqual(propertyCandidates(EMPTY, 'x_Unknown', 'software_primaryPurpose'), []);
    assert.deepEqual(propertyCandidates(DOC, 'software_Package', 'software_downloadLocation'), []);
  });

  it('offers the values that the document stores under a property that is not an enum, the most frequent first, a class outside the schema included', () => {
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

  it('counts the values of the document it is given, so an edit moves a count in the edited document and in no other', () => {
    const versions = [{ value: '1.0', count: 2 }, { value: '2.0', count: 1 }];
    assert.deepEqual(propertyCandidates(DOC, 'software_Package', 'software_packageVersion'), versions);
    const edited = setProperty(DOC, 1, 'software_packageVersion', '3.0');
    assert.deepEqual(propertyCandidates(edited, 'software_Package', 'software_packageVersion'), [{ value: '1.0', count: 1 }, { value: '2.0', count: 1 }, { value: '3.0', count: 1 }]);
    assert.deepEqual(propertyCandidates(DOC, 'software_Package', 'software_packageVersion'), versions);
  });

  it('leaves out an empty text, a text of several lines, and a long text', () => {
    assert.deepEqual(propertyCandidates(DOC, 'software_Package', 'description'), []);
    assert.deepEqual(propertyCandidates(DOC, 'software_Package', 'comment'), []);
    assert.deepEqual(propertyCandidates(DOC, 'software_Package', 'software_copyrightText'), [{ value: 'NOASSERTION', count: 2 }]);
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

  it('enters the typed text when no candidate is highlighted, on the list or off it', () => {
    const { log, fire, type } = start('');
    type('homemade');
    fire('keydown', 'Enter');
    type('ins');
    fire('keydown', 'Enter');
    assert.deepEqual(log, ['enter homemade', 'enter ins']);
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
});
