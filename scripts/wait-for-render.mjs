// Waits until a page has no frame and no short timer left to run, in place of a fixed time.
export const DEADLINE = 60_000;

// Runs in the page before its scripts, by addInitScript.
export function trackPending() {
  const frame = window.requestAnimationFrame.bind(window);
  const cancelFrame = window.cancelAnimationFrame.bind(window);
  const timer = window.setTimeout.bind(window);
  const cancelTimer = window.clearTimeout.bind(window);
  const pending = new Map();
  window.requestAnimationFrame = (run) => {
    const id = frame((now) => {
      pending.delete(`frame ${id}`);
      run(now);
    });
    pending.set(`frame ${id}`, String(run));
    return id;
  };
  window.cancelAnimationFrame = (id) => {
    pending.delete(`frame ${id}`);
    cancelFrame(id);
  };
  window.setTimeout = (run, delay, ...args) => {
    // A timer of more than a second takes away a notice that has been read, as the copy status goes after 6 s. No step reads the notice after that.
    if (delay > 1000) return timer(run, delay, ...args);
    const id = timer(() => {
      pending.delete(`timer ${id}`);
      run(...args);
    }, delay);
    pending.set(`timer ${id}`, `${delay} ms ${run}`);
    return id;
  };
  window.clearTimeout = (id) => {
    pending.delete(`timer ${id}`);
    cancelTimer(id);
  };
  const settled = (limit) => new Promise((resolve, reject) => {
    const deadline = timer(() => {
      const left = [...pending].map(([id, what]) => `${id}: ${what.replace(/\s+/g, ' ').slice(0, 120)}`);
      reject(new Error(`the page did not stop changing in ${limit} ms, still pending: ${left.join(' | ') || (drawn() ? 'nothing, but it draws no frames' : 'the shell of the page or the graph')}`));
    }, limit);
    // Nothing here tracks the work of the page before it draws its shell, and while it draws a graph.
    const drawn = () => document.querySelector('[data-role="app-title"]') !== null && !document.querySelector('[data-role="graph-drawing"]:not([hidden])');
    let quiet = 0;
    const look = () => {
      quiet = pending.size === 0 && drawn() ? quiet + 1 : 0;
      if (quiet < 2) {
        next();
        return;
      }
      cancelTimer(deadline);
      resolve();
    };
    // A resize observer runs after the frame callbacks, so look only when the frame is over.
    const next = () => frame(() => timer(look, 0));
    next();
  });
  window.smoke = { settled, wheels: 0 };
  window.addEventListener('wheel', () => { window.smoke.wheels += 1; }, { capture: true, passive: true });
}

export async function waitForRender(page) {
  await page.evaluate((limit) => window.smoke.settled(limit), DEADLINE);
}
