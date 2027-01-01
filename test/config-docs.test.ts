import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { parseColumnConfig } from '../src/config/yaml.ts';
import { repoPath } from './fixture.ts';

interface Block {
  info: string;
  body: string;
  next: Block | undefined;
}

function blocks(text: string): Block[] {
  const found = [...text.matchAll(/^```([^\n]*)\n([\s\S]*?)^```$/gm)].map((match) => ({ info: match[1] ?? '', body: match[2] ?? '', next: undefined as Block | undefined }));
  found.forEach((block, at) => {
    block.next = found[at + 1];
  });
  return found;
}

describe('docs/command/config.md', () => {
  const page = readFileSync(repoPath('docs', 'command', 'config.md'), 'utf8');
  const yaml = blocks(page).filter((block) => block.info.startsWith('yaml'));

  it('has a YAML example of each kind', () => {
    assert.ok(yaml.some((block) => block.info === 'yaml'));
    assert.ok(yaml.filter((block) => block.info === 'yaml error').length >= 4);
  });

  it('parses every YAML example that is not marked as an error', () => {
    for (const block of yaml.filter((entry) => entry.info === 'yaml')) assert.doesNotThrow(() => parseColumnConfig(block.body), block.body);
  });

  it('fails every YAML example that is marked as an error, with the message that follows it', () => {
    for (const block of yaml.filter((entry) => entry.info === 'yaml error')) {
      assert.equal(block.next?.info, 'text', block.body);
      assert.throws(() => parseColumnConfig(block.body), { message: block.next?.body.trimEnd() });
    }
  });
});
