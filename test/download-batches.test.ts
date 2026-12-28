import assert from 'node:assert/strict';
import { it } from 'node:test';
import { blobWriter } from '../src/app/download.ts';

it('a download of more than one batch of 16,000,000 characters holds every piece once, in order', async () => {
  const pieces = ['<head>', 'a'.repeat(16_000_000), '<middle>', 'b'.repeat(16_000_000), '<tail>'];
  const writer = blobWriter('text/html');
  for (const piece of pieces) writer.put(piece);
  const blob = writer.end();
  assert.equal(blob.type, 'text/html');
  assert.equal(blob.size, 32_000_020);
  // Each seam alone: a failed comparison of the whole text would print all of it.
  const around = (at: number): Promise<string> => blob.slice(at - 2, at + 10).text();
  assert.deepEqual(
    [await blob.slice(0, 8).text(), await around(16_000_006), await around(32_000_014), await blob.slice(-8).text()],
    ['<head>aa', 'aa<middle>bb', 'bb<tail>', 'bb<tail>'],
  );
});
