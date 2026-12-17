import { type Ref, useId } from "react";

import { TRAY_COLLAPSED_STORAGE_KEY, useCollapsed } from "@/hooks/useCollapsed";
import { PIN_SECTIONS } from "@/utils/pins";

type TraySectionProps = (typeof PIN_SECTIONS)[number];

const TraySection = ({ title, ids }: TraySectionProps) => {
  const bodyId = useId();
  const { open, toggle } = useCollapsed(TRAY_COLLAPSED_STORAGE_KEY, title);
  return (
    <div className="shrink-0 rounded-xl border border-neutral-700 bg-neutral-950/80 px-3 py-2 backdrop-blur [&:not(:has([data-pin-slot]>*))]:hidden">
      <h2 className="text-xs font-semibold tracking-widest text-neutral-500 uppercase">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={toggle}
          className="flex w-full items-center gap-1 rounded py-1 text-left uppercase focus-visible:outline-2 focus-visible:outline-sky-400"
        >
          <span aria-hidden="true" className="w-4 text-base leading-none">
            {open ? "▾" : "▸"}
          </span>
          {title}
        </button>
      </h2>
      {/* Hidden, not unmounted: the slots hold the portaled controls. */}
      <div id={bodyId} hidden={!open} className="mt-1 flex flex-col gap-2">
        {ids.map((id) => (
          <div key={id} data-pin-slot={id} className="empty:hidden" />
        ))}
      </div>
    </div>
  );
};

export const PinTray = ({ ref }: { readonly ref: Ref<HTMLDivElement> }) => (
  // Ends above the joysticks; on short screens it starts at the top instead,
  // clear of the Rise/Descend column and above the navigation selector.
  <div
    ref={ref}
    role="group"
    aria-label="Pinned controls"
    className="short:top-3 short:right-(--pin-tray-short-right) short:max-h-[calc(100%-4.75rem)] short:w-(--pin-tray-short-width) absolute top-16 right-2 z-20 flex max-h-[calc(100%-15rem)] w-72 max-w-[calc(100%-9rem)] flex-col gap-1 overflow-y-auto lg:top-3 lg:max-h-[calc(100%-11.75rem)] lg:w-80"
  >
    {PIN_SECTIONS.map((section) => (
      <TraySection key={section.title} {...section} />
    ))}
  </div>
);
