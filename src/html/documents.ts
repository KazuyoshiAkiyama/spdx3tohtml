export type DocumentRole = 'main' | 'base';

export const ROOT_ID: Readonly<Record<DocumentRole, string>> = { main: 'spdx-root', base: 'diff-base' };
