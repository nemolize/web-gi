import type { Ref } from "react";

import { Disclosure } from "@/components/Disclosure";
import { TRAY_COLLAPSED_STORAGE_KEY } from "@/hooks/useCollapsed";
import { PIN_SECTIONS } from "@/utils/pins";

type TraySectionProps = (typeof PIN_SECTIONS)[number];

const TraySection = ({ title, ids }: TraySectionProps) => (
  // Short screens cannot spare a title row, so an open card moves its fold
  // button beside the controls. The styles rely on Disclosure's own markup.
  <div className="short:border-0 short:px-[5px] short:py-0.5 short:inset-ring short:inset-ring-neutral-700 short:has-[button[aria-expanded=true]]:grid short:has-[button[aria-expanded=true]]:grid-cols-[max(2.75rem,44px)_minmax(0,1fr)] short:has-[button[aria-expanded=true]]:items-start short:has-[button[aria-expanded=true]]:gap-x-1 short:[&_h2>button[aria-expanded=true]]:justify-center short:[&_h2>button[aria-expanded=true]]:text-[0px] shrink-0 rounded-xl border border-neutral-700 bg-neutral-950/80 px-3 py-2 backdrop-blur [&:not(:has([data-pin-slot]>*))]:hidden!">
    <Disclosure
      title={title}
      storageKey={TRAY_COLLAPSED_STORAGE_KEY}
      foldKey={title}
      bodyClassName="short:mt-0 mt-1 flex flex-col gap-2"
    >
      {ids.map((id) => (
        <div key={id} data-pin-slot={id} className="empty:hidden" />
      ))}
    </Disclosure>
  </div>
);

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
