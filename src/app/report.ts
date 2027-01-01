import type { GraphStyle } from '../model/presentation.ts';
import type { DeleteImpact } from '../model/edit.ts';
import type { Lang } from '../html/page.ts';
import { text, type CopyKey } from './i18n.ts';

export type Report =
  | { kind: 'readOnly' }
  | { kind: 'notDrawn'; type: string; here: GraphStyle; other: GraphStyle | null }
  | { kind: 'rootNotDrawn' }
  | { kind: 'noMatch' }
  | { kind: 'found'; at: number; count: number; name: string }
  | { kind: 'bulk'; created: number; skipped: number }
  | { kind: 'deleted'; name: string; impact: DeleteImpact; referrers: number; withoutRootElement: number }
  | { kind: 'rooted'; name: string; count: number }
  | { kind: 'connected'; type: string; from: string; to: string };

const GRAPH_STYLE_LABEL = { simplified: 'graphSimplified', full: 'graphFull' } as const satisfies Record<GraphStyle, CopyKey>;

export function reportText(report: Report | null, lang: Lang): string {
  if (report === null) return '';
  if (report.kind === 'readOnly') return text(lang, 'read-only');
  if (report.kind === 'noMatch') return text(lang, 'noMatch');
  if (report.kind === 'found') return text(lang, 'found', { at: report.at, count: report.count, name: report.name });
  if (report.kind === 'rootNotDrawn') return text(lang, 'rootNotDrawn');
  if (report.kind === 'notDrawn') {
    if (report.other === null) return text(lang, 'notDrawn', { type: report.type });
    return text(lang, 'notDrawnHere', { type: report.type, here: text(lang, GRAPH_STYLE_LABEL[report.here]), other: text(lang, GRAPH_STYLE_LABEL[report.other]) });
  }
  if (report.kind === 'bulk') return text(lang, 'bulkResult', { created: report.created, skipped: report.skipped });
  if (report.kind === 'connected') return text(lang, 'connected', { type: report.type, from: report.from, to: report.to });
  if (report.kind === 'rooted') return text(lang, 'rooted', { name: report.name, count: report.count });
  const parts = [text(lang, 'deleted', { name: report.name })];
  const { removed, changed, properties, listed, imports } = report.impact;
  if (report.referrers > 0) parts.push(text(lang, 'deletedReferrers', { referrers: report.referrers }));
  if (removed + changed > 0) parts.push(text(lang, 'deletedCascade', { removed, changed }));
  if (listed > 0) parts.push(text(lang, 'listsTrimmed', { listed }));
  if (imports > 0) parts.push(text(lang, 'importsGone', { imports }));
  if (properties > 0) parts.push(text(lang, 'propertiesRemain', { properties }));
  if (report.withoutRootElement > 0) parts.push(text(lang, 'deletedWithoutRootElement', { withoutRootElement: report.withoutRootElement }));
  return parts.join(' ');
}
