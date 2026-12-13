import type { createLazPerf } from "laz-perf";

export type PointVisitor = (
  x: number,
  y: number,
  z: number,
  classification: number,
) => void;

export const readLas = (
  laz: Awaited<ReturnType<typeof createLazPerf>>,
  file: Uint8Array,
  visit: PointVisitor,
): number => {
  const header = new DataView(file.buffer, file.byteOffset);
  const format = header.getUint8(104) & 63;
  const scale = [131, 139, 147].map((at) => header.getFloat64(at, true));
  const offset = [155, 163, 171].map((at) => header.getFloat64(at, true));
  const filePointer = laz._malloc(file.length);
  laz.HEAPU8.set(file, filePointer);
  const reader = new laz.LASZip();
  reader.open(filePointer, file.length);
  const count = reader.getCount();
  const length = reader.getPointLength();
  const pointer = laz._malloc(length);
  for (let i = 0; i < count; i++) {
    reader.getPoint(pointer);
    const point = new DataView(laz.HEAPU8.buffer, pointer, length);
    const coordinate = (axis: number) =>
      point.getInt32(axis * 4, true) * (scale[axis] ?? 1) + (offset[axis] ?? 0);
    // LAS 1.4 point formats 6 and above moved the class to its own byte.
    const classification =
      format >= 6 ? point.getUint8(16) : point.getUint8(15) & 31;
    visit(coordinate(0), coordinate(1), coordinate(2), classification);
  }
  reader.delete();
  laz._free(pointer);
  laz._free(filePointer);
  return count;
};
