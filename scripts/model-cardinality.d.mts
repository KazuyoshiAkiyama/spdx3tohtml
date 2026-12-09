export interface ParsedRestriction {
  key: string;
  declaredBy: string;
  minCount?: number;
  maxCount?: number;
}

export const MODEL_REPOSITORY: string;
export const MODEL_TAG: string;
export function parseRestrictions(text: string, file?: string): ParsedRestriction[];
