export type SceneBufferStats = {
  readonly residentBytes: number;
  readonly peakBytes: number;
};

export type SceneBufferLedger = {
  readonly allocate: (bytes: number) => number;
  readonly release: (id: number) => void;
  readonly stats: () => SceneBufferStats;
};

export const createSceneBufferLedger = (): SceneBufferLedger => {
  const live = new Map<number, number>();
  let nextId = 0;
  let total = 0;
  let peak = 0;
  return {
    allocate: (bytes) => {
      const id = nextId++;
      live.set(id, bytes);
      total += bytes;
      peak = Math.max(peak, total);
      return id;
    },
    release: (id) => {
      const bytes = live.get(id);
      if (bytes === undefined) return;
      live.delete(id);
      total -= bytes;
    },
    stats: () => ({ residentBytes: total, peakBytes: peak }),
  };
};
