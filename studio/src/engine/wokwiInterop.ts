/** Precomputed IEEE 802.3 CRC-32 lookup table for standard PKZIP archives. */
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function encodeBase64Bytes(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

export function decodeBase64Bytes(b64: string): Uint8Array {
  const clean = b64.replace(/\s+/g, '');
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function isBinaryExtractedFile(file: ExtractedZipFile): boolean {
  if (/\.(?:wasm|bin|elf|mpy|uf2|pyc|png|jpg|jpeg|gif|webp|stl|glb)$/i.test(file.name)) {
    return true;
  }
  const bytes = file.rawBytes;
  if (!bytes || bytes.byteLength === 0) return false;
  if (
    bytes.byteLength >= 4 &&
    bytes[0] === 0x00 &&
    bytes[1] === 0x61 &&
    bytes[2] === 0x73 &&
    bytes[3] === 0x6d
  ) {
    return true;
  }
  if (bytes.includes(0)) return true;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return false;
  } catch {
    return true;
  }
}

export interface ZipEntryInput {
  name: string;
  data: string | Uint8Array;
}

/**
 * Clean-room zero-dependency PKZIP builder (Store method 0) compatible with
 * official `wokwi.com` "Download Project ZIP" and Wokwi for VS Code.
 */
export function buildWokwiZipArchive(entries: ZipEntryInput[]): Uint8Array {
  const enc = new TextEncoder();
  const prepared = entries.map((e) => {
    const cleanName = normalizeArchivePath(e.name);
    const nameBytes = enc.encode(cleanName);
    const dataBytes = typeof e.data === 'string' ? enc.encode(e.data) : e.data;
    const crc = computeCrc32(dataBytes);
    return { nameBytes, dataBytes, crc };
  });

  let localTotal = 0;
  let centralTotal = 0;
  for (const item of prepared) {
    localTotal += 30 + item.nameBytes.length + item.dataBytes.length;
    centralTotal += 46 + item.nameBytes.length;
  }

  const out = new Uint8Array(localTotal + centralTotal + 22);
  const dv = new DataView(out.buffer);
  let localOffset = 0;
  const localOffsets: number[] = [];

  for (const item of prepared) {
    localOffsets.push(localOffset);
    dv.setUint32(localOffset + 0, 0x04034b50, true); // Local file header signature
    dv.setUint16(localOffset + 4, 20, true); // Version needed (2.0)
    dv.setUint16(localOffset + 6, 0x0800, true); // UTF-8 filename flag
    dv.setUint16(localOffset + 8, 0, true); // Compression method 0 = Store
    dv.setUint16(localOffset + 10, 0, true); // Mod time
    dv.setUint16(localOffset + 12, 0x555e, true); // Mod date
    dv.setUint32(localOffset + 14, item.crc, true);
    dv.setUint32(localOffset + 18, item.dataBytes.length, true);
    dv.setUint32(localOffset + 22, item.dataBytes.length, true);
    dv.setUint16(localOffset + 26, item.nameBytes.length, true);
    dv.setUint16(localOffset + 28, 0, true);
    out.set(item.nameBytes, localOffset + 30);
    out.set(item.dataBytes, localOffset + 30 + item.nameBytes.length);
    localOffset += 30 + item.nameBytes.length + item.dataBytes.length;
  }

  const centralStart = localOffset;
  let centralCursor = centralStart;
  for (let i = 0; i < prepared.length; i++) {
    const item = prepared[i];
    dv.setUint32(centralCursor + 0, 0x02014b50, true); // Central directory signature
    dv.setUint16(centralCursor + 4, 20, true);
    dv.setUint16(centralCursor + 6, 20, true);
    dv.setUint16(centralCursor + 8, 0x0800, true); // UTF-8 flag
    dv.setUint16(centralCursor + 10, 0, true); // Store
    dv.setUint16(centralCursor + 12, 0, true);
    dv.setUint16(centralCursor + 14, 0x555e, true);
    dv.setUint32(centralCursor + 16, item.crc, true);
    dv.setUint32(centralCursor + 20, item.dataBytes.length, true);
    dv.setUint32(centralCursor + 24, item.dataBytes.length, true);
    dv.setUint16(centralCursor + 28, item.nameBytes.length, true);
    dv.setUint16(centralCursor + 30, 0, true);
    dv.setUint16(centralCursor + 32, 0, true);
    dv.setUint16(centralCursor + 34, 0, true);
    dv.setUint16(centralCursor + 36, 0, true);
    dv.setUint32(centralCursor + 38, 0, true);
    dv.setUint32(centralCursor + 42, localOffsets[i], true);
    out.set(item.nameBytes, centralCursor + 46);
    centralCursor += 46 + item.nameBytes.length;
  }

  // End of Central Directory Record (EOCD)
  dv.setUint32(centralCursor + 0, 0x06054b50, true);
  dv.setUint16(centralCursor + 4, 0, true);
  dv.setUint16(centralCursor + 6, 0, true);
  dv.setUint16(centralCursor + 8, prepared.length, true);
  dv.setUint16(centralCursor + 10, prepared.length, true);
  dv.setUint32(centralCursor + 12, centralCursor - centralStart, true);
  dv.setUint32(centralCursor + 16, centralStart, true);
  dv.setUint16(centralCursor + 20, 0, true);

  return out;
}

async function inflateRawBytes(compressed: Uint8Array, limit: number): Promise<Uint8Array> {
  if (typeof DecompressionStream !== 'undefined') {
    const ds = new DecompressionStream('deflate-raw');
    const reader = new Blob([new Uint8Array(compressed)]).stream().pipeThrough(ds).getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > limit) {
          await reader.cancel();
          throw new Error('ZIP 解压大小超出限制');
        }
        chunks.push(value);
      }
    }
    const merged = new Uint8Array(total);
    let pos = 0;
    for (const c of chunks) {
      merged.set(c, pos);
      pos += c.byteLength;
    }
    return merged;
  }
  throw new Error('当前运行环境不支持 deflate-raw 解压');
}

