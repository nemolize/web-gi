import { open } from "node:fs/promises";
import { inflateRawSync } from "node:zlib";

export type ByteSource = {
  readonly size: number;
  readonly read: (start: number, length: number) => Promise<Buffer>;
};

export type ZipEntry = {
  readonly name: string;
  readonly method: number;
  readonly compressedSize: number;
  readonly size: number;
  readonly localOffset: number;
};

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const EOCD_BYTES = 22;
const MAX_COMMENT_BYTES = 0xffff;
const CENTRAL_FIXED_BYTES = 46;
const LOCAL_FIXED_BYTES = 30;
const MAX_32 = 0xffffffff;
const METHOD_STORED = 0;
const METHOD_DEFLATE = 8;
const HTTP_CHUNK_BYTES = 8 * 1024 * 1024;
const HTTP_ATTEMPTS = 4;

export const bufferSource = (bytes: Buffer): ByteSource => ({
  size: bytes.length,
  read: (start, length) =>
    Promise.resolve(bytes.subarray(start, start + length)),
});

export const fileSource = async (path: string): Promise<ByteSource> => {
  const handle = await open(path, "r");
  const { size } = await handle.stat();
  return {
    size,
    read: async (start, length) => {
      const out = Buffer.alloc(length);
      const { bytesRead } = await handle.read(out, 0, length, start);
      if (bytesRead !== length) throw new Error(`Short read from ${path}`);
      return out;
    },
  };
};

const rangeOnce = async (
  url: string,
  start: number,
  length: number,
): Promise<Buffer> => {
  const response = await fetch(url, {
    headers: { Range: `bytes=${String(start)}-${String(start + length - 1)}` },
  });
  if (response.status !== 206) {
    throw new Error(`${url} answered ${String(response.status)} to a range`);
  }
  const body = Buffer.from(await response.arrayBuffer());
  if (body.length !== length) {
    throw new Error(
      `${url} returned ${String(body.length)} of ${String(length)} bytes`,
    );
  }
  return body;
};

const rangeWithRetry = async (
  url: string,
  start: number,
  length: number,
): Promise<Buffer> => {
  let failure: unknown;
  for (let attempt = 0; attempt < HTTP_ATTEMPTS; attempt++) {
    try {
      return await rangeOnce(url, start, length);
    } catch (error) {
      failure = error;
    }
  }
  throw failure instanceof Error ? failure : new Error(String(failure));
};

export const httpSource = async (url: string): Promise<ByteSource> => {
  const head = await fetch(url, { method: "HEAD" });
  const size = Number(head.headers.get("content-length"));
  if (!head.ok || !Number.isSafeInteger(size) || size <= 0) {
    throw new Error(
      `${url} did not report a size (status ${String(head.status)})`,
    );
  }
  return {
    size,
    read: async (start, length) => {
      const parts: Buffer[] = [];
      for (let at = 0; at < length; at += HTTP_CHUNK_BYTES) {
        parts.push(
          await rangeWithRetry(
            url,
            start + at,
            Math.min(HTTP_CHUNK_BYTES, length - at),
          ),
        );
      }
      return Buffer.concat(parts);
    },
  };
};

export const openZip = async (source: ByteSource): Promise<ZipEntry[]> => {
  const tailLength = Math.min(source.size, EOCD_BYTES + MAX_COMMENT_BYTES);
  const tail = await source.read(source.size - tailLength, tailLength);
  let eocd = -1;
  for (let at = tail.length - EOCD_BYTES; at >= 0; at--) {
    if (tail.readUInt32LE(at) === EOCD_SIGNATURE) {
      eocd = at;
      break;
    }
  }
  if (eocd < 0)
    throw new Error("Not a zip archive: no end-of-central-directory record");
  const count = tail.readUInt16LE(eocd + 10);
  const directorySize = tail.readUInt32LE(eocd + 12);
  const directoryOffset = tail.readUInt32LE(eocd + 16);
  if (
    count === 0xffff ||
    directorySize === MAX_32 ||
    directoryOffset === MAX_32
  ) {
    throw new Error("Zip64 archives are not supported");
  }
  const directory = await source.read(directoryOffset, directorySize);
  const entries: ZipEntry[] = [];
  let at = 0;
  for (let i = 0; i < count; i++) {
    if (directory.readUInt32LE(at) !== CENTRAL_SIGNATURE) {
      throw new Error("Corrupt zip central directory");
    }
    const nameLength = directory.readUInt16LE(at + 28);
    const extraLength = directory.readUInt16LE(at + 30);
    const commentLength = directory.readUInt16LE(at + 32);
    const compressedSize = directory.readUInt32LE(at + 20);
    const size = directory.readUInt32LE(at + 24);
    const localOffset = directory.readUInt32LE(at + 42);
    if (
      compressedSize === MAX_32 ||
      size === MAX_32 ||
      localOffset === MAX_32
    ) {
      throw new Error("Zip64 entries are not supported");
    }
    entries.push({
      name: directory.toString(
        "utf8",
        at + CENTRAL_FIXED_BYTES,
        at + CENTRAL_FIXED_BYTES + nameLength,
      ),
      method: directory.readUInt16LE(at + 10),
      compressedSize,
      size,
      localOffset,
    });
    at += CENTRAL_FIXED_BYTES + nameLength + extraLength + commentLength;
  }
  return entries;
};

export const readEntry = async (
  source: ByteSource,
  entry: ZipEntry,
): Promise<Buffer> => {
  const header = await source.read(entry.localOffset, LOCAL_FIXED_BYTES);
  if (header.readUInt32LE(0) !== LOCAL_SIGNATURE) {
    throw new Error(`Corrupt zip local header for ${entry.name}`);
  }
  const dataStart =
    entry.localOffset +
    LOCAL_FIXED_BYTES +
    header.readUInt16LE(26) +
    header.readUInt16LE(28);
  const packed = await source.read(dataStart, entry.compressedSize);
  let data: Buffer;
  if (entry.method === METHOD_STORED) data = packed;
  else if (entry.method === METHOD_DEFLATE) data = inflateRawSync(packed);
  else
    throw new Error(
      `${entry.name} uses unsupported zip method ${String(entry.method)}`,
    );
  if (data.length !== entry.size) {
    throw new Error(
      `${entry.name} is ${String(data.length)} bytes, expected ${String(entry.size)}`,
    );
  }
  return data;
};
