import assert from 'node:assert/strict';
import { it } from 'node:test';
import { buildQuestionDialog, type Question } from '../src/app/question-dialog.ts';
import { freshRoot, openableDialogs } from './support/page.ts';

const ROLES = { dialog: 'question-dialog', text: 'question-text', no: 'question-no', yes: 'question-yes' };

function question(kind?: string): Question {
  return { ...(kind === undefined ? {} : { kind }), words: () => ({ title: 'Title', message: 'Message', no: 'No', yes: 'Yes', primary: false }), yes: () => {} };
}

it('a confirmation dialog without a kind leaves no data-kind after one with a kind', () => {
  const root = freshRoot();
  const built = buildQuestionDialog(globalThis.document, () => 'en', ROLES, question());
  root.append(built.dialog);
  openableDialogs(root);
  built.ask(question('same'));
  assert.equal(built.dialog.dataset['kind'], 'same');
  built.ask(question());
  assert.equal(built.dialog.hasAttribute('data-kind'), false);
});
