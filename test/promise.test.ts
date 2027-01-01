import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { devNull } from 'node:os';
import { describe, it } from 'node:test';
import { parseCli } from '../src/cli/args.ts';
import { PALETTE_CLASSES, RELATIONSHIP_CLASSES } from '../src/model/catalog.ts';
import { isFetched, SAMPLES, sampleText } from './corpus.ts';
import { repoPath } from './fixture.ts';

const read = (path: string): string => readFileSync(repoPath(path), 'utf8');

// The tests that hold each item of "The compatibility promise of 1.0" in docs/project/roadmap-v1.md: the name of a test file or a path, then a text in it, such as a part of the name of a test.
type Held = [file: string, name: string][];

const CHOICES: Held = [['cli-contract.heavy', 'a page that has those four choices and no other'], ['cli-contract', 'write the same page without an option as with its default']];

const OPTIONS: Record<string, Held> = {
  '--output': [['cli-contract', 'writes the page of -o <file> to standard output'], ['cli', 'names the output after the input'], ['stream-input', 'refuses an output path that is the input file']],
  '--title': [['theme', 'is the title of the page and the title that the header shows'], ['theme', 'is the name of the input file without its suffix'], ['cli', 'writes spdx3tohtml.html for standard input']],
  '--lang': CHOICES,
  '--icon': [['theme', 'embeds the image as the favicon of the page'], ['theme', 'refuses a file of another type']],
  '--theme': [...CHOICES, ['theme', 'lists the eighteen themes, with the default first']],
  '--edit': CHOICES,
  '--view': CHOICES,
  '--config': [['column-config', 'gives the page the layout of the file'], ['column-config', 'refuses an unreadable file with exit 2']],
  '--vex': [['vex-cli', 'embeds the statements of two files in the order given']],
  '--diff': [['diff-cli', 'embeds the old document with its base name'], ['diff-cli', 'adds nothing to a page that is written without it']],
  '--adapter': [['adapter', 'embed the file as it is before the program'], ['adapter', 'read no standard input, and write no document without an input file']],
  '--adapter-connect': [['adapter', 'change connect-src only'], ['adapter', 'refuse a source that is not self or an origin']],
  '--license-texts': [['license-texts', 'is on by default'], ['license-texts', 'off embeds none']],
  '--print-default-config': [['config-reference', 'is what --print-default-config of the built command prints']],
  '--serve': [['cli', 'serves the generated page on localhost and answers other paths with 404']],
  '--port': [['cli', 'serves on port 4173 unless -p says otherwise']],
  '--help': [['cli-contract', 'prints the text of']],
  '--version': [['cli', 'writes help and version without reading an input']],
  rehash: [['verification-code', 'writes the document with the codes computed again to stdout'], ['verification-code', 'writes to the path of -o, reads standard input'], ['cli-contract', "argv: ['rehash', '--help']"]],
};

const EXIT_CODES: Record<string, Held> = {
  0: [['cli-contract', 'writes the page of -o <file> to standard output']],
  2: [['cli-contract', 'writes one line to standard error, and leaves no file']],
  3: [['cli-contract', "['in.json', '-o', 'no-such-dir/out.html'], code: EXIT.writing"], ['cli', 'exits 3 when --serve finds its port busy']],
  130: [['cli', 'stops at SIGINT and SIGTERM while it waits for its input']],
  134: [['promise', 'Node.js aborts with 134 when its memory ends']],
  143: [['cli', 'stops at SIGINT and SIGTERM while it waits for its input']],
};

const REST: Record<string, Held> = {
  'The meaning of exported JSON-LD': [['test/support/edit-property.ts', 'edit property: ${sample.file} seed ${seed}'], ['test/support/corpus-documents.ts', 'is exported as JSON-LD with the same normalized document'], ['promise', 'every class that the page can edit is in a document of the round trip']],
  'Reproducible pages': [['reproducibility', 'write the same bytes for'], ['.github/workflows/ci.yml', 'The same pages on']],
  'SPDX 3.0.1': [['test/support/corpus-documents.ts', 'schema issues']],
  'The adapter': [['adapter', 'opens nothing when the adapter is missing or wrong'], ['adapter', 'sends what Export JSON-LD writes'], ['adapter', 'takes a value from save for a failure'], ['adapter', 'cancels the loading']],
  'Node.js 22 or later': [['.github/workflows/ci.yml', 'node-version: [22, 24, 26]']],
};

