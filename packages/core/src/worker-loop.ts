export interface WorkerLoopHandle {
  stop: () => void;
  tickNow: () => Promise<void>;
}

export function startWorkerLoop(
  tick: () => Promise<unknown>,
  intervalMs: number,
  options: { initialDelayMs?: number; onError?: (error: unknown) => void } = {},
): WorkerLoopHandle {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running = false;

  const run = async () => {
    if (stopped || running) return;
    running = true;
    try {
      await tick();
    } catch (error) {
      if (options.onError) options.onError(error);
      else console.error("[cadence] Worker tick failed:", error);
    } finally {
      running = false;
      if (!stopped) {
        timer = setTimeout(() => {
          void run();
        }, intervalMs);
        timer.unref?.();
      }
    }
  };

  timer = setTimeout(() => {
    void run();
  }, options.initialDelayMs ?? 400);
  timer.unref?.();

  return {
    stop: () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    },
    tickNow: async () => {
      if (running) return;
      running = true;
      try {
        await tick();
      } finally {
        running = false;
      }
    },
  };
}
