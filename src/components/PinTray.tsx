import type { Ref } from "react";

import { PIN_SECTIONS } from "@/utils/pins";

export const PinTray = ({ ref }: { readonly ref: Ref<HTMLDivElement> }) => (
  // Starts below the Controls button and ends above the joysticks.
  <div
    ref={ref}
    role="group"
    aria-label="Pinned controls"
    className="absolute top-16 right-2 z-20 flex max-h-[calc(100%-15rem)] w-72 max-w-[calc(100%-9rem)] flex-col gap-1 overflow-y-auto lg:top-3 lg:max-h-[calc(100%-11.75rem)] lg:w-80 [@media(max-height:32rem)]:w-auto [@media(max-height:32rem)]:flex-row [@media(max-height:32rem)]:flex-wrap [@media(max-height:32rem)]:items-start [@media(max-height:32rem)]:justify-end"
  >
    {PIN_SECTIONS.map(({ title, ids }) => (
      <div
        key={title}
        className="shrink-0 rounded-xl border border-neutral-700 bg-neutral-950/80 px-3 py-2 backdrop-blur [&:not(:has([data-pin-slot]>*))]:hidden [@media(max-height:32rem)]:w-56"
      >
        <h2 className="mb-1 text-xs font-semibold tracking-widest text-neutral-500 uppercase">
          {title}
        </h2>
        <div className="flex flex-col gap-2">
          {ids.map((id) => (
            <div key={id} data-pin-slot={id} className="empty:hidden" />
          ))}
        </div>
      </div>
    ))}
  </div>
);
