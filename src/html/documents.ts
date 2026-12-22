export type DocumentRole = 'main' | 'base';

export const DOCUMENTS: Readonly<Record<DocumentRole, { doc: string; rootId: string }>> = { main: { doc: 'main', rootId: 'spdx-root' }, base: { doc: 'base', rootId: 'diff-base' } };
