import { it } from 'node:test';
import { fuzz } from './support/fuzz.ts';

const [from = NaN, to = NaN] = (process.env['FUZZ_SEEDS'] ?? '61-1000').split('-').map(Number);

it(`damaged documents of the seeds ${from} to ${to}: the command ends with 0 or 2, and the page opens exactly those of 0`, async () => {
  const { opened, refused } = await fuzz(from, to);
  console.log(`${opened} opened, ${refused} refused`);
});
