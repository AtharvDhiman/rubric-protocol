import "server-only";

import { crc32 } from "node:zlib";

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const IHDR = 0x49484452;
const IDAT = 0x49444154;
const IEND = 0x49454e44;

/** Validate the chunk framing and checksums, then report the encoded canvas size. */
export function readPngDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 33 || !SIGNATURE.every((byte, index) => bytes[index] === byte)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(8) !== 13 || view.getUint32(12) !== IHDR) return null;
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  if (!width || !height || width > 0x7fffffff || height > 0x7fffffff) return null;
  let sawImageData = false;
  for (let start = 8; start + 12 <= bytes.length;) {
    const length = view.getUint32(start);
    const kind = view.getUint32(start + 4);
    const end = start + 8 + length;
    if (end + 4 > bytes.length || view.getUint32(end) !== crc32(bytes.subarray(start + 4, end))) return null;
    if (kind === IHDR && start !== 8) return null;
    if (kind === IDAT && length > 0) sawImageData = true;
    if (kind === IEND) return sawImageData && length === 0 && end + 4 === bytes.length ? { width, height } : null;
    start = end + 4;
  }
  return null;
}
