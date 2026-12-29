import { Hint, Segmented, Select, Slider, Toggle } from "@nemolize/frame-ui";
import { X } from "lucide-react";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  memo,
  useEffect,
  useRef,
  useState,
} from "react";

import { CameraSection } from "@/components/CameraSection";
import { Section } from "@/components/controls";
import {
  formatDayOfYear,
  formatHour,
  snapToDefault,
  unbroken,
} from "@/components/format";
import { NavigationSection } from "@/components/NavigationSection";
import { Pinnable } from "@/components/Pinnable";
import { QualitySection } from "@/components/QualitySection";
import { SceneControlsSection } from "@/components/SceneControlsSection";
import { SceneCredit } from "@/components/SceneCredit";
import { meshSceneSource } from "@/gi/mesh-models";
import { FULL_MOON_AGE_DAYS, MOON_AGE_RANGE } from "@/gi/moon";
import type { SelectableScene } from "@/gi/scene";
import {
  BENCHMARK_ONLY_SCENES,
  MESH_SCENE_VARIANTS,
  SCENE_LABELS,
  SCENE_VARIANTS,
} from "@/gi/scene";
import { sceneControlSection } from "@/gi/scene-controls";
import type { RenderMode, RenderSettings, RestirMethod } from "@/gi/settings";
import {
  ATROUS_TANGENT_SIGMA_RANGE,
  DI_CANDIDATES_RANGE,
  LATITUDE_RANGE,
  LONGITUDE_RANGE,
  MAX_BOUNCES_RANGE,
  MAX_HISTORY_RANGE,
  sceneChangePatch,
  sceneDefaultSettings,
  SPATIAL_RADIUS_RANGE,
  SPATIAL_SAMPLES_RANGE,
  SUN_DAY_RANGE,
  SUN_HOUR_RANGE,
  sunTimePatch,
} from "@/gi/settings";

// Safari before 17 has no popovers, and rejects the selector.
const hasOpenPopover = (root: HTMLElement | null): boolean =>
  typeof CSS !== "undefined" &&
  CSS.supports("selector(:popover-open)") &&
  root?.querySelector(":popover-open") != null;

const sceneOptions = (active: SelectableScene) =>
  [
    ...SCENE_VARIANTS,
    ...MESH_SCENE_VARIANTS.filter(
      (variant) => meshSceneSource(variant) !== undefined,
    ),
  ]
    .filter(
      (variant) =>
        variant === active ||
        !BENCHMARK_ONLY_SCENES.some((hidden) => hidden === variant),
    )
    .map((value) => ({ value, label: SCENE_LABELS[value] }));

const FOCUSABLE_CONTROL_SELECTOR =
  'a[href]:not([tabindex="-1"]), button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';
const DESKTOP_MEDIA_QUERY = "(min-width: 64rem)";

export type ControlPanelProps = {
  readonly settings: RenderSettings;
  readonly presentedScene: SelectableScene | null;
  readonly updateSettings: (patch: Partial<RenderSettings>) => void;
  readonly resetView: () => void;
  readonly reproductionUrl: () => string | null;
  readonly meteredExposure: number;
  readonly joysticksVisible: boolean;
  readonly onJoysticksVisibleChange: (visible: boolean) => void;
};

type SettingsSectionsProps = Pick<
  ControlPanelProps,
  | "settings"
  | "presentedScene"
  | "updateSettings"
  | "resetView"
  | "reproductionUrl"
  | "meteredExposure"
  | "joysticksVisible"
  | "onJoysticksVisibleChange"
>;

