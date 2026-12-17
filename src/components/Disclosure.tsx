import { ChevronDown } from "lucide-react";
import { type ReactNode, useId } from "react";

import { useCollapsed } from "@/hooks/useCollapsed";

type DisclosureProps = {
  readonly title: string;
  readonly storageKey: string;
  // Stable across title changes, so the remembered fold survives them.
  readonly foldKey: string;
  readonly action?: ReactNode;
  readonly bodyClassName: string;
  readonly children: ReactNode;
};

export const Disclosure = ({
  title,
  storageKey,
  foldKey,
  action,
  bodyClassName,
  children,
}: DisclosureProps) => {
  const bodyId = useId();
  const { open, toggle } = useCollapsed(storageKey, foldKey);
  return (
    <>
      <div className="flex items-center gap-1">
        <h2 className="min-w-0 grow text-xs font-semibold tracking-widest text-neutral-500 uppercase">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={bodyId}
            onClick={toggle}
            className="flex w-full items-center gap-1 rounded py-1 text-left uppercase focus-visible:outline-2 focus-visible:outline-sky-400"
          >
            <ChevronDown
              aria-hidden="true"
              className={`size-5 shrink-0 transition-transform ${open ? "" : "-rotate-90"}`}
            />
            {title}
          </button>
        </h2>
        {action}
      </div>
      {/* Hidden, not unmounted: pinned controls keep their tray copy alive. */}
      <div id={bodyId} hidden={!open} className={bodyClassName}>
        {children}
      </div>
    </>
  );
};
