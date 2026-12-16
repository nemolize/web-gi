import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { setTimeout } from "node:timers/promises";

const ATTEMPTS = 5;

// A client error other than "too many requests" will not change on a retry.
const permanent = (status: number) =>
  status >= 400 && status < 500 && status !== 429;

const download = async (url: string): Promise<Uint8Array> => {
  for (let attempt = 1; ; attempt++) {
    let status = 0;
    try {
      const response = await fetch(url);
      status = response.status;
      if (!response.ok) throw new Error(`HTTP ${String(status)}`);
      return new Uint8Array(await response.arrayBuffer());
    } catch (cause) {
      if (attempt === ATTEMPTS || permanent(status)) {
        throw new Error(`Failed to download ${url}`, { cause });
      }
      await setTimeout(attempt * 1000);
    }
  }
};

/** The bytes of `url`, kept at `local` for the next run; `check` may reject them. */
export const cachedDownload = async (
  url: string,
  local: string,
  check: (data: Uint8Array) => void = () => undefined,
): Promise<Uint8Array> => {
  try {
    return await readFile(local);
  } catch (error) {
    const absent =
      error instanceof Error && "code" in error && error.code === "ENOENT";
    if (!absent) throw error;
  }
  const data = await download(url);
  check(data);
  await mkdir(dirname(local), { recursive: true });
  await writeFile(`${local}.part`, data);
  await rename(`${local}.part`, local);
  return data;
};
