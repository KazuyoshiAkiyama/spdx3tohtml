// The scripts of the page that hold gzip as base64.
export const KERNEL_ID = 'kernel';
export const IMAGE_ID = { main: 'image', base: 'diff-base' } as const;

export const dataStart = (id: string, attributes = ''): string => `<script type="text/plain" id="${id}"${attributes}>`;
export const DATA_END = '</script>\n';
