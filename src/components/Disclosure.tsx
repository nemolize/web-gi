import {
  Disclosure as FoldDisclosure,
  type DisclosureProps as FoldDisclosureProps,
} from "@nemolize/frame-ui";

import { useCollapsed } from "@/hooks/useCollapsed";

type DisclosureProps = Omit<FoldDisclosureProps, "open" | "onToggle"> & {
  readonly storageKey: string;
  // Stable across title changes, so the remembered fold survives them.
  readonly foldKey: string;
};

export const Disclosure = ({
  storageKey,
  foldKey,
  ...rest
}: DisclosureProps) => {
  const { open, toggle } = useCollapsed(storageKey, foldKey);
  return <FoldDisclosure {...rest} open={open} onToggle={toggle} />;
};
