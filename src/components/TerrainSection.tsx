import { triangleCountFor } from "@web-gi/city-gen";
import { useCallback, useEffect, useRef, useState } from "react";

import { Section, Slider } from "@/components/controls";
import {
  TERRAIN_CELLS_RANGE,
  TERRAIN_RIVER_WIDTH_RANGE,
  TERRAIN_SEED_RANGE,
} from "@/gi/generated-terrain";
import type { RenderSettings } from "@/gi/settings";

const COMMIT_DELAY_MS = 250;

type TerrainControlsProps = {
  readonly settings: Pick<
    RenderSettings,
    "terrainSeed" | "terrainCells" | "terrainRiverWidth"
  >;
  readonly updateSettings: (patch: Partial<RenderSettings>) => void;
};

const isSeed = (value: number): boolean =>
  Number.isInteger(value) &&
  value >= TERRAIN_SEED_RANGE.min &&
  value <= TERRAIN_SEED_RANGE.max;

export const TerrainSection = ({
  settings,
  updateSettings,
}: TerrainControlsProps) => {
  const [draft, setDraft] = useState({
    seed: settings.terrainSeed,
    cells: settings.terrainCells,
    riverWidth: settings.terrainRiverWidth,
  });
  const [seedText, setSeedText] = useState(String(settings.terrainSeed));

  const settled =
    draft.seed === settings.terrainSeed &&
    draft.cells === settings.terrainCells &&
    draft.riverWidth === settings.terrainRiverWidth;
  const pending = useRef<typeof draft | null>(null);
  const commit = useRef(updateSettings);
  useEffect(() => {
    pending.current = settled ? null : draft;
    commit.current = updateSettings;
  });

  const flush = useCallback((): void => {
    const next = pending.current;
    if (next === null) return;
    commit.current({
      terrainSeed: next.seed,
      terrainCells: next.cells,
      terrainRiverWidth: next.riverWidth,
    });
  }, []);

  useEffect(() => {
    if (settled) return;
    const timer = setTimeout(flush, COMMIT_DELAY_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [draft, settled, flush]);

  useEffect(() => flush, [flush]);

  return (
    <Section title="Terrain generation">
      <div className="text-sm text-neutral-200">
        <label htmlFor="terrain-seed" className="block">
          Seed
        </label>
        <div className="mt-1 flex gap-2">
          <input
            type="number"
            id="terrain-seed"
            min={TERRAIN_SEED_RANGE.min}
            max={TERRAIN_SEED_RANGE.max}
            step={1}
            value={seedText}
            onChange={(event) => {
              setSeedText(event.target.value);
              const seed = event.target.valueAsNumber;
              if (isSeed(seed)) setDraft((current) => ({ ...current, seed }));
            }}
            className="w-full rounded border border-neutral-700 bg-neutral-800 px-2 py-1 text-xs text-neutral-200"
          />
          <button
            type="button"
            onClick={() => {
              const seed = Math.floor(
                Math.random() * (TERRAIN_SEED_RANGE.max + 1),
              );
              setSeedText(String(seed));
              setDraft((current) => ({ ...current, seed }));
            }}
            className="rounded border border-neutral-700 bg-neutral-800 px-2 py-1 text-xs text-neutral-200 hover:bg-neutral-700"
          >
            Random
          </button>
        </div>
      </div>
      <Slider
        label="Grid cells"
        value={draft.cells}
        min={TERRAIN_CELLS_RANGE.min}
        max={TERRAIN_CELLS_RANGE.max}
        step={1}
        format={(value) =>
          `${String(value)} (${String(triangleCountFor(value))} triangles)`
        }
        onChange={(cells) => {
          setDraft((current) => ({ ...current, cells }));
        }}
      />
      <Slider
        label="River width"
        value={draft.riverWidth}
        min={TERRAIN_RIVER_WIDTH_RANGE.min}
        max={TERRAIN_RIVER_WIDTH_RANGE.max}
        step={0.05}
        format={(value) => value.toFixed(2)}
        onChange={(riverWidth) => {
          setDraft((current) => ({ ...current, riverWidth }));
        }}
      />
    </Section>
  );
};
