// Prints docs/instancing-baseline.md's tables from one report file per device.
import { readFileSync } from "node:fs";
import process from "node:process";

import type { BaselineRecord } from "@/gi/instancing-baseline";
import { formatBaselineTables } from "@/gi/instancing-baseline-report";

type Report = { readonly device: string; readonly records: BaselineRecord[] };

const readReport = (path: string): Report => {
  const report: Report = JSON.parse(readFileSync(path, "utf8"));
  return report;
};

export const main = (paths: readonly string[]): void => {
  if (paths.length === 0) throw new Error("Pass one report file per device");
  const byDevice = new Map<string, BaselineRecord[]>();
  for (const path of paths) {
    const { device, records } = readReport(path);
    if (byDevice.has(device)) {
      throw new Error(`Two reports are for device "${device}"`);
    }
    byDevice.set(device, records);
  }
  process.stdout.write(`${formatBaselineTables(byDevice)}\n`);
};
