import type { Lang } from '../html/page.ts';
import { text } from './i18n.ts';

export const DEPTH_STEPS_MAX = 7;

export interface DepthModel {
  max: number;
  limit: number | null;
  disabled: boolean;
}

export interface DepthHandlers {
  set(limit: number | null): void;
  step(delta: number): void;
  begin?(): void;
  end?(): void;
}

export interface DepthControl {
  update(model: DepthModel, lang: Lang): void;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

export function depthSteps(max: number): (number | null)[] {
  const numbered = Math.max(0, Math.min(max - 1, DEPTH_STEPS_MAX));
  const steps: (number | null)[] = [];
  for (let depth = 1; depth <= numbered; depth += 1) steps.push(depth);
  steps.push(null);
  return steps;
}

export function thumbPlace(steps: readonly (number | null)[], limit: number | null): number {
  if (limit === null) return steps.length - 1;
  const numbered = steps.length - 1;
  return Math.max(0, Math.min(numbered - 1, limit - 1));
}

export function depthValueText(lang: Lang, model: DepthModel): string {
  if (model.limit === null) return text(lang, 'depthAll');
  return text(lang, 'depthValue', { depth: model.limit, max: model.max });
}

function layerGlyph(owner: Document, layers: number, full: boolean): Element {
  const svg = owner.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'depth-glyph');
  svg.setAttribute('aria-hidden', 'true');
  const gap = Math.min(5, 14 / Math.max(1, layers));
  const top = 12 - ((layers - 1) * gap) / 2 - 3;
  for (let layer = layers - 1; layer >= 0; layer -= 1) {
    const path = owner.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', `M12 ${top + layer * gap}l9 3l-9 3l-9-3z`);
    path.setAttribute('class', full ? 'depth-layer depth-layer-full' : 'depth-layer');
    svg.append(path);
  }
  return svg;
}

export function createDepthControl(host: HTMLElement, handlers: DepthHandlers): DepthControl {
  const owner = host.ownerDocument;
  const slider = owner.createElement('div');
  slider.className = 'depth-control';
  slider.dataset['role'] = 'depth';
  slider.setAttribute('role', 'slider');
  slider.setAttribute('aria-orientation', 'vertical');
  slider.tabIndex = 0;
  host.append(slider);
  let steps: (number | null)[] = [];
  let model: DepthModel = { max: 0, limit: null, disabled: true };
  let builtFor = -1;
  let dragging = false;

  const stepAt = (clientY: number): number | null | undefined => {
    const bounds = slider.getBoundingClientRect();
    if (bounds.height <= 0 || steps.length === 0) return undefined;
    const place = Math.floor(((clientY - bounds.top) / bounds.height) * steps.length);
    return steps[Math.max(0, Math.min(steps.length - 1, place))];
  };
  const choose = (limit: number | null | undefined): void => {
    if (limit === undefined || model.disabled) return;
    handlers.set(limit);
  };

  slider.addEventListener('pointerdown', (event) => {
    if (model.disabled) return;
    dragging = true;
    handlers.begin?.();
    slider.setPointerCapture?.(event.pointerId);
    choose(stepAt(event.clientY));
  });
  slider.addEventListener('pointermove', (event) => {
    if (dragging) choose(stepAt(event.clientY));
  });
  const release = (): void => {
    if (!dragging) return;
    dragging = false;
    handlers.end?.();
  };
  slider.addEventListener('pointerup', release);
  slider.addEventListener('pointercancel', release);
  slider.addEventListener('wheel', (event) => {
    if (model.disabled || event.deltaY === 0) return;
    event.preventDefault();
    handlers.step(event.deltaY > 0 ? 1 : -1);
  }, { passive: false });
  slider.addEventListener('keydown', (event) => {
    if (model.disabled) return;
    const key = event.key;
    if (key === 'ArrowDown' || key === 'ArrowRight') handlers.step(1);
    else if (key === 'ArrowUp' || key === 'ArrowLeft') handlers.step(-1);
    else if (key === 'Home') handlers.set(steps[0] ?? null);
    else if (key === 'End') handlers.set(null);
    else return;
    event.preventDefault();
  });

  const build = (): void => {
    while (slider.firstChild) slider.removeChild(slider.firstChild);
    steps = depthSteps(model.max);
    steps.forEach((limit, place) => {
      const step = owner.createElement('div');
      step.className = 'depth-step';
      step.dataset['role'] = 'depth-step';
      step.dataset['step'] = limit === null ? 'all' : String(limit);
      step.append(layerGlyph(owner, place + 1, limit === null));
      step.addEventListener('click', () => choose(limit));
      slider.append(step);
    });
    builtFor = model.max;
  };

  return {
    update(next, lang) {
      model = next;
      if (builtFor !== model.max) build();
      host.hidden = steps.length < 2;
      const place = thumbPlace(steps, model.limit);
      [...slider.children].forEach((step, index) => {
        step.setAttribute('data-current', index === place ? 'true' : 'false');
        step.setAttribute('data-filled', index <= place ? 'true' : 'false');
      });
      slider.setAttribute('aria-label', text(lang, 'depth'));
      slider.setAttribute('aria-valuemin', '1');
      slider.setAttribute('aria-valuemax', String(Math.max(1, model.max)));
      slider.setAttribute('aria-valuenow', String(model.limit ?? Math.max(1, model.max)));
      slider.setAttribute('aria-valuetext', depthValueText(lang, model));
      slider.setAttribute('aria-disabled', model.disabled ? 'true' : 'false');
      slider.title = depthValueText(lang, model);
    },
  };
}
