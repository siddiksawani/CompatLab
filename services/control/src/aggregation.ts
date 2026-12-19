// One drain per process. A commit during a drain requests another pass so
// jobs created after the current SELECT do not have to wait for the timer.
export function aggregationScheduler(
  drain: () => Promise<{ failed: number }>,
  reportFailure: () => void,
) {
  let running: Promise<void> | undefined;
  let requested = false;
  async function run() {
    try {
      while (requested) {
        requested = false;
        try {
          if ((await drain()).failed) reportFailure();
        } catch {
          reportFailure();
        }
      }
    } finally {
      running = undefined;
    }
  }
  function wake() {
    requested = true;
    running ??= Promise.resolve().then(run);
    return running;
  }
  return { wake, idle: () => running ?? Promise.resolve() };
}