const SettingsSections = memo(
  ({
    settings,
    presentedScene,
    updateSettings,
    resetView,
    reproductionUrl,
    meteredExposure,
    joysticksVisible,
    onJoysticksVisibleChange,
  }: SettingsSectionsProps) => {
    const sceneControls = sceneControlSection(settings.scene);
    const restir = settings.mode === "restir";
    const bdpt = restir && settings.restirMethod === "bdpt";
    const denoised = settings.mode !== "reference";
    const defaults = sceneDefaultSettings(settings.scene);

    return (
      <div>
        <Section title="Renderer" pinSection="Renderer">
          <Pinnable id="mode" label="Mode">
            <Segmented<RenderMode>
              label="Mode"
              defaultValue={defaults.mode}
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
          </Pinnable>
          {restir && (
            <Pinnable id="restirMethod" label="ReSTIR method">
              <Select<RestirMethod>
                label="ReSTIR method"
                defaultValue={defaults.restirMethod}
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
            </Pinnable>
          )}
          <Pinnable id="scene" label="Scene">
            <Select<SelectableScene>
              label="Scene"
              value={settings.scene}
              options={sceneOptions(settings.scene)}
              onChange={(scene) => {
                updateSettings(sceneChangePatch(scene, settings));
              }}
            />
          </Pinnable>
          <SceneCredit presentedScene={presentedScene} />
        </Section>

        {sceneControls !== undefined && (
          <SceneControlsSection
            key={settings.scene}
            title={sceneControls.title}
            controls={sceneControls.controls}
            settings={settings}
            updateSettings={updateSettings}
          />
        )}

        <Section title="Sun" pinSection="Sun">
          <Pinnable id="latitude" label="Latitude">
            <Slider
              label="Latitude"
              defaultValue={defaults.latitudeDeg}
              value={settings.latitudeDeg}
              min={LATITUDE_RANGE.min}
              max={LATITUDE_RANGE.max}
              step={0.1}
              format={(value) =>
                unbroken(
                  `${Math.abs(value).toFixed(1)}°`,
                  value < 0 ? "S" : "N",
                )
              }
              onChange={(next) => {
                const latitudeDeg = snapToDefault(
                  next,
                  defaults.latitudeDeg,
                  0.1,
                );
                updateSettings(sunTimePatch(settings, { latitudeDeg }));
              }}
            />
          </Pinnable>
          <Pinnable id="longitude" label="Longitude">
            <Slider
              label="Longitude"
              defaultValue={defaults.longitudeDeg}
              value={settings.longitudeDeg}
              min={LONGITUDE_RANGE.min}
              max={LONGITUDE_RANGE.max}
              step={0.1}
              format={(value) =>
                unbroken(
                  `${Math.abs(value).toFixed(1)}°`,
                  value < 0 ? "W" : "E",
                )
              }
              onChange={(next) => {
                const longitudeDeg = snapToDefault(
                  next,
                  defaults.longitudeDeg,
                  0.1,
                );
                updateSettings(sunTimePatch(settings, { longitudeDeg }));
              }}
            />
          </Pinnable>
          <Pinnable id="date" label="Date">
            <Slider
              label="Date"
              defaultValue={defaults.sunDayOfYear}
              value={settings.sunDayOfYear}
              min={SUN_DAY_RANGE.min}
              max={SUN_DAY_RANGE.max}
              step={1}
              format={formatDayOfYear}
              onChange={(day) => {
                updateSettings(sunTimePatch(settings, { sunDayOfYear: day }));
              }}
            />
          </Pinnable>
          <Pinnable id="sunHour" label="Time of day">
            <Slider
              label="Time of day"
              hint="The clock is that of the time zone nearest the longitude."
              defaultValue={defaults.sunHour}
              value={settings.sunHour}
              min={SUN_HOUR_RANGE.min}
              max={SUN_HOUR_RANGE.max}
              step={0.25}
              format={formatHour}
              onChange={(hour) => {
                updateSettings(sunTimePatch(settings, { sunHour: hour }));
              }}
            />
          </Pinnable>
          <Pinnable id="moonAge" label="Moon age">
            <Slider
              label="Moon age"
              hint={`The moon is drawn whenever it is up, and lights the scene after dark. Its age counts days since new moon (about ${FULL_MOON_AGE_DAYS.toFixed(1)} is full).`}
              defaultValue={defaults.moonAgeDays}
              value={settings.moonAgeDays}
              min={MOON_AGE_RANGE.min}
              max={MOON_AGE_RANGE.max}
              step={0.1}
              format={(days) => unbroken(days.toFixed(1), "d")}
              onChange={(next) => {
                const moonAgeDays = snapToDefault(
                  next,
                  defaults.moonAgeDays,
                  0.1,
                );
                updateSettings({ moonAgeDays });
              }}
            />
          </Pinnable>
          <div className="flex items-center gap-2 text-xs text-neutral-400">
            <p>Only scenes with a sun respond.</p>
            <Hint label="About the sun">
              The sun is drawn at its true size, about half a degree across; the
              glare makes it easy to find. Sunlight through glass casts no
              caustics.
            </Hint>
          </div>
        </Section>

        <CameraSection
          settings={settings}
          defaults={defaults}
          updateSettings={updateSettings}
          meteredExposure={meteredExposure}
        />

        <Section
          title={bdpt ? "Direct light" : "Direct light (ReSTIR DI)"}
          pinSection="Direct light"
        >
          <Pinnable id="diEnabled" label="Enabled" group="Direct light">
            <Toggle
              label="Enabled"
              defaultValue={defaults.diEnabled}
              checked={settings.diEnabled}
              disabled={!restir}
              onChange={(diEnabled) => {
                updateSettings({ diEnabled });
              }}
            />
          </Pinnable>
          {!bdpt && (
            <>
              <Pinnable
                id="diTemporal"
                label="Temporal reuse"
                group="Direct light"
              >
                <Toggle
                  label="Temporal reuse"
                  defaultValue={defaults.diTemporal}
                  checked={settings.diTemporal}
                  disabled={!restir || !settings.diEnabled}
                  onChange={(diTemporal) => {
                    updateSettings({ diTemporal });
                  }}
                />
              </Pinnable>
              <Pinnable
                id="diSpatial"
                label="Spatial reuse"
                group="Direct light"
              >
                <Toggle
                  label="Spatial reuse"
                  defaultValue={defaults.diSpatial}
                  checked={settings.diSpatial}
                  disabled={!restir || !settings.diEnabled}
                  onChange={(diSpatial) => {
                    updateSettings({ diSpatial });
                  }}
                />
              </Pinnable>
              <Pinnable id="diCandidates" label="RIS candidates">
                <Slider
                  label="RIS candidates"
                  defaultValue={defaults.diCandidates}
                  value={settings.diCandidates}
                  min={DI_CANDIDATES_RANGE.min}
                  max={DI_CANDIDATES_RANGE.max}
                  step={1}
                  format={(value) => unbroken("M", "=", String(value))}
                  onChange={(diCandidates) => {
                    updateSettings({ diCandidates });
                  }}
                />
              </Pinnable>
            </>
          )}
        </Section>

        <Section
          title={
            bdpt ? "Indirect light / path reuse" : "Indirect light (ReSTIR GI)"
          }
          pinSection="Indirect light"
        >
          <Pinnable id="giEnabled" label="Enabled" group="Indirect light">
            <Toggle
              label="Enabled"
              defaultValue={defaults.giEnabled}
              checked={settings.giEnabled}
              disabled={!restir}
              onChange={(giEnabled) => {
                updateSettings({ giEnabled });
              }}
            />
          </Pinnable>
          <Pinnable
            id="giTemporal"
            label="Temporal reuse"
            group="Indirect light"
          >
            <Toggle
              label="Temporal reuse"
              defaultValue={defaults.giTemporal}
              checked={settings.giTemporal}
              disabled={!restir || (!bdpt && !settings.giEnabled)}
              onChange={(giTemporal) => {
                updateSettings({ giTemporal });
              }}
            />
          </Pinnable>
          <Pinnable id="giSpatial" label="Spatial reuse" group="Indirect light">
            <Toggle
              label="Spatial reuse"
              defaultValue={defaults.giSpatial}
              checked={settings.giSpatial}
              disabled={!restir || (!bdpt && !settings.giEnabled)}
              onChange={(giSpatial) => {
                updateSettings({ giSpatial });
              }}
            />
          </Pinnable>
          <Pinnable id="maxBounces" label="Bounces">
            <Slider
              label="Bounces"
              defaultValue={defaults.maxBounces}
              value={settings.maxBounces}
              min={MAX_BOUNCES_RANGE.min}
              max={MAX_BOUNCES_RANGE.max}
              step={1}
              format={(value) => String(value)}
              onChange={(maxBounces) => {
                updateSettings({ maxBounces });
              }}
            />
          </Pinnable>
        </Section>

        <Section title="Reuse & filtering" pinSection="Reuse & filtering">
          <Pinnable id="spatialSamples" label="Spatial neighbours">
            <Slider
              label="Spatial neighbours"
              defaultValue={defaults.spatialSamples}
              value={settings.spatialSamples}
              min={SPATIAL_SAMPLES_RANGE.min}
              max={SPATIAL_SAMPLES_RANGE.max}
              step={1}
              format={(value) => String(value)}
              onChange={(spatialSamples) => {
                updateSettings({ spatialSamples });
              }}
            />
          </Pinnable>
          <Pinnable id="spatialRadius" label="Spatial radius (world)">
            <Slider
              label="Spatial radius (world)"
              defaultValue={defaults.spatialRadius}
              value={settings.spatialRadius}
              min={SPATIAL_RADIUS_RANGE.min}
              max={SPATIAL_RADIUS_RANGE.max}
              step={0.005}
              format={(value) => value.toFixed(3)}
              onChange={(spatialRadius) => {
                updateSettings({ spatialRadius });
              }}
            />
          </Pinnable>
          <Pinnable id="atrousTangentSigma" label="A-trous falloff (world)">
            <Slider
              label="A-trous falloff (world)"
              defaultValue={defaults.atrousTangentSigma}
              value={settings.atrousTangentSigma}
              min={ATROUS_TANGENT_SIGMA_RANGE.min}
              max={ATROUS_TANGENT_SIGMA_RANGE.max}
              step={0.01}
              format={(value) => value.toFixed(2)}
              onChange={(atrousTangentSigma) => {
                updateSettings({ atrousTangentSigma });
              }}
            />
          </Pinnable>
          <Pinnable id="maxHistory" label="Accumulation window">
            <Slider
              label="Accumulation window"
              defaultValue={defaults.maxHistory}
              value={settings.maxHistory}
              min={MAX_HISTORY_RANGE.min}
              max={MAX_HISTORY_RANGE.max}
              step={1}
              format={(value) => unbroken(String(value), "frames")}
              onChange={(maxHistory) => {
                updateSettings({ maxHistory });
              }}
            />
          </Pinnable>
          <Pinnable id="denoise" label="À-trous filter">
            <Toggle
              label="À-trous filter"
              defaultValue={defaults.denoise}
              checked={settings.denoise}
              disabled={!denoised}
              onChange={(denoise) => {
                updateSettings({ denoise });
              }}
            />
          </Pinnable>
        </Section>

        <QualitySection
          settings={settings}
          defaults={defaults}
          updateSettings={updateSettings}
        />

        <NavigationSection
          resetView={resetView}
          reproductionUrl={reproductionUrl}
          joysticksVisible={joysticksVisible}
          onJoysticksVisibleChange={onJoysticksVisibleChange}
        />
      </div>
    );
  },
);

