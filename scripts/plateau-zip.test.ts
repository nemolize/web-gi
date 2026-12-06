import { deflateRawSync } from "node:zlib";

import { describe, expect, it } from "vitest";

import type { ZipEntry } from "./plateau-zip";
import { bufferSource, openZip, readEntry } from "./plateau-zip";

type Spec = {
  readonly name: string;
  readonly text: string;
  readonly method: 0 | 8;
};

const u16 = (n: number): Buffer => {
  const b = Buffer.alloc(2);
  b.writeUInt16LE(n);
  return b;
};
const u32 = (n: number): Buffer => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n);
  return b;
};

const buildZip = (specs: readonly Spec[], comment = ""): Buffer => {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const { name, text, method } of specs) {
    const raw = Buffer.from(text);
    const data = method === 8 ? deflateRawSync(raw) : raw;
    const nameBytes = Buffer.from(name);
    const local = Buffer.concat([
      u32(0x04034b50),
      u16(20),
      u16(0),
      u16(method),
      u32(0),
      u32(0),
      u32(data.length),
      u32(raw.length),
      u16(nameBytes.length),
      u16(3),
      nameBytes,
      Buffer.alloc(3),
      data,
    ]);
    centrals.push(
      Buffer.concat([
        u32(0x02014b50),
        u16(20),
        u16(20),
        u16(0),
        u16(method),
        u32(0),
        u32(0),
        u32(data.length),
        u32(raw.length),
        u16(nameBytes.length),
        u16(0),
        u16(0),
        u16(0),
        u16(0),
        u32(0),
        u32(offset),
        nameBytes,
      ]),
    );
    locals.push(local);
    offset += local.length;
  }
  const directory = Buffer.concat(centrals);
  const note = Buffer.from(comment);
  return Buffer.concat([
    ...locals,
    directory,
    u32(0x06054b50),
    u16(0),
    u16(0),
    u16(specs.length),
    u16(specs.length),
    u32(directory.length),
    u32(offset),
    u16(note.length),
    note,
  ]);
};

const entryAt = (entries: readonly ZipEntry[], index: number): ZipEntry => {
  const entry = entries[index];
  if (entry === undefined) throw new Error(`No entry at ${String(index)}`);
  return entry;
};

describe("PLATEAU zip reader", () => {
  const zip = buildZip(
    [
      { name: "root/bldg/a.obj", text: "v 1 2 3\n".repeat(50), method: 8 },
      { name: "root/dem/b.obj", text: "stored text", method: 0 },
    ],
    "an archive comment",
  );

  it("lists entries behind an archive comment", async () => {
    const entries = await openZip(bufferSource(zip));
    expect(entries.map(({ name }) => name)).toEqual([
      "root/bldg/a.obj",
      "root/dem/b.obj",
    ]);
  });

  it("reads deflated and stored entries, skipping the local extra field", async () => {
    const source = bufferSource(zip);
    const entries = await openZip(source);
    const deflated = entryAt(entries, 0);
    const stored = entryAt(entries, 1);
    expect((await readEntry(source, deflated)).toString()).toBe(
      "v 1 2 3\n".repeat(50),
    );
    expect((await readEntry(source, stored)).toString()).toBe("stored text");
  });

  it("refuses bytes that are not a zip", async () => {
    await expect(
      openZip(bufferSource(Buffer.from("not a zip archive at all, no record"))),
    ).rejects.toThrow(/Not a zip/);
  });

  it("refuses an entry whose data does not match its recorded size", async () => {
    const source = bufferSource(zip);
    const deflated = entryAt(await openZip(source), 0);
    await expect(
      readEntry(source, { ...deflated, size: deflated.size + 1 }),
    ).rejects.toThrow(/expected/);
  });

  it("refuses a compression method it cannot read", async () => {
    const source = bufferSource(zip);
    const deflated = entryAt(await openZip(source), 0);
    await expect(
      readEntry(source, { ...deflated, method: 12 }),
    ).rejects.toThrow(/unsupported/);
  });
});
