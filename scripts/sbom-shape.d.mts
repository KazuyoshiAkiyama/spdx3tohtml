import type { JsonObject } from '../src/model/json.ts';

export interface Count { elements: number; bytes: number }
export interface Spread { min: number; median: number; p90: number; p99: number; max: number }
export interface Shape {
  elements: number;
  bytes: number;
  byProfile: Record<string, Count>;
  byTab: Record<string, Count>;
  byType: ({ type: string } & Count)[];
  relationships: Count & {
    shareOfElements: number;
    shareOfBytes: number;
    byRelationshipType: Record<string, number>;
    toLength: { mean: number; max: number };
  };
  packages: {
    count: number;
    subtreeElements: Spread;
    subtreeBytes: Spread;
    shared: Count;
    unowned: Count;
  };
  components: { count: number; largestElements: number; largestShare: number };
}

export function shape(graph: JsonObject[]): Shape;
