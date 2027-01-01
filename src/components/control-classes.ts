import { controlStyles } from "@nemolize/frame-ui";

import { cn } from "@/utils/cn";

export const targetClass = cn(controlStyles.target, controlStyles.focus);
export const fieldClass = cn(controlStyles.field, targetClass);
export const panelButtonClass = cn(fieldClass, "text-sm");
