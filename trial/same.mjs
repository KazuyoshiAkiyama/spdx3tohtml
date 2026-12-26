// Compares today's answers with those of the kernel, and counts.
import { createHash } from 'node:crypto';

let checks = 0, failures = 0;
export const differences = () => failures;
export const hashOf = (pieces) => { const hash = createHash('sha256'); for (const piece of pieces) hash.update(piece); return hash.digest('hex'); };

export function same(what, left, right) {
  checks++;
  const [a, b] = [left, right].map((value) => (ArrayBuffer.isView(value) ? Buffer.from(value.buffer, value.byteOffset, value.byteLength) : JSON.stringify(value)));
  if (typeof a === 'string' ? a === b : a.equals(b)) return;
  failures++;
  if (failures < 40) console.log(`DIFFERENT ${what}\n   today ${String(left).slice(0, 300)}\n   side  ${String(right).slice(0, 300)}`);
}

export function finish() {
  console.log(`${checks} comparisons, ${failures} differences`);
  process.exitCode = failures > 0 || checks === 0 ? 1 : 0;
}
