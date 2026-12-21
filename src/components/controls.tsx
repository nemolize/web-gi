import { Section as FoldSection } from "@nemolize/frame-ui";

import { SectionPinButton } from "@/components/Pinnable";
import {
  PANEL_COLLAPSED_STORAGE_KEY,
  useCollapsed,
} from "@/hooks/useCollapsed";
import type { PinSectionTitle } from "@/utils/pins";

export const Section = ({
  title,
  pinSection,
  children,
}: {
  readonly title: string;
  readonly pinSection?: PinSectionTitle;
  readonly children: React.ReactNode;
}) => {
  const { open, toggle } = useCollapsed(
    PANEL_COLLAPSED_STORAGE_KEY,
    pinSection ?? title,
  );
  return (
    <FoldSection
      title={title}
      open={open}
      onToggle={toggle}
      action={
        pinSection === undefined ? undefined : (
          <SectionPinButton section={pinSection} title={title} />
        )
      }
    >
      {children}
    </FoldSection>
  );
};
