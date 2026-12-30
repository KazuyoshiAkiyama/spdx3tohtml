export const LINK_PROPERTIES: ReadonlySet<string> = new Set(['software_downloadLocation', 'software_homePage']);

const WEB = /^https?:\/\/(?!\/)[^\s\\\p{Cc}\p{Cf}]+$/iu;

// What stands between the repository and the hash of a commit. GitLab, Gitea and Forgejo take no tag or branch here.
const COMMIT_PATHS: ReadonlyMap<string, string> = new Map([
  ['github.com', '/commit/'],
  ['gitlab.com', '/-/commit/'],
  ['gitlab.freedesktop.org', '/-/commit/'],
  ['gitlab.gnome.org', '/-/commit/'],
  ['salsa.debian.org', '/-/commit/'],
  ['bitbucket.org', '/commits/'],
  ['codeberg.org', '/commit/'],
  ['gitea.com', '/commit/'],
  ['git.sr.ht', '/commit/'],
  ['android.googlesource.com', '/+/'],
  ['chromium.googlesource.com', '/+/'],
]);

// The address to open, or null for a text that is not an absolute http, https,
// git+http or git+https URL.
export function webAddress(value: string): string | null {
  const address = value.replace(/^git\+/i, '');
  if (!WEB.test(address)) return null;
  try {
    const url = new URL(address);
    return address === value ? url.href : repositoryAddress(url);
  } catch {
    return null;
  }
}

function repositoryAddress(url: URL): string {
  const path = url.pathname + url.search, at = path.indexOf('@', 2);
  const repository = url.origin + (at < 0 ? path : path.slice(0, at)), commitPath = COMMIT_PATHS.get(url.host);
  const [commit] = at < 0 ? /(?<=^#)[0-9a-f]{40}$/i.exec(url.hash) ?? [] : /^[0-9a-f]{7,64}$/i.exec(path.slice(at + 1)) ?? [];
  return commitPath === undefined || commit === undefined || url.search !== '' ? repository : repository.replace(/(\.git)?\/?$/, '') + commitPath + commit.toLowerCase();
}
