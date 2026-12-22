// The entry of the parts for Node.js: the codec of the command, which compresses at level 9.
import { gzip } from 'node:zlib';
import { gzipBase64, type Codec } from './codec.ts';

// Buffer writes base64 in a millisecond where the loop of btoa takes 200 ms on AGL.
export const gzipBase64Level9: Codec = {
  ...gzipBase64,
  pack: (text) => new Promise((resolve, reject) => gzip(text, { level: 9 }, (error, bytes) => (error ? reject(error) : resolve(bytes.toString('base64'))))),
};
