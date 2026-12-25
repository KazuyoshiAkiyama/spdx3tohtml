// The part of the command that reads the input and writes the data of the page: no licenses, warnings or app.
// usage: node command.mjs <today|js|kernel> <input.json> <output>   Prints milliseconds of each step and the peak memory of the process.
import { createReadStream, createWriteStream } from 'node:fs';
import { once } from 'node:events';
import { gzipSync } from 'node:zlib';
import { readInput } from '../src/convert/input.ts';
import { spdxWriter } from '../src/html/page.ts';
import { gzipBase64PackLevel9 } from '../src/parts/node.ts';
import { encoder } from './encode.mjs';
import { readImage } from './format.mjs';
import * as kernel from './kernel.mjs';
import { instance } from './kernel-node.mjs';
import { pack } from './pack.mjs';

const [side, input, output] = process.argv.slice(2);
const laps = {};
let last = performance.now();
const lap = (name) => { const now = performance.now(); laps[name] = Math.round(now - last); last = now; };
const out = createWriteStream(output);
const put = async (text) => { if (!out.write(text)) await once(out, 'drain'); };
const source = createReadStream(input, { highWaterMark: 1 << 20 });

async function putImage(image) {
  const packed = pack(image);
  lap('pack');
  const compressed = gzipSync(packed, { level: 9 });
  lap('gzip');
  await put(compressed.toString('base64'));
}

const start = performance.now();
if (side === 'today') {
  const writer = spdxWriter('main', gzipBase64PackLevel9, put);
  const { root } = await readInput(source, (element) => writer.add(element));
  await writer.end(root);
} else if (side === 'js') {
  const writer = encoder();
  const { root } = await readInput(source, (element) => writer.add(element));
  const bytes = writer.finish(root);
  lap('encode');
  await putImage(readImage(bytes.buffer, bytes.byteOffset));
} else {
  const encoding = kernel.encoding(instance());
  for await (const chunk of source) encoding.add(chunk);
  const image = encoding.end();
  lap('encode');
  await putImage(image);
}
out.end();
await once(out, 'finish');
lap('write');
console.log(JSON.stringify({ side, ms: Math.round(performance.now() - start), laps, peak: Math.round(process.resourceUsage().maxRSS / 1024), bytes: out.bytesWritten }));
