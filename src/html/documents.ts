export type DocumentRole = 'main' | 'base';

// The name of a document in its part scripts is its role.
export const ROOT_ID: Readonly<Record<DocumentRole, string>> = { main: 'spdx-root', base: 'diff-base' };
