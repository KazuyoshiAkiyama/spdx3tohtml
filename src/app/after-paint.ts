const FRAME_WAIT_MS = 500;

// A background tab and an iframe outside the screen get no frames, so a timer runs the task there.
export function afterPaint(task: () => void): void {
  const run = (): void => {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    setTimeout(task, 0);
  };
  const frame = requestAnimationFrame(run);
  const timer = setTimeout(run, FRAME_WAIT_MS);
}
