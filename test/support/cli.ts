import { tmpdir } from 'node:os';
import { PassThrough } from 'node:stream';
import { run, type CliIo } from '../../src/cli/run.ts';

export interface Outcome {
  code: number;
  out: string;
  err: string;
}

export function streams(): { stdout: PassThrough; stderr: PassThrough; out(): string; err(): string } {
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const out: Buffer[] = [];
  const err: Buffer[] = [];
  stdout.on('data', (chunk: Buffer) => out.push(chunk));
  stderr.on('data', (chunk: Buffer) => err.push(chunk));
  return { stdout, stderr, out: () => Buffer.concat(out).toString('utf8'), err: () => Buffer.concat(err).toString('utf8') };
}

export async function runCli(argv: string[], assets: Parameters<typeof run>[2], { stdin = [], cwd = tmpdir(), stdinIsTTY = false }: Partial<Pick<CliIo, 'stdin' | 'cwd' | 'stdinIsTTY'>> = {}): Promise<Outcome> {
  const io = streams();
  const code = await run(argv, { stdin, stdout: io.stdout, stderr: io.stderr, cwd, stdinIsTTY }, assets);
  return { code, out: io.out(), err: io.err() };
}
