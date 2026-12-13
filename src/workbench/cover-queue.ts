// Take a fresh measurement before each dispatch. Camera changes and a
// late aspect declaration can both move a Work into the viewport.
export function captureQueue(
  jobs: number[],
  signal: AbortSignal,
  priority: (i: number) => number,
  distance: (i: number) => number,
  render: (i: number, release: () => void) => Promise<void>,
) {
  function take() {
    let best = 0, newest = -1, nearest = Infinity;
    jobs.forEach((index, position) => {
      const visit = priority(index);
      const away = distance(index);
      if (visit > newest || (visit === newest && away < nearest)) {
        best = position;
        newest = visit;
        nearest = away;
      }
    });
    return jobs.splice(best, 1)[0];
  }

  // Give the first pair a chance to paint before saturating the main
  // thread. Reserve a media slot until drawing finishes. Ordinary pages
  // can release it before serialization, canvas and video on teardown.
  return new Promise<void>(resolve => {
    let limit = 2, active = 0, media = 0;
    function pump() {
      while (jobs.length && !signal.aborted && active < limit && media < 2) {
        active++;
        media++;
        let reserved = true;
        const release = () => {
          if (!reserved) return;
          reserved = false;
          media--;
          pump();
        };
        void render(take(), release).finally(() => {
          active--;
          limit = 4;
          if (reserved) release();
          else pump();
        });
      }
      if (!active) resolve();
    }
    pump();
  });
}
