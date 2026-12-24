import type { Lang } from '../html/page.ts';
import { NO_EXPANSION, sameDepthScene, snapDepth, stepLimit, wholeIfNear, type DepthInfo, type Expansion } from '../model/depth.ts';
import type { CanvasKind } from '../model/presentation.ts';
import { text } from './i18n.ts';

const DEPTH_STEPS_MAX = 7;

interface DepthModel {
  max: number;
  limit: number | null;
  value?: number | null;
  disabled: boolean;
}

export interface DepthHandlers {
  set(limit: number | null): void;
  step(delta: number): void;
  slide(value: number): void;
  nudge(delta: number): void;
  settle(): void;
  begin?(): void;
  end?(): void;
}

const DEPTH_NUDGE = 0.25;

export interface DepthControl {
  update(model: DepthModel, lang: Lang): void;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function depthSteps(max: number): (number | null)[] {
  const numbered = Math.max(0, Math.min(max - 1, DEPTH_STEPS_MAX));
  const steps: (number | null)[] = [];
  for (let depth = 1; depth <= numbered; depth += 1) steps.push(depth);
  steps.push(null);
  return steps;
}

function thumbPlace(steps: readonly (number | null)[], limit: number | null): number {
  if (limit === null) return steps.length - 1;
  const numbered = steps.length - 1;
  return Math.max(0, Math.min(numbered - 1, limit - 1));
}

function valueAtPlace(steps: readonly (number | null)[], max: number, place: number): number {
  const last = steps.length - 1;
  const top = Math.max(1, max);
  if (last <= 0) return top;
  const at = Math.max(0, Math.min(last, place));
  if (at <= last - 1) return 1 + at;
  return last + (at - (last - 1)) * (top - last);
}

function placeOfValue(steps: readonly (number | null)[], max: number, value: number | null): number {
  const last = steps.length - 1;
  const top = Math.max(1, max);
  if (last <= 0 || value === null || value >= top) return Math.max(0, last);
  if (value <= last) return Math.max(0, value - 1);
  return last - 1 + (value - last) / (top - last);
}

function depthValueText(lang: Lang, model: DepthModel): string {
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

  const thumb = owner.createElement('div');
  thumb.className = 'depth-thumb';
  thumb.dataset['role'] = 'depth-thumb';

  const valueAt = (clientY: number): number | undefined => {
    const bounds = slider.getBoundingClientRect();
    if (bounds.height <= 0 || steps.length === 0) return undefined;
    const place = ((clientY - bounds.top) / bounds.height) * steps.length - 0.5;
    return valueAtPlace(steps, model.max, place);
  };
  const choose = (limit: number | null | undefined): void => {
    if (limit === undefined || model.disabled) return;
    handlers.set(limit);
  };
  const slide = (clientY: number): void => {
    const value = valueAt(clientY);
    if (value !== undefined) handlers.slide(value);
  };

  slider.addEventListener('pointerdown', (event) => {
    if (model.disabled) return;
    dragging = true;
    handlers.begin?.();
    slider.setPointerCapture?.(event.pointerId);
    slide(event.clientY);
  });
  slider.addEventListener('pointermove', (event) => {
    if (dragging) slide(event.clientY);
  });
  const release = (): void => {
    if (!dragging) return;
    dragging = false;
    handlers.settle();
    handlers.end?.();
  };
  slider.addEventListener('pointerup', release);
  slider.addEventListener('pointercancel', release);
  slider.addEventListener('wheel', (event) => {
    if (model.disabled || event.deltaY === 0) return;
    event.preventDefault();
    handlers.nudge(event.deltaY > 0 ? DEPTH_NUDGE : -DEPTH_NUDGE);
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
    slider.append(thumb);
    builtFor = model.max;
  };

  return {
    update(next, lang) {
      model = next;
      if (builtFor !== model.max) build();
      host.hidden = steps.length < 2;
      const place = thumbPlace(steps, model.limit);
      const moving = model.value ?? null;
      const at = moving === null ? place : placeOfValue(steps, model.max, moving);
      [...slider.querySelectorAll('[data-role="depth-step"]')].forEach((step, index) => {
        step.setAttribute('data-current', index === place ? 'true' : 'false');
        step.setAttribute('data-filled', index <= at ? 'true' : 'false');
      });
      thumb.style.top = `${((at + 0.5) / Math.max(1, steps.length)) * 100}%`;
      slider.setAttribute('data-moving', moving === null ? 'false' : 'true');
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

const DEPTH_SETTLE_DELAY = 200;

interface SliderPort {
  state: { readonly canvas: CanvasKind; readonly query: string; readonly type: string; readonly lang: Lang; depthLimit: number | null; expansion: Expansion };
  info(): DepthInfo;
  detail(): number | null;
  record(): void;
  keepDrawnSelection(): void;
  render(): void;
  setFade(at: number | null): void;
}

export interface DepthSlider {
  active(): boolean;
  at(): number | null;
  fade(): number | null;
  step(delta: number): void;
  forget(): void;
  update(): void;
  place(host: HTMLElement): void;
}

export function depthSlider({ state, info, detail, record, keepDrawnSelection, render, setFade }: SliderPort): DepthSlider {
  let control: DepthControl | null = null;
  let drag: 'idle' | 'pending' | 'recorded' = 'idle';
  let value: number | null = null;
  let settleTimer: ReturnType<typeof setTimeout> | null = null;

  function active(): boolean {
    return detail() === null && state.canvas === 'human' && state.query.trim() === '' && state.type === '';
  }

  function set(limit: number | null): void {
    const max = info().max;
    const next = limit !== null && limit >= max ? null : limit;
    const moving = value !== null;
    value = null;
    if (!active()) return;
    if (next === state.depthLimit) {
      if (moving) render();
      return;
    }
    if (drag !== 'recorded') record();
    if (drag === 'pending') drag = 'recorded';
    state.depthLimit = next;
    state.expansion = NO_EXPANSION;
    keepDrawnSelection();
    render();
  }

  function at(): number | null {
    return value ?? state.depthLimit;
  }

  function fade(): number | null {
    return active() ? at() : null;
  }

  function update(): void {
    control?.update({ max: info().max, limit: state.depthLimit, value, disabled: !active() }, state.lang);
  }

  function slide(to: number): void {
    if (!active()) return;
    const before = fade();
    value = Math.max(1, Math.min(info().max, wholeIfNear(to)));
    const after = fade();
    if (before !== null && sameDepthScene(before, after)) {
      setFade(after);
      update();
      return;
    }
    render();
  }

  function settle(): void {
    if (settleTimer !== null) clearTimeout(settleTimer);
    settleTimer = null;
    if (value === null) return;
    set(snapDepth(value, info().max));
  }

  function nudge(delta: number): void {
    if (!active()) return;
    slide((at() ?? info().max) + delta);
    if (settleTimer !== null) clearTimeout(settleTimer);
    settleTimer = setTimeout(settle, DEPTH_SETTLE_DELAY);
  }

  function step(delta: number): void {
    set(stepLimit(state.depthLimit, delta, info().max));
  }

  return {
    active,
    at,
    fade,
    step,
    forget() {
      value = null;
    },
    update,
    place(host) {
      control = createDepthControl(host, {
        set,
        step,
        slide,
        nudge,
        settle,
        begin() {
          drag = 'pending';
        },
        end() {
          drag = 'idle';
        },
      });
    },
  };
}
