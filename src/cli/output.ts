import { randomUUID } from 'node:crypto';
import { constants as fsConstants, createWriteStream } from 'node:fs';
import { access, open, readlink, realpath, rename, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { finished, pipeline } from 'node:stream/promises';
import { oneLine } from '../model/one-line.ts';

export interface Output {
  temporary: string;
  put(piece: string | Uint8Array): Promise<void>;
  end(): Promise<void>;
  commit(): Promise<void>;
  abort(): Promise<void>;
}

export class OutputError extends Error {}

// realpath refuses a symbolic link whose file does not exist yet, so the links are followed one by one to the path to create.
async function linkTarget(path: string): Promise<string> {
  for (let hops = 0; hops < 40; hops += 1) {
    const link = await readlink(path).catch(() => null);
    if (link === null) return path;
    path = resolve(await realpath(dirname(path)), link);
  }
  throw new OutputError('Cannot write the output');
}

export async function openOutput(destination: string | null, stdout: NodeJS.WritableStream): Promise<Output> {
  const existing = destination === null ? null : await stat(destination).catch(() => null);
  if (existing?.isDirectory()) throw new OutputError('Cannot write the output');
  // The rename would replace a write-protected file, which a write in place refuses.
  if (destination !== null && existing?.isFile()) await access(destination, fsConstants.W_OK).catch(() => { throw new OutputError('Cannot write the output'); });
  const target = destination !== null && (existing === null || existing.isFile()) ? await realpath(destination).catch(() => linkTarget(destination)) : null;
  const temporary = target === null ? join(tmpdir(), `spdx3tohtml.${randomUUID()}.tmp`) : join(dirname(target), `.${basename(target)}.${randomUUID()}.tmp`);
  const handle = await open(temporary, 'wx').catch(() => {
    throw new OutputError(target === null ? `Cannot create a temporary file in ${oneLine(tmpdir())}. Set TMPDIR to a folder that can be written` : `Cannot create a temporary file next to ${oneLine(target)}`);
  });
  try {
    if (existing?.isFile()) await handle.chmod(existing.mode & 0o7777);
  } catch (error) {
    await handle.close();
    await rm(temporary, { force: true });
    throw error;
  }
  const sink = handle.createWriteStream({ highWaterMark: 1 << 20 });
  sink.on('error', () => {});
  return {
    temporary,
    put: (piece) => new Promise((resolve, reject) => { sink.write(piece, (error) => (error ? reject(error) : resolve())); }),
    async end() {
      sink.end();
      await finished(sink);
    },
    async commit() {
      if (target !== null) return rename(temporary, target);
      const page = await open(temporary);
      await rm(temporary);
      await pipeline(page.createReadStream(), destination === null ? stdout : createWriteStream(destination), { end: destination !== null });
    },
    async abort() {
      sink.destroy();
      await rm(temporary, { force: true });
    },
  };
}
