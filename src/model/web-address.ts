export const LINK_PROPERTIES: ReadonlySet<string> = new Set(['software_downloadLocation', 'software_homePage']);

const WEB = /^https?:\/\/(?!\/)[^\s\\\p{Cc}\p{Cf}]+$/iu;

const GITLAB = '/-/commit/';
// The clone address of these servers shows no pages.
const PAGES: readonly (readonly [clone: RegExp, page: string])[] = [
  [/^https?:\/\/(?:[^/@]*@)?gerrit\.automotivelinux\.org\/gerrit\//i, 'https://git.automotivelinux.org/'],
  [/^https?:\/\/(?:[^/@]*@)?git\.savannah\.gnu\.org\/git\//i, 'https://git.savannah.gnu.org/cgit/'],
];
// What stands between the repository and the hash of a commit. GitLab, Gitea and Forgejo take no tag or branch here.
const COMMIT_PATHS: ReadonlyMap<string, string> = new Map([
  ['github.com', '/commit/'],
  ['salsa.debian.org', GITLAB],
  ['bitbucket.org', '/commits/'],
  ['codeberg.org', '/commit/'],
  ['gitea.com', '/commit/'],
  ['git.sr.ht', '/commit/'],
  ['git.automotivelinux.org', '/commit/?id='],
  ['git.kernel.org', '/commit/?id='],
  ['git.savannah.gnu.org', '/commit/?id='],
  ['git.yoctoproject.org', '/commit/?id='],
  ['android.googlesource.com', '/+/'],
  ['chromium.googlesource.com', '/+/'],
  ['gerrit.googlesource.com', '/+/'],
  ['go.googlesource.com', '/+/'],
]);

const NEEDS_GIT: ReadonlySet<string> = new Set(['git.kernel.org', 'git.savannah.gnu.org']);

// The address to open, or null for a text that is not an absolute http, https,
// git+http or git+https URL.
export function webAddress(value: string): string | null {
  const address = value.replace(/^git\+/i, '');
  if (!WEB.test(address)) return null;
  try {
    return address === value ? new URL(value).href : repositoryAddress(new URL(PAGES.reduce((text, [clone, page]) => text.replace(clone, page), address)));
  } catch {
    return null;
  }
}

function repositoryAddress(url: URL): string {
  const path = url.pathname + url.search, at = path.indexOf('@', 2), known = url.host.startsWith('gitlab.') ? GITLAB : COMMIT_PATHS.get(url.host);
  const [commit] = at < 0 ? /(?<=^#)[0-9a-f]{40}$/i.exec(url.hash) ?? [] : /^[0-9a-f]{7,64}$/i.exec(path.slice(at + 1)) ?? [];
  if (path === '/') return url.origin;
  // Some hosts that are not listed find the repository only with its .git, so it stays there.
  const end = known === undefined ? /\/?$/ : /(\.git)?\/?$/;
  const repository = url.origin + (at < 0 ? path : path.slice(0, at)).replace(end, NEEDS_GIT.has(url.host) ? '.git' : '');
  return commit === undefined || url.search !== '' ? repository : repository + (known ?? '/commit/') + commit.toLowerCase();
}
