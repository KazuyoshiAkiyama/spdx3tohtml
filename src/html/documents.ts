// The names of the documents of a page in the parts format, and the ids of their roots.
export type DocumentRole = 'main' | 'base';

export const DOCUMENTS: Readonly<Record<DocumentRole, { doc: string; rootId: string }>> = { main: { doc: 'main', rootId: 'spdx-root' }, base: { doc: 'base', rootId: 'diff-base' } };
