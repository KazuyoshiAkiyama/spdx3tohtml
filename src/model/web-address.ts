// The properties whose web address is a link.
export const ADDRESSES: ReadonlySet<string> = new Set(['software_downloadLocation', 'software_homePage']);

const WEB = /^https?:\/\/(?!\/)[^\s\\\p{Cc}\p{Cf}]+$/iu;

// The address to open, or null for a text that is not an absolute http or https
// URL. NOASSERTION, git+https and javascript: are not.
export function webAddress(value: string): string | null {
  if (!WEB.test(value)) return null;
  try {
    return new URL(value).href;
  } catch {
    return null;
  }
}
