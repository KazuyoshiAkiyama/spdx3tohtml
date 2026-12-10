import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { htmlStem, locationFileName, saveStem } from '../src/model/save-name.ts';

describe('the name that Save as proposes', () => {
  it('keeps the stem of a document that was not edited', () => {
    assert.equal(saveStem('report', false), 'report');
    assert.equal(saveStem('report.edited', false), 'report.edited');
    assert.equal(saveStem('report.edited-4', false), 'report.edited-4');
  });

  it('adds .edited to the stem of an edited document', () => {
    assert.equal(saveStem('report', true), 'report.edited');
    assert.equal(saveStem('rich-sample.en', true), 'rich-sample.en.edited');
    assert.equal(saveStem('edited', true), 'edited.edited');
    assert.equal(saveStem('report.edited.final', true), 'report.edited.final.edited');
  });

  it('takes the next number when the stem already ends with .edited or .edited-N', () => {
    assert.equal(saveStem('report.edited', true), 'report.edited-2');
    assert.equal(saveStem('report.edited-2', true), 'report.edited-3');
    assert.equal(saveStem('report.edited-9', true), 'report.edited-10');
    assert.equal(saveStem('report.edited-0', true), 'report.edited-2');
    assert.equal(saveStem(saveStem(saveStem('report', true), true), true), 'report.edited-3');
  });

  it('reads the file name of a location and the stem of an HTML name', () => {
    assert.equal(locationFileName('/home/me/My%20SBOM.edited.html'), 'My SBOM.edited.html');
    assert.equal(locationFileName('/examples/'), null);
    assert.equal(locationFileName(''), null);
    assert.equal(locationFileName('/a/100%.html'), '100%.html');
    assert.equal(htmlStem('My SBOM.edited.html'), 'My SBOM.edited');
    assert.equal(htmlStem('page.HTM'), 'page');
    assert.equal(htmlStem('data.json'), null);
    assert.equal(htmlStem('.html'), null);
    assert.equal(htmlStem(null), null);
  });
});
