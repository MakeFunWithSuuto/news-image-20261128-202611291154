// World News Front Page Entry for Saturday, 28 November 2026
// Copies the verified entry.png to the output directory deterministically (Node 22, stdlib only).

import { copyFileSync, mkdirSync, openSync, readSync, fstatSync, closeSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_BYTES = 1048576; // 1 MiB
const MAX_DIM = 1024;

interface ImageDims {
  format: 'PNG' | 'JPEG';
  width: number;
  height: number;
}

function parseImageHeader(buf: Uint8Array): ImageDims | null {
  const readU16 = (offset: number): number => (buf[offset]! << 8) | buf[offset + 1]!;
  const readU32 = (offset: number): number =>
    ((buf[offset]! << 24) | (buf[offset + 1]! << 16) | (buf[offset + 2]! << 8) | buf[offset + 3]!) >>> 0;

  // Check PNG signature + IHDR
  const pngSig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (
    buf.length >= 24 &&
    pngSig.every((byte, idx) => buf[idx] === byte) &&
    String.fromCharCode(...buf.subarray(12, 16)) === 'IHDR'
  ) {
    return { format: 'PNG', width: readU32(16), height: readU32(20) };
  }

  // Check JPEG SOI + walk markers to SOF
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    let pos = 2;
    while (pos + 9 <= buf.length && buf[pos] === 0xff) {
      const marker = buf[pos + 1]!;
      if (marker === 0xff) {
        pos += 1;
      } else if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
        pos += 2;
      } else if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { format: 'JPEG', width: readU16(pos + 7), height: readU16(pos + 5) };
      } else if (marker === 0xd9 || marker === 0xda) {
        return null;
      } else {
        pos += 2 + readU16(pos + 2);
      }
    }
  }
  return null;
}

function validateImage(srcPath: string): string[] {
  const fd = openSync(srcPath, 'r');
  let byteSize = 0;
  let headerBuf: Buffer;
  try {
    byteSize = fstatSync(fd).size;
    const sampleLen = Math.min(byteSize, 65536);
    headerBuf = Buffer.alloc(sampleLen);
    const bytesRead = readSync(fd, headerBuf, 0, sampleLen, 0);
    headerBuf = headerBuf.subarray(0, bytesRead);
  } finally {
    closeSync(fd);
  }

  const issues: string[] = [];
  if (byteSize > MAX_BYTES) {
    issues.push(`File size ${byteSize} exceeds limit of ${MAX_BYTES} bytes.`);
  }
  const dims = parseImageHeader(headerBuf);
  if (!dims) {
    issues.push('Unrecognized image format (expected valid PNG or JPEG).');
  } else if (dims.width < 1 || dims.height < 1 || dims.width > MAX_DIM || dims.height > MAX_DIM) {
    issues.push(`Dimensions ${dims.width}x${dims.height} exceed ${MAX_DIM}x${MAX_DIM}.`);
  }
  if (byteSize < 16) {
    issues.push(`File size ${byteSize} is too small to be a complete image.`);
  }
  return issues;
}

function main(): void {
  const repoDir = dirname(fileURLToPath(import.meta.url));
  const srcImage = join(repoDir, 'entry.png');
  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  mkdirSync(outDir, { recursive: true });
  const dstImage = join(outDir, 'entry.png');

  copyFileSync(srcImage, dstImage);

  const issues = validateImage(srcImage);
  if (issues.length > 0) {
    for (const msg of issues) {
      console.error(`[entry-check] ${msg}`);
    }
  }
}

main();
