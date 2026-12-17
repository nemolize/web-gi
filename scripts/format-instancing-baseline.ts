// Prints the baseline tables for docs/instancing-baseline.md from the JSON files
// that e2e-tests/measure-instancing-baseline.ts wrote, one file per device.
//   node scripts/run-ts.mjs scripts/format-instancing-baseline.ts desktop.json fold5.json
import { readFileSync } from "node:fs";
import process from "node:process";

import type { BaselineRecord } from "@/gi/instancing-baseline";
import { formatBaselineTables } from "@/gi/instancing-baseline";

type Report = { readonly device: string; readonly records: BaselineRecord[] };

const readReport = (path: string): Report => {
  const report: Report = JSON.parse(readFileSync(path, "utf8"));
  return report;
};

export const main = (paths: readonly string[]): void => {
  if (paths.length === 0) throw new Error("Pass one report file per device");
  const byDevice = new Map(
    paths.map((path) => {
      const { device, records } = readReport(path);
      return [device, records] as const;
    }),
  );
  process.stdout.write(`${formatBaselineTables(byDevice)}\n`);
};
