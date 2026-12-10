import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseHTML } from 'linkedom';
import { attachCombobox } from '../src/app/combobox.ts';
import { filterCandidates, propertyCandidates, SUGGESTION_LIMIT } from '../src/model/suggest.ts';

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

describe('candidates of a property', () => {
  it('offers the vocabulary of a single-valued enum property in the order of the schema', () => {
    const purposes = propertyCandidates('software_Package', 'software_primaryPurpose');
    assert.deepEqual(purposes.slice(0, 3), ['application', 'archive', 'bom']);
    assert.ok(purposes.includes('install'));
    assert.ok(propertyCandidates('Relationship', 'relationshipType').includes('dependsOn'));
    assert.ok(propertyCandidates('software_File', 'software_primaryPurpose').includes('install'));
  });

  it('offers nothing for another kind of property, a list of enum values, or an unknown class', () => {
    assert.deepEqual(propertyCandidates('software_Package', 'name'), []);
    assert.deepEqual(propertyCandidates('software_Package', 'software_additionalPurpose'), []);
    assert.deepEqual(propertyCandidates('simplelicensing_LicenseExpression', 'simplelicensing_licenseExpression'), []);
    assert.deepEqual(propertyCandidates('x_Unknown', 'software_primaryPurpose'), []);
  });
});

describe('combobox', () => {
  const { document, Event } = parseHTML('<!DOCTYPE html><body></body></html>');
  const start = (value: string, candidates: readonly string[] = PURPOSES) => {
    document.body.replaceChildren();
    const wrap = document.createElement('div');
    const input = document.createElement('input');
    input.value = value;
    wrap.append(input);
    document.body.append(wrap);
    const log: string[] = [];
    attachCombobox(input, { lang: 'en', candidates }, { enter: () => log.push(`enter ${input.value}`), cancel: () => log.push('cancel') });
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

  it('opens no list for a read-only input', () => {
    const { input, fire, list } = start('library');
    input.setAttribute('readonly', '');
    fire('focus');
    fire('keydown', 'ArrowDown');
    assert.equal(list(), null);
  });
});
