import type { NodeShape } from '../model/presentation.ts';

interface ShapeSource {
  name: string;
  glsl: string;
  uniforms: [];
  inradiusFactor: number;
}

export function shapeName(shape: NodeShape): string {
  return shape.replace('-', '_');
}

const SHAPE_SDF: Record<NodeShape, [inradiusFactor: number, body: string]> = {
  ellipse: [1, '  return length(uv) - size;'],
  'round-rectangle': [0.82, `
  float r = size * 0.24;
  vec2 q = abs(uv) - vec2(size * 0.82 - r);
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;`],
  rectangle: [0.62, `
  vec2 q = abs(uv) - vec2(size * 0.9, size * 0.62);
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);`],
  diamond: [0.7071, '  return (abs(uv.x) + abs(uv.y) - size) * 0.70710678;'],
  hexagon: [0.866, `
  const vec3 k = vec3(-0.866025404, 0.5, 0.577350269);
  vec2 p = abs(uv.yx);
  p -= 2.0 * min(dot(k.xy, p), 0.0) * k.xy;
  float r = size * 0.866025404;
  p -= vec2(clamp(p.x, -k.z * r, k.z * r), r);
  return length(p) * sign(p.y);`],
  tag: [0.6, `
  float h = size * 0.6;
  vec2 p = vec2(uv.x, abs(uv.y));
  vec2 n = normalize(vec2(h, size * 0.45));
  float tip = dot(p - vec2(size, 0.0), n);
  return max(max(p.y - h, -uv.x - size * 0.9), tip);`],
  rhomboid: [0.55, `
  float h = size * 0.55;
  float skew = 0.45;
  float x = uv.x - uv.y * skew;
  float w = size - h * skew;
  return max(abs(uv.y) - h, (abs(x) - w) / sqrt(1.0 + skew * skew));`],
};

export const NODE_SHAPES: readonly ShapeSource[] = (Object.entries(SHAPE_SDF) as [NodeShape, [number, string]][]).map(([kind, [inradiusFactor, body]]) => {
  const name = shapeName(kind);
  return { name, glsl: `\nfloat sdf_${name}(vec2 uv, float size) {\n${body}\n}\n`, uniforms: [], inradiusFactor };
});

export const SHAPE_OUTLINE: Record<NodeShape, string> = {
  ellipse: 'M10 2a8 8 0 1 0 0 16a8 8 0 1 0 0-16z',
  'round-rectangle': 'M6 3h8a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3z',
  rectangle: 'M2 5h16v10H2z',
  diamond: 'M10 2l8 8l-8 8l-8-8z',
  hexagon: 'M10 2l7 4v8l-7 4l-7-4V6z',
  tag: 'M2 4.5h10.5l5.5 5.5l-5.5 5.5H2z',
  rhomboid: 'M6 5h13l-5 10H1z',
};

export const SVG_NS = 'http://www.w3.org/2000/svg';

export function shapeIcon(owner: Document, shape: NodeShape, color: string): Element {
  const svg = owner.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('class', 'shape-icon');
  svg.setAttribute('aria-hidden', 'true');
  const path = owner.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', SHAPE_OUTLINE[shape]);
  path.setAttribute('fill', color);
  svg.append(path);
  return svg;
}