export interface ExtractedZipFile {
  name: string;
  rawPath?: string;
  content: string;
  rawBytes: Uint8Array;
}

/** Keep project-relative directories without accepting absolute or traversal paths. */
function normalizeArchivePath(input: string): string {
  const path = input.replace(/\\/g, '/');
  const segments = path.split('/');
  if (path.startsWith('/') || /[\u0000-\u001f:]/.test(path) || segments.includes('..')) {
    throw new Error(`压缩包包含不安全的文件路径: ${input}`);
  }
  const clean = segments.filter((segment) => segment !== '' && segment !== '.').join('/');
  if (!clean) throw new Error('压缩包包含空文件路径');
  return clean;
}

/**
 * Extracts files from a `wokwi.com` downloaded `.zip` archive (supports Store=0 & Deflate=8).
 */
export async function extractWokwiZipArchive(zipBytes: Uint8Array, limits?: { maxBytes: number; maxEntries: number }): Promise<ExtractedZipFile[]> {
  const dv = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  if (zipBytes.byteLength < 22 || dv.getUint32(0, true) !== 0x04034b50) {
    throw new Error('无效的 ZIP 归档文件头');
  }

  // Locate End of Central Directory (0x06054b50) from tail
  let eocdOffset = -1;
  const minPos = Math.max(0, zipBytes.byteLength - 65557);
  for (let p = zipBytes.byteLength - 22; p >= minPos; p--) {
    if (dv.getUint32(p, true) === 0x06054b50) {
      eocdOffset = p;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('未找到 ZIP Central Directory 结尾标记');
  }

  const entryCount = dv.getUint16(eocdOffset + 10, true);
  if (limits && entryCount > limits.maxEntries) throw new Error('ZIP 文件数量超出限制');
  let remaining = limits?.maxBytes ?? Infinity;
  let cdCursor = dv.getUint32(eocdOffset + 16, true);
  const dec = new TextDecoder('utf-8', { fatal: false });
  const results: ExtractedZipFile[] = [];

  for (let i = 0; i < entryCount && cdCursor + 46 <= zipBytes.byteLength; i++) {
    if (dv.getUint32(cdCursor, true) !== 0x02014b50) break;
    const method = dv.getUint16(cdCursor + 10, true);
    const expectedCrc = dv.getUint32(cdCursor + 16, true);
    const compSize = dv.getUint32(cdCursor + 20, true);
    const expandedSize = dv.getUint32(cdCursor + 24, true);
    if (expandedSize > remaining) throw new Error('ZIP 解压大小超出限制');
    const nameLen = dv.getUint16(cdCursor + 28, true);
    const extraLen = dv.getUint16(cdCursor + 30, true);
    const commentLen = dv.getUint16(cdCursor + 32, true);
    const localHeaderOff = dv.getUint32(cdCursor + 42, true);
    const rawName = dec.decode(zipBytes.subarray(cdCursor + 46, cdCursor + 46 + nameLen));
    cdCursor += 46 + nameLen + extraLen + commentLen;

    const cleanPath = normalizeArchivePath(rawName);
    if (rawName.replace(/\\/g, '/').endsWith('/')) continue; // skip directories
    if (localHeaderOff + 30 > zipBytes.byteLength) continue;
    const localNameLen = dv.getUint16(localHeaderOff + 26, true);
    const localExtraLen = dv.getUint16(localHeaderOff + 28, true);
    const dataStart = localHeaderOff + 30 + localNameLen + localExtraLen;
    if (dataStart + compSize > zipBytes.byteLength) {
      throw new Error(`ZIP 条目 "${cleanPath}" 数据截断`);
    }
    const slice = zipBytes.subarray(dataStart, dataStart + compSize);

    let unpacked: Uint8Array;
    if (method === 0) {
      unpacked = new Uint8Array(slice);
    } else if (method === 8) {
      unpacked = await inflateRawBytes(slice, remaining);
    } else {
      continue;
    }

    if (unpacked.byteLength !== expandedSize) {
      throw new Error(`ZIP 条目 "${cleanPath}" 解压大小校验失败`);
    }
    if (computeCrc32(unpacked) !== expectedCrc) {
      throw new Error(`ZIP 条目 "${cleanPath}" CRC-32 校验失败`);
    }

    remaining -= unpacked.byteLength;
    if (remaining < 0) throw new Error('ZIP 解压大小超出限制');
    // Keep basename for existing callers; assembly resolves rawPath relative to diagram.json.
    const baseName = cleanPath.split('/').at(-1)!;
    results.push({
      name: baseName,
      rawPath: cleanPath,
      content: dec.decode(unpacked),
      rawBytes: unpacked,
    });
  }

  return results;
}
