const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export const formatDayOfYear = (day: number): string => {
  let remaining = day;
  for (const [index, length] of MONTH_DAYS.entries()) {
    if (remaining <= length) return `${String(index + 1)}/${String(remaining)}`;
    remaining -= length;
  }
  return "12/31";
};

export const formatHour = (hour: number): string => {
  const minutes = Math.round(hour * 60);
  const pad = (value: number): string => String(value).padStart(2, "0");
  return `${pad(Math.floor(minutes / 60) % 24)}:${pad(minutes % 60)}`;
};

export const formatExposure = (exposure: number): string =>
  exposure >= 1000 || exposure < 0.01
    ? exposure.toExponential(1)
    : exposure.toPrecision(3);

// A narrow row would otherwise wrap a value away from its unit.
export const unbroken = (...parts: readonly string[]): string =>
  parts.join("\u00a0");

// A default off the slider's step grid cannot otherwise be dragged back to.
export const snapToDefault = (
  next: number,
  defaultValue: number,
  step: number,
): number => (Math.abs(next - defaultValue) < step / 2 ? defaultValue : next);
