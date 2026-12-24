const EDITED = /^(.*)\.edited(?:-(\d+))?$/;

export function editedStem(stem: string, edited: boolean): string {
  if (!edited) return stem;
  const found = EDITED.exec(stem);
  if (!found) return `${stem}.edited`;
  const number = found[2] === undefined ? 1 : Number(found[2]);
  return `${found[1] ?? ''}.edited-${Math.max(number, 1) + 1}`;
}

export function locationFileName(pathname: string): string | null {
  const last = pathname.split('/').at(-1) ?? '';
  if (last === '') return null;
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

export function htmlStem(name: string | null): string | null {
  const found = name === null ? null : /^(.+)\.html?$/i.exec(name);
  return found?.[1] ?? null;
}
