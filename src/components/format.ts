const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export const formatDayOfYear = (day: number): string => {
  let remaining = day;
  for (const [index, length] of MONTH_DAYS.entries()) {
    if (remaining <= length) return `${String(index + 1)}/${String(remaining)}`;
    remaining -= length;
  }
  return "12/31";
};

export const formatMetres = (metres: number): string =>
  metres >= 1000 ? `${(metres / 1000).toFixed(1)} km` : `${String(metres)} m`;

export const formatHour = (hour: number): string => {
  const minutes = Math.round(hour * 60);
  const pad = (value: number): string => String(value).padStart(2, "0");
  return `${pad(Math.floor(minutes / 60) % 24)}:${pad(minutes % 60)}`;
};
