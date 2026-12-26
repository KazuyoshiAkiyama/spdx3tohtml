export type DocumentRole = 'main' | 'base';

export const ROOT_ID: Readonly<Record<DocumentRole, string>> = { main: 'spdx-root', base: 'diff-base' };

// The scripts of the page on the kernel that hold gzip as base64.
export const KERNEL_ID = 'kernel';
export const IMAGE_ID: Readonly<Record<DocumentRole, string>> = { main: 'image', base: 'diff-base' };
