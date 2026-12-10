const JSON_ESCAPE: Record<string, string> = {
  '<': '\\u003c',
  '>': '\\u003e',
  '&': '\\u0026',
  '\u2028': '\\u2028',
  '\u2029': '\\u2029',
};

export function escapeJsonForScript(json: string): string {
  return json.replace(/[<>&\u2028\u2029]/g, (char) => JSON_ESCAPE[char] ?? char);
}

// The HTML parser turns U+0000 inside a script into U+FFFD, so the page
// would run a source that differs from the one that was built. The escape
// reads the same inside a string, a template, and a regular expression.
export function escapeEmbeddedSource(source: string): string {
  return source.replaceAll('</', '<\\/').replace(/<!-{2}/g, '<\\!--').replaceAll('\0', '\\u0000');
}

export function escapeHtmlText(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
