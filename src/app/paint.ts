import type { EdgeKind } from '../model/presentation.ts';

export const INK = '#172033';
export const HALO_COLOR = '#fbfcfe';
export const HALO_OPACITY = 0.94;
export const HALO = 'rgba(251, 252, 254, 0.94)';
export const SELECTED_BACKDROP = '#fbe9b0';
export const FADED = 0.16;

export const DASH: Record<EdgeKind, { dash: number; gap: number }> = {
  structure: { dash: 0, gap: 0 },
  provenance: { dash: 7, gap: 5 },
  property: { dash: 2, gap: 4 },
};

export const BADGE_FILL = '#1d4e89';
export const BADGE_INK = '#f7fbff';
export const STAGE_INSET_LEFT = 44;

export function labelDepth(base: number, ratio: number): number {
  if (!(ratio > 0)) return base;
  return base + Math.max(0, Math.floor(Math.log2(1 / ratio) + 1e-9));
}
