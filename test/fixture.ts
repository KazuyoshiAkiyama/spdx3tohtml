import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

export function fixture(name: string): string {
  return readFileSync(join(root, 'fixtures', name), 'utf8');
}

export function repoPath(...parts: string[]): string {
  return join(root, ...parts);
}

export function noticesJson(): string {
  return readFileSync(join(root, 'dist', 'notices.json'), 'utf8');
}

export function defaultConfigText(): string {
  return readFileSync(join(root, 'docs', 'config-reference.yaml'), 'utf8');
}
