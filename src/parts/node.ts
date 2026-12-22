import { gzip } from 'node:zlib';
import type { Pack } from './codec.ts';

// CompressionStream takes no compression level; zlib gives level 9.
export const gzipBase64PackLevel9: Pack = (text) => new Promise((resolve, reject) => gzip(text, { level: 9 }, (error, bytes) => (error ? reject(error) : resolve(bytes.toString('base64')))));
