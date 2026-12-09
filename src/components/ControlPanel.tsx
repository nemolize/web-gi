import {
  type KeyboardEvent as ReactKeyboardEvent,
  memo,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";

import {
  TERRAIN_CELLS_RANGE,
  TERRAIN_RIVER_WIDTH_RANGE,
  TERRAIN_SEED_MAX,
} from "@/gi/generated-terrain";
import { clamp } from "@/gi/math";
import { MESH_SCENE_CREDITS, meshSceneSource } from "@/gi/mesh-models";
import type { SelectableScene } from "@/gi/scene";
import {
  BENCHMARK_ONLY_SCENES,
  isMeshScene,
  MESH_SCENE_VARIANTS,
  SCENE_LABELS,
  SCENE_VARIANTS,
} from "@/gi/scene";
import type {
  AntiAliasing,
  RenderMode,
  RenderSettings,
  RestirMethod,
} from "@/gi/settings";
import {
  ANTI_ALIASING_MODES,
  antiAliasingApplies,
  EXPOSURE_RANGE,
  LATITUDE_RANGE,
  LIGHTING_DIVISORS,
  LONGITUDE_RANGE,
  sceneChangePatch,
  SUN_DAY_RANGE,
  SUN_HOUR_RANGE,
  sunTimePatch,
  supportsReducedLighting,
} from "@/gi/settings";

const ANTI_ALIASING_LABELS: Readonly<Record<AntiAliasing, string>> = {
  off: "Off",
  fxaa: "FXAA",
  smaa: "SMAA",
  taa: "TAA",
};

const sceneOptions = (active: SelectableScene) =>
  [
    ...SCENE_VARIANTS.filter(
      (variant) =>
        variant === active ||
        !BENCHMARK_ONLY_SCENES.some((hidden) => hidden === variant),
    ),
    ...MESH_SCENE_VARIANTS.filter(
      (variant) => meshSceneSource(variant) !== undefined,
    ),
  ].map((value) => ({ value, label: SCENE_LABELS[value] }));

type ToggleProps = {
  readonly label: string;
  readonly checked: boolean;
  readonly disabled: boolean;
  readonly onChange: (checked: boolean) => void;
};

const FOCUSABLE_CONTROL_SELECTOR =
  'a[href]:not([tabindex="-1"]), button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';
const DESKTOP_MEDIA_QUERY = "(min-width: 64rem)";

const Toggle = ({ label, checked, disabled, onChange }: ToggleProps) => (
  <label
    className={`flex items-center gap-2 text-sm ${
      disabled ? "text-neutral-600" : "text-neutral-200"
    }`}
  >
    <input
      type="checkbox"
      checked={checked}
      disabled={disabled}
      onChange={(event) => {
        onChange(event.target.checked);
      }}
      className="size-4 accent-sky-400"
    />
    {label}
  </label>
);

const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

const formatDayOfYear = (day: number): string => {
  let remaining = day;
  for (const [index, length] of MONTH_DAYS.entries()) {
    if (remaining <= length) return `${String(index + 1)}/${String(remaining)}`;
    remaining -= length;
  }
  return "12/31";
};

const formatHour = (hour: number): string => {
  const minutes = Math.round(hour * 60);
  const pad = (value: number): string => String(value).padStart(2, "0");
  return `${pad(Math.floor(minutes / 60) % 24)}:${pad(minutes % 60)}`;
};

type SliderProps = {
  readonly label: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly format: (value: number) => string;
  readonly onChange: (value: number) => void;
  readonly disabled?: boolean;
  readonly shown?: number;
};

const Slider = ({
  label,
  value,
  min,
  max,
  step,
  format,
  onChange,
  disabled,
  shown = value,
}: SliderProps) => (
  <label
    className={`block text-sm ${
      disabled === true ? "text-neutral-600" : "text-neutral-200"
    }`}
  >
    <span className="flex justify-between">
      <span>{label}</span>
      <span className="font-mono text-neutral-400">{format(shown)}</span>
    </span>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      disabled={disabled}
      onChange={(event) => {
        onChange(Number(event.target.value));
      }}
      className="mt-1 w-full accent-sky-400"
    />
  </label>
);

type SegmentedProps<T extends string> = {
  readonly label: string;
  readonly value: T;
  readonly options: readonly { readonly value: T; readonly label: string }[];
  readonly onChange: (value: T) => void;
};

const Segmented = <T extends string>({
  label,
  value,
  options,
  onChange,
}: SegmentedProps<T>) => (
  <div className="text-sm text-neutral-200">
    <span className="block">{label}</span>
    <div
      role="radiogroup"
      aria-label={label}
      className="mt-1 flex overflow-hidden rounded border border-neutral-700"
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          onClick={() => {
            onChange(option.value);
          }}
          className={`grow px-2 py-1 text-xs ${
            option.value === value
              ? "bg-sky-500 text-white"
              : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  </div>
);

type SelectProps<T extends string> = {
  readonly label: string;
  readonly disabled?: boolean;
  readonly value: T;
  readonly options: readonly { readonly value: T; readonly label: string }[];
  readonly onChange: (value: T) => void;
};

const Select = <T extends string>({
  label,
  disabled = false,
  value,
  options,
  onChange,
}: SelectProps<T>) => (
  <label className="block text-sm text-neutral-200">
    <span>{label}</span>
    <select
      // Without it the accessible name is the label plus every option's text,
      // because the label wraps the select's own subtree.
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(event) => {
        const selected = options.find(
          (option) => option.value === event.target.value,
        );
        if (selected !== undefined) onChange(selected.value);
      }}
      className="mt-1 w-full rounded border border-neutral-700 bg-neutral-800 px-2 py-1 text-xs text-neutral-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  </label>
);

const Section = ({
  title,
  children,
}: {
  readonly title: string;
  readonly children: React.ReactNode;
}) => (
  <section
    aria-label={title}
    className="space-y-2 border-t border-neutral-800 pt-3 first:border-0 first:pt-0"
  >
    <h2 className="text-xs font-semibold tracking-widest text-neutral-500 uppercase">
      {title}
    </h2>
    {children}
  </section>
);

export type ControlPanelProps = {
  readonly settings: RenderSettings;
  readonly updateSettings: (patch: Partial<RenderSettings>) => void;
  readonly resetView: () => void;
  readonly meteredExposure: number;
  readonly joysticksVisible: boolean;
  readonly onJoysticksVisibleChange: (visible: boolean) => void;
};

type SettingsSectionsProps = Pick<
  ControlPanelProps,
  | "settings"
  | "updateSettings"
  | "resetView"
  | "meteredExposure"
  | "joysticksVisible"
  | "onJoysticksVisibleChange"
>;

const TERRAIN_COMMIT_DELAY_MS = 250;

const TerrainSection = ({
  settings,
  updateSettings,
}: Pick<SettingsSectionsProps, "settings" | "updateSettings">) => {
  const seedId = useId();
  const [draft, setDraft] = useState({
    cells: settings.terrainCells,
    riverWidth: settings.terrainRiverWidth,
  });

  useEffect(() => {
    if (
      draft.cells === settings.terrainCells &&
      draft.riverWidth === settings.terrainRiverWidth
    ) {
      return;
    }
    const timer = setTimeout(() => {
      updateSettings({
        terrainCells: draft.cells,
        terrainRiverWidth: draft.riverWidth,
      });
    }, TERRAIN_COMMIT_DELAY_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [
    draft,
    settings.terrainCells,
    settings.terrainRiverWidth,
    updateSettings,
  ]);

  return (
    <Section title="Terrain generation">
      <div className="text-sm text-neutral-200">
        <label htmlFor={seedId} className="block">
          Seed
        </label>
        <div className="mt-1 flex gap-2">
          <input
            type="number"
            id={seedId}
            min={0}
            max={TERRAIN_SEED_MAX}
            step={1}
            value={settings.terrainSeed}
            onChange={(event) => {
              const seed = event.target.valueAsNumber;
              if (
                Number.isInteger(seed) &&
                seed >= 0 &&
                seed <= TERRAIN_SEED_MAX
              ) {
                updateSettings({ terrainSeed: seed });
              }
            }}
            className="w-full rounded border border-neutral-700 bg-neutral-800 px-2 py-1 text-xs text-neutral-200"
          />
          <button
            type="button"
            onClick={() => {
              updateSettings({
                terrainSeed: Math.floor(Math.random() * (TERRAIN_SEED_MAX + 1)),
              });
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
          `${String(value)} (${String(2 * value * value)} triangles)`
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

const SettingsSections = memo(
  ({
    settings,
    updateSettings,
    resetView,
    meteredExposure,
    joysticksVisible,
    onJoysticksVisibleChange,
  }: SettingsSectionsProps) => {
    const restir = settings.mode === "restir";
    const bdpt = restir && settings.restirMethod === "bdpt";
    const denoised = settings.mode !== "reference";
    const motionUnsupported = !denoised || bdpt;
    const motionControlsOff = motionUnsupported || !settings.smoothMotion;

    return (
      <>
        <Section title="Renderer">
          <Segmented<RenderMode>
            label="Mode"
            value={settings.mode}
            options={[
              { value: "restir", label: "ReSTIR" },
              { value: "path-traced", label: "Denoised PT" },
              { value: "reference", label: "Reference PT" },
            ]}
            onChange={(mode) => {
              updateSettings({ mode });
            }}
          />
          {restir && (
            <Select<RestirMethod>
              label="ReSTIR method"
              value={settings.restirMethod}
              options={[
                { value: "gi", label: "ReSTIR" },
                { value: "pt-fallback", label: "ReSTIR + PT fallback" },
                { value: "bdpt", label: "ReSTIR BDPT" },
              ]}
              onChange={(restirMethod) => {
                updateSettings({ restirMethod });
              }}
            />
          )}
          <Select<SelectableScene>
            label="Scene"
            value={settings.scene}
            options={sceneOptions(settings.scene)}
            onChange={(scene) => {
              updateSettings(sceneChangePatch(scene, settings));
            }}
          />
          {isMeshScene(settings.scene) &&
            MESH_SCENE_CREDITS[settings.scene] !== undefined && (
              <p
                className="text-xs text-neutral-400"
                data-testid="scene-credit"
              >
                {MESH_SCENE_CREDITS[settings.scene]}
              </p>
            )}
        </Section>

        {settings.scene === "generatedTerrain" && (
          <TerrainSection settings={settings} updateSettings={updateSettings} />
        )}

        <Section title="Sun">
          <Slider
            label="Latitude"
            value={settings.latitudeDeg}
            min={LATITUDE_RANGE.min}
            max={LATITUDE_RANGE.max}
            step={0.1}
            format={(value) =>
              `${Math.abs(value).toFixed(1)}° ${value < 0 ? "S" : "N"}`
            }
            onChange={(latitudeDeg) => {
              updateSettings(sunTimePatch(settings, { latitudeDeg }));
            }}
          />
          <Slider
            label="Longitude"
            value={settings.longitudeDeg}
            min={LONGITUDE_RANGE.min}
            max={LONGITUDE_RANGE.max}
            step={0.1}
            format={(value) =>
              `${Math.abs(value).toFixed(1)}° ${value < 0 ? "W" : "E"}`
            }
            onChange={(longitudeDeg) => {
              updateSettings(sunTimePatch(settings, { longitudeDeg }));
            }}
          />
          <Slider
            label="Date"
            value={settings.sunDayOfYear}
            min={SUN_DAY_RANGE.min}
            max={SUN_DAY_RANGE.max}
            step={1}
            format={formatDayOfYear}
            onChange={(day) => {
              updateSettings(sunTimePatch(settings, { sunDayOfYear: day }));
            }}
          />
          <Slider
            label="Time of day"
            value={settings.sunHour}
            min={SUN_HOUR_RANGE.min}
            max={SUN_HOUR_RANGE.max}
            step={0.25}
            format={formatHour}
            onChange={(hour) => {
              updateSettings(sunTimePatch(settings, { sunHour: hour }));
            }}
          />
          <p className="text-xs text-neutral-400">
            Only scenes with a sun respond. The clock is that of the time zone
            nearest the longitude. The sun is drawn at its true size, about half
            a degree across; the glare makes it easy to find. Sunlight through
            glass casts no caustics.
          </p>
        </Section>

        <Section title={bdpt ? "Direct light" : "Direct light (ReSTIR DI)"}>
          <Toggle
            label="Enabled"
            checked={settings.diEnabled}
            disabled={!restir}
            onChange={(diEnabled) => {
              updateSettings({ diEnabled });
            }}
          />
          {!bdpt && (
            <>
              <Toggle
                label="Temporal reuse"
                checked={settings.diTemporal}
                disabled={!restir || !settings.diEnabled}
                onChange={(diTemporal) => {
                  updateSettings({ diTemporal });
                }}
              />
              <Toggle
                label="Spatial reuse"
                checked={settings.diSpatial}
                disabled={!restir || !settings.diEnabled}
                onChange={(diSpatial) => {
                  updateSettings({ diSpatial });
                }}
              />
              <Slider
                label="RIS candidates"
                value={settings.diCandidates}
                min={1}
                max={128}
                step={1}
                format={(value) => `M = ${String(value)}`}
                onChange={(diCandidates) => {
                  updateSettings({ diCandidates });
                }}
              />
            </>
          )}
        </Section>

        <Section
          title={
            bdpt ? "Indirect light / path reuse" : "Indirect light (ReSTIR GI)"
          }
        >
          <Toggle
            label="Enabled"
            checked={settings.giEnabled}
            disabled={!restir}
            onChange={(giEnabled) => {
              updateSettings({ giEnabled });
            }}
          />
          <Toggle
            label="Temporal reuse"
            checked={settings.giTemporal}
            disabled={!restir || (!bdpt && !settings.giEnabled)}
            onChange={(giTemporal) => {
              updateSettings({ giTemporal });
            }}
          />
          <Toggle
            label="Spatial reuse"
            checked={settings.giSpatial}
            disabled={!restir || (!bdpt && !settings.giEnabled)}
            onChange={(giSpatial) => {
              updateSettings({ giSpatial });
            }}
          />
          <Slider
            label="Bounces"
            value={settings.maxBounces}
            min={1}
            max={12}
            step={1}
            format={(value) => String(value)}
            onChange={(maxBounces) => {
              updateSettings({ maxBounces });
            }}
          />
        </Section>

        <Section title="Reuse & filtering">
          <Slider
            label="Spatial neighbours"
            value={settings.spatialSamples}
            min={0}
            max={32}
            step={1}
            format={(value) => String(value)}
            onChange={(spatialSamples) => {
              updateSettings({ spatialSamples });
            }}
          />
          <Slider
            label="Spatial radius (world)"
            value={settings.spatialRadius}
            min={0.005}
            max={0.16}
            step={0.005}
            format={(value) => value.toFixed(3)}
            onChange={(spatialRadius) => {
              updateSettings({ spatialRadius });
            }}
          />
          <Slider
            label="A-trous falloff (world)"
            value={settings.atrousTangentSigma}
            min={0.02}
            max={0.32}
            step={0.01}
            format={(value) => value.toFixed(2)}
            onChange={(atrousTangentSigma) => {
              updateSettings({ atrousTangentSigma });
            }}
          />
          <Slider
            label="Accumulation window"
            value={settings.maxHistory}
            min={1}
            max={1024}
            step={1}
            format={(value) => `${String(value)} frames`}
            onChange={(maxHistory) => {
              updateSettings({ maxHistory });
            }}
          />
          <Toggle
            label="À-trous filter"
            checked={settings.denoise}
            disabled={!denoised}
            onChange={(denoise) => {
              updateSettings({ denoise });
            }}
          />
        </Section>

        <Section title="Output">
          <Toggle
            label="Smooth camera motion"
            checked={settings.smoothMotion}
            disabled={motionUnsupported}
            onChange={(smoothMotion) => {
              updateSettings({ smoothMotion });
            }}
          />
          <p className="text-xs text-neutral-400">
            Render at a reduced resolution while moving, then restore full
            detail. Not used by Reference PT or BDPT.
          </p>
          <Slider
            label="Resolution while moving"
            value={settings.motionResolutionScale}
            min={0.25}
            max={0.95}
            step={0.05}
            disabled={motionControlsOff}
            format={(value) => `${String(Math.round(value * 100))}%`}
            onChange={(motionResolutionScale) => {
              updateSettings({ motionResolutionScale });
            }}
          />
          <Slider
            label="Wait before restoring"
            value={settings.motionRestoreDelayMs}
            min={50}
            max={1000}
            step={50}
            disabled={motionControlsOff}
            format={(value) => `${String(value)} ms`}
            onChange={(motionRestoreDelayMs) => {
              updateSettings({ motionRestoreDelayMs });
            }}
          />
          <Select<string>
            label="Lighting resolution"
            value={String(settings.lightingDivisor)}
            disabled={!supportsReducedLighting(settings)}
            options={LIGHTING_DIVISORS.map((divisor) => ({
              value: String(divisor),
              label: divisor === 1 ? "Full" : `1/${String(divisor)}`,
            }))}
            onChange={(selected) => {
              const lightingDivisor = LIGHTING_DIVISORS.find(
                (divisor) => String(divisor) === selected,
              );
              if (lightingDivisor !== undefined) {
                updateSettings({ lightingDivisor });
              }
            }}
          />
          <p className="text-xs text-neutral-400">
            Light at a fraction of each dimension and upsample along surface
            edges. Not used by Reference PT or BDPT.
          </p>
          <Slider
            label="Resolution scale"
            value={settings.resolutionScale}
            min={0.25}
            max={1}
            step={0.05}
            format={(value) => `${String(Math.round(value * 100))}%`}
            onChange={(resolutionScale) => {
              updateSettings({ resolutionScale });
            }}
          />
          <Toggle
            label="Automatic brightness"
            checked={settings.autoExposure}
            disabled={false}
            onChange={(autoExposure) => {
              updateSettings(
                autoExposure
                  ? { autoExposure }
                  : {
                      autoExposure,
                      exposure: clamp(
                        meteredExposure,
                        EXPOSURE_RANGE.min,
                        EXPOSURE_RANGE.max,
                      ),
                    },
              );
            }}
          />
          <p className="text-xs text-neutral-400">
            The exposure slider shows the automatic value while automatic
            brightness is on.
          </p>
          <Slider
            label="Exposure"
            value={
              settings.autoExposure
                ? clamp(meteredExposure, EXPOSURE_RANGE.min, EXPOSURE_RANGE.max)
                : settings.exposure
            }
            shown={settings.autoExposure ? meteredExposure : settings.exposure}
            disabled={settings.autoExposure}
            min={EXPOSURE_RANGE.min}
            max={EXPOSURE_RANGE.max}
            step={0.05}
            format={(value) => value.toFixed(2)}
            onChange={(exposure) => {
              updateSettings({ exposure });
            }}
          />
          {antiAliasingApplies(settings) ? (
            <Select<AntiAliasing>
              label="Anti-aliasing"
              value={settings.antiAliasing}
              options={ANTI_ALIASING_MODES.map((value) => ({
                value,
                label: ANTI_ALIASING_LABELS[value],
              }))}
              onChange={(antiAliasing) => {
                updateSettings({ antiAliasing });
              }}
            />
          ) : (
            <Select<string>
              label="Anti-aliasing"
              value="progressive"
              disabled
              options={[
                { value: "progressive", label: "Progressive sampling" },
              ]}
              onChange={() => undefined}
            />
          )}
          <Toggle
            label="Glare"
            checked={settings.glare}
            disabled={false}
            onChange={(glare) => {
              updateSettings({ glare });
            }}
          />
          <Toggle
            label="Lens flare"
            checked={settings.lensFlare}
            disabled={false}
            onChange={(lensFlare) => {
              updateSettings({ lensFlare });
            }}
          />
          <p className="text-xs text-neutral-400">
            Glare, lens flare and anti-aliasing change only how the image is
            shown, not the light that is computed.
          </p>
          <Toggle
            label="Joysticks"
            checked={joysticksVisible}
            disabled={false}
            onChange={onJoysticksVisibleChange}
          />
          <button
            type="button"
            onClick={resetView}
            className="w-full rounded border border-neutral-700 bg-neutral-800 px-2 py-1 text-sm text-neutral-200 hover:bg-neutral-700"
          >
            Reset view
          </button>
        </Section>
      </>
    );
  },
);

export const ControlPanel = ({
  settings,
  updateSettings,
  resetView,
  meteredExposure,
  joysticksVisible,
  onJoysticksVisibleChange,
}: ControlPanelProps) => {
  const [isOpen, setIsOpen] = useState(false);
  const openButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const lastFocusedControlRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!isOpen) return;

    closeButtonRef.current?.focus();
  }, [isOpen]);

  useEffect(() => {
    const desktopQuery = window.matchMedia(DESKTOP_MEDIA_QUERY);
    let focusFrame: number | undefined;

    const scheduleFocus = (getTarget: () => HTMLElement | null | undefined) => {
      if (focusFrame !== undefined) window.cancelAnimationFrame(focusFrame);
      focusFrame = window.requestAnimationFrame(() => {
        getTarget()?.focus();
        focusFrame = undefined;
      });
    };

    const closeAtDesktopWidth = (event: MediaQueryListEvent): void => {
      const activeElement = document.activeElement;
      const focusWasDropped = activeElement === document.body;
      const focusWasInPanel =
        panelRef.current?.contains(activeElement) === true ||
        (focusWasDropped &&
          panelRef.current?.contains(lastFocusedControlRef.current) === true);
      const focusWasOnOpener =
        activeElement === openButtonRef.current ||
        (focusWasDropped &&
          lastFocusedControlRef.current === openButtonRef.current);
      const activePanelControlIsVisible =
        activeElement instanceof HTMLElement &&
        panelRef.current?.contains(activeElement) === true &&
        activeElement.getClientRects().length > 0;

      if (event.matches) {
        setIsOpen(false);
        if (
          (focusWasInPanel || focusWasOnOpener) &&
          !activePanelControlIsVisible
        ) {
          scheduleFocus(() =>
            Array.from(
              panelRef.current?.querySelectorAll<HTMLElement>(
                FOCUSABLE_CONTROL_SELECTOR,
              ) ?? [],
            ).find((control) => control.getClientRects().length > 0),
          );
        }
      } else if (focusWasInPanel) {
        scheduleFocus(() => openButtonRef.current);
      }
    };

    desktopQuery.addEventListener("change", closeAtDesktopWidth);
    return () => {
      desktopQuery.removeEventListener("change", closeAtDesktopWidth);
      if (focusFrame !== undefined) window.cancelAnimationFrame(focusFrame);
    };
  }, []);

  const closePanel = (): void => {
    setIsOpen(false);
    openButtonRef.current?.focus();
  };

  const handlePanelKeyDown = (event: ReactKeyboardEvent<HTMLElement>): void => {
    if (!isOpen) return;

    if (event.key === "Escape") {
      event.preventDefault();
      closePanel();
      return;
    }

    if (event.key !== "Tab" || panelRef.current === null) return;

    const focusableControls = panelRef.current.querySelectorAll<HTMLElement>(
      FOCUSABLE_CONTROL_SELECTOR,
    );
    const firstControl = focusableControls.item(0);
    const lastControl = focusableControls.item(focusableControls.length - 1);

    if (event.shiftKey && document.activeElement === firstControl) {
      event.preventDefault();
      lastControl.focus();
    } else if (!event.shiftKey && document.activeElement === lastControl) {
      event.preventDefault();
      firstControl.focus();
    }
  };

  return (
    <>
      <button
        ref={openButtonRef}
        type="button"
        aria-controls="render-controls"
        aria-expanded={isOpen}
        aria-hidden={isOpen}
        tabIndex={isOpen ? -1 : undefined}
        onFocus={() => {
          lastFocusedControlRef.current = openButtonRef.current;
        }}
        onClick={() => {
          setIsOpen(true);
        }}
        className="fixed top-3 right-3 z-30 min-h-11 rounded-full border border-neutral-700 bg-neutral-950/90 px-4 text-sm font-medium text-neutral-100 shadow-lg backdrop-blur hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 lg:hidden"
      >
        Controls
      </button>

      {isOpen && (
        <div
          aria-hidden="true"
          onPointerDown={closePanel}
          className="fixed inset-0 z-30 bg-black/55 lg:hidden"
        />
      )}

      <aside
        ref={panelRef}
        id="render-controls"
        aria-label="Rendering controls"
        role={isOpen ? "dialog" : undefined}
        aria-modal={isOpen ? true : undefined}
        onFocusCapture={(event) => {
          if (event.target instanceof HTMLElement) {
            lastFocusedControlRef.current = event.target;
          }
        }}
        onKeyDown={handlePanelKeyDown}
        className={`fixed inset-x-0 bottom-0 z-40 flex max-h-[78svh] flex-col gap-4 overflow-y-auto overscroll-contain rounded-t-2xl border-t border-neutral-700 bg-neutral-950 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl lg:static lg:z-auto lg:max-h-none lg:w-80 lg:shrink-0 lg:translate-y-0 lg:rounded-none lg:border-t-0 lg:border-l lg:border-neutral-800 lg:p-4 lg:shadow-none ${
          isOpen
            ? "visible translate-y-0"
            : "invisible translate-y-full lg:visible"
        }`}
      >
        <header className="sticky -top-4 z-10 -mx-4 -mt-4 flex items-start justify-between border-b border-neutral-800 bg-neutral-950 px-4 py-3 lg:static lg:mx-0 lg:mt-0 lg:block lg:border-0 lg:bg-transparent lg:p-0">
          <div>
            <h1 className="text-lg font-semibold text-neutral-100">web-gi</h1>
            <p className="text-xs text-neutral-500">
              Real-time global illumination — ReSTIR DI/GI on WebGPU
            </p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            aria-label="Close controls"
            onClick={closePanel}
            className="-mr-2 grid size-11 shrink-0 place-items-center rounded-full text-2xl leading-none text-neutral-400 hover:bg-neutral-800 hover:text-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 lg:hidden"
          >
            <span aria-hidden="true">×</span>
          </button>
        </header>

        <SettingsSections
          settings={settings}
          updateSettings={updateSettings}
          resetView={resetView}
          meteredExposure={meteredExposure}
          joysticksVisible={joysticksVisible}
          onJoysticksVisibleChange={onJoysticksVisibleChange}
        />
        <a
          href="/?diagnostics=core"
          className="text-sm text-neutral-400 underline"
        >
          GPU diagnostics
        </a>
      </aside>
    </>
  );
};
