export interface Change { file: string; name: string; from?: string; to?: string; shipped: boolean; fixes: string[]; reason?: string; isNew?: boolean }
export const LOCK_FILES: string[];
export const DERIVED_FILES: string[];
export function kindOf(from: string, to: string): 'major' | 'minor' | 'patch' | 'older';
export function whyHeld(change: Pick<Change, 'from' | 'to' | 'shipped' | 'fixes'>): string | undefined;
export function shippedNames(thirdParty: string): Set<string>;
export function changesOf(file: string, before: string, after: string): Pick<Change, 'file' | 'name' | 'from' | 'to'>[];
export const RELEASE_FILES: string[];
export function notAllowed(files: string[], isRelease?: boolean): string[];
export function withRelease(changelog: string, version: string, date: string, updates: Pick<Change, 'name' | 'from' | 'to' | 'fixes'>[]): string;
