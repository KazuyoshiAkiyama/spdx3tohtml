import { gzip } from 'node:zlib';
import { gzipBase64, type Codec } from './codec.ts';

// CompressionStream takes no compression level; zlib gives level 9.
export const gzipBase64Level9: Codec = {
  ...gzipBase64,
  pack: (text) => new Promise((resolve, reject) => gzip(text, { level: 9 }, (error, bytes) => (error ? reject(error) : resolve(bytes.toString('base64'))))),
};