export const ControlPanel = ({
  settings,
  presentedScene,
  updateSettings,
  resetView,
  reproductionUrl,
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
      // Left uncancelled, the key closes the open hint and not the panel.
      if (hasOpenPopover(panelRef.current)) return;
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
          className="fixed inset-0 z-30 lg:hidden"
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
        className={`fixed inset-y-0 right-0 z-40 flex w-72 max-w-[calc(100vw-9rem)] flex-col gap-4 overflow-y-auto overscroll-contain border-l border-neutral-700 bg-neutral-950 p-4 pr-[max(1rem,env(safe-area-inset-right))] pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl lg:static lg:z-auto lg:w-80 lg:shrink-0 lg:translate-x-0 lg:border-neutral-800 lg:p-4 lg:shadow-none ${
          isOpen
            ? "visible translate-x-0"
            : "invisible translate-x-full lg:visible"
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
            className="-mr-2 grid size-11 shrink-0 place-items-center rounded-full text-neutral-400 hover:bg-neutral-800 hover:text-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 lg:hidden"
          >
            <X aria-hidden="true" className="size-6" />
          </button>
        </header>

        <SettingsSections
          settings={settings}
          presentedScene={presentedScene}
          updateSettings={updateSettings}
          resetView={resetView}
          reproductionUrl={reproductionUrl}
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
