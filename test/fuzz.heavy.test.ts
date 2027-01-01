import { it } from 'node:test';
import { fuzz } from './support/fuzz.ts';

const [from = 61, to = 1000] = (process.env['FUZZ_SEEDS'] ?? '').split('-').filter(Boolean).map(Number);

it(`damaged documents of the seeds ${from} to ${to}: the command ends with 0 or 2, and the page opens exactly those of 0`, async () => {
  const { opened, refused } = await fuzz(from, to);
  console.log(`${opened} opened, ${refused} refused`);
});
