import { controlStyles } from "@nemolize/frame-ui";

import { cn } from "@/utils/cn";

export const targetClass = cn(controlStyles.target, controlStyles.focus);
export const fieldClass = cn(controlStyles.field, targetClass);
export const fieldButtonClass = cn(
  fieldClass,
  controlStyles.unselected,
  "text-neutral-200",
);
export const panelButtonClass = cn(fieldButtonClass, "text-sm");
