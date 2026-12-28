import { createHash } from 'node:crypto';

// What the generators of the synthetic samples share.
const digest = (algorithm) => (text) => createHash(algorithm).update(text).digest('hex');
export const sha1 = digest('sha1');
export const sha256 = digest('sha256');
export const sha512 = digest('sha512');
export const hash = (algorithm, hashValue) => ({ type: 'Hash', algorithm, hashValue });
export const entry = (key, value) => ({ type: 'DictionaryEntry', key, value });
export const externalId = (externalIdentifierType, identifier, more = {}) => ({
  type: 'ExternalIdentifier', externalIdentifierType, identifier, ...more,
});
export const externalRef = (externalRefType, locator, more = {}) => ({
  type: 'ExternalRef', externalRefType, locator: [locator], ...more,
});
export const minutesAfter = (time, minutes) => new Date(Date.parse(time) + minutes * 60_000).toISOString().replace('.000', '');