const help = read('test/golden/help.txt');

describe('the compatibility promise', () => {
  it('names a test for each option, subcommand and exit code', () => {
    const options = [...help.matchAll(/^ {2}(?:-\w, | {4})(--[\w-]+)/gm)].map(([, name]) => name);
    assert.deepEqual(Object.keys(OPTIONS), [...options, 'rehash'].sort((a, b) => Object.keys(OPTIONS).indexOf(a!) - Object.keys(OPTIONS).indexOf(b!)));
    const codes = read('docs/command/cli.md').split('\n## Exit codes\n')[1]!.split('\n## ')[0]!;
    assert.deepEqual(Object.keys(EXIT_CODES), [...codes.matchAll(/^\| (\d+) \|/gm)].map(([, code]) => code));
  });

  it('names a test for each other row of the promise', () => {
    const promised = read('docs/project/roadmap-v1.md').split('| Promised | What the promise covers |')[1]!.split('\n\n')[0]!;
    assert.deepEqual(['The command line', ...Object.keys(REST)], [...promised.matchAll(/^\| ([^-|][^|]*) \|/gm)].map(([, item]) => item));
  });

  for (const [item, held] of Object.entries({ ...OPTIONS, ...EXIT_CODES, ...REST })) {
    it(`${item}: the named tests exist`, () => {
      assert.ok(held.length > 0);
      for (const [file, name] of held) assert.ok(read(file.includes('/') ? file : `test/${file}.test.ts`).includes(name), `${file} has no "${name}"`);
    });
  }

  it('gives the short form of an option the meaning of the long one', () => {
    const pairs = [...help.matchAll(/^ {2}(-\w), (--[\w-]+)( <)?/gm)];
    assert.equal(pairs.length, 5);
    for (const [, short, long, value] of pairs) {
      const given = value ? ['8080'] : [], parsed = parseCli([long!, ...given]);
      assert.notDeepEqual(parsed, parseCli([]), long);
      assert.deepEqual(parseCli([short!, ...given]), parsed, long);
    }
  });

  it('has these defaults', () => {
    assert.deepEqual(parseCli([]), { kind: 'convert', input: null, output: null, title: null, lang: 'en', icon: null, theme: 'default', edit: true, licenseTexts: true, view: 'both', config: null, vex: [], diff: null, adapter: null, connect: null, serve: false, port: 4173 });
  });

  it('every class that the page can edit is in a document of the round trip', () => {
    const found = new Set<unknown>();
    const visit = (value: unknown): void => {
      if (typeof value !== 'object' || value === null) return;
      if ('type' in value) found.add(value.type);
      Object.values(value).forEach(visit);
    };
    for (const sample of SAMPLES) if (sample.file.startsWith('fixtures/') && !isFetched(sample) && sample.expect.exit === 0) visit(JSON.parse(sampleText(sample)));
    assert.deepEqual([...PALETTE_CLASSES, ...RELATIONSHIP_CLASSES].filter((cls) => !found.has(cls)), []);
  });

  it('Node.js aborts with 134 when its memory ends', { skip: process.platform === 'win32' && 'POSIX signals only' }, () => {
    const graph = Array.from({ length: 200_000 }, (_, at) => ({ type: 'Tool', spdxId: `urn:t${at}`, name: `t${at}` }));
    const { status, signal } = spawnSync(process.execPath, ['--max-old-space-size=8', repoPath('dist', 'cli.js'), '-o', devNull], { input: JSON.stringify({ '@graph': graph }), timeout: 60_000 });
    // A shell shows an end by SIGABRT, signal 6, as 128 + 6.
    assert.deepEqual([status, signal], [null, 'SIGABRT']);
  });
});
