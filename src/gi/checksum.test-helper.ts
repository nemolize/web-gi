/** cyrb53 over the bytes of every buffer: a short stable fingerprint. */
export const checksum = (buffers: readonly ArrayBuffer[]): string => {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (const buffer of buffers) {
    for (const byte of new Uint8Array(buffer)) {
      h1 = Math.imul(h1 ^ byte, 2654435761);
      h2 = Math.imul(h2 ^ byte, 1597334677);
    }
  }
  h1 =
    Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
    Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 =
    Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
    Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
};
