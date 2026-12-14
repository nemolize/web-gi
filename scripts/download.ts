import { readFile, rename, writeFile } from "node:fs/promises";
import { setTimeout } from "node:timers/promises";

const ATTEMPTS = 5;

const download = async (url: string): Promise<Uint8Array> => {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`HTTP ${String(response.status)}`);
      }
      return new Uint8Array(await response.arrayBuffer());
    } catch (cause) {
      if (attempt === ATTEMPTS) {
        throw new Error(`Failed to download ${url}`, { cause });
      }
      await setTimeout(attempt * 1000);
    }
  }
};

/** The file at `local`, else `url` downloaded to it; `check` may reject that. */
export const cachedDownload = async (
  url: string,
  local: string,
  check: (data: Uint8Array) => void = () => undefined,
): Promise<Uint8Array> => {
  try {
    return await readFile(local);
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT"))
      throw error;
  }
  const data = await download(url);
  check(data);
  await writeFile(`${local}.part`, data);
  await rename(`${local}.part`, local);
  return data;
};
