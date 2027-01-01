import { Toggle } from "@nemolize/frame-ui";

import { panelButtonClass } from "@/components/control-classes";
import { Section } from "@/components/controls";
import { CopyReproButton } from "@/components/CopyReproButton";
import { Pinnable } from "@/components/Pinnable";
import { defaultJoysticksVisible } from "@/utils/pointer";

type NavigationSectionProps = {
  readonly resetView: () => void;
  readonly reproductionUrl: () => string | null;
  readonly joysticksVisible: boolean;
  readonly onJoysticksVisibleChange: (visible: boolean) => void;
};

export const NavigationSection = ({
  resetView,
  reproductionUrl,
  joysticksVisible,
  onJoysticksVisibleChange,
}: NavigationSectionProps) => (
  <Section title="Navigation" pinSection="Navigation">
    <Pinnable id="joysticks" label="Joysticks">
      <Toggle
        label="Joysticks"
        defaultValue={defaultJoysticksVisible()}
        checked={joysticksVisible}
        onChange={onJoysticksVisibleChange}
      />
    </Pinnable>
    <button type="button" onClick={resetView} className={panelButtonClass}>
      Reset view
    </button>
    <CopyReproButton reproductionUrl={reproductionUrl} />
  </Section>
);
