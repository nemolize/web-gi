import { Disclosure as FoldDisclosure } from "@nemolize/frame-ui";
import type { ReactNode } from "react";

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
  storageKey,
  foldKey,
  ...rest
}: DisclosureProps) => {
  const { open, toggle } = useCollapsed(storageKey, foldKey);
  return <FoldDisclosure {...rest} open={open} onToggle={toggle} />;
};
