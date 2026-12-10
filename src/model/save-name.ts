// The name that Save as proposes for the file.

const EDITED = /^(.*)\.edited(?:-(\d+))?$/;

// The stem of the proposed file. A document as it was read keeps its stem.
// An edited one takes `.edited`, and a stem that already ends with `.edited`
// or `.edited-N` takes the next number, so that each save of an edited
// document is a file of its own: `.edited`, `.edited-2`, `.edited-3`.
export function saveStem(stem: string, edited: boolean): string {
  if (!edited) return stem;
  const found = EDITED.exec(stem);
  if (!found) return `${stem}.edited`;
  const number = found[2] === undefined ? 1 : Number(found[2]);
  return `${found[1] ?? ''}.edited-${Math.max(number, 1) + 1}`;
}

// The name of the file that a location shows, or null when the path ends in
// a directory. The path is decoded, so the name is as the disk has it.
export function locationFileName(pathname: string): string | null {
  const last = pathname.split('/').at(-1) ?? '';
  if (last === '') return null;
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

// The stem of an HTML file name, or null for any other name.
export function htmlStem(name: string | null): string | null {
  const found = name === null ? null : /^(.+)\.html?$/i.exec(name);
  return found?.[1] ?? null;
}
