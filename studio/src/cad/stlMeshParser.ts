export interface FastStlTelemetry {
  triangles: number;
  vertices: number;
  boundsMin: { x: number; y: number; z: number };
  boundsMax: { x: number; y: number; z: number };
  sizeMm: { x: number; y: number; z: number };
  volumeMm3: number;
  volumeCm3: number;
  surfaceAreaCm2: number;
  plaSolidGrams: number;
  plaInfill25Grams: number;
  openEdges: number;
  nonManifoldEdges: number;
  isWatertight: boolean;
  isTwoManifold: boolean;
}

export interface ParsedWorkplaneStlArrays {
  positions: Float32Array;
  normals: Float32Array;
  totalTriangles: number;
  displayedTriangles: number;
  decimated: boolean;
  stride: number;
  /** Workplane (x, z, y) bounding box [minX, minY, minZ, maxX, maxY, maxZ] precomputed off-main-thread */
  workplaneBounds?: Float32Array;
  telemetry?: FastStlTelemetry | null;
}

const EXACT_TOPOLOGY_MAX_TRIANGLES = 250_000;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function nextPow2(n: number): number {
  let p = 16;
  while (p < n) p <<= 1;
  return p;
}

/**
 * Zero-string TypedArray open-addressing topology audit (unique vertex count + open/non-manifold edge counts)
 * running inside the Web Worker for meshes <= 250k triangles.
 */
function auditBinaryTopologyFast(
  dv: DataView,
  triCount: number
): { vertices: number; openEdges: number; nonManifoldEdges: number } {
  // Worst-case disconnected triangle soup has 3 * triCount unique vertices and 3 * triCount unique edges;
  // sizing >= 4 * triCount guarantees load factor <= 0.75 so open-addressing linear probing always terminates in O(1).
  const vCap = nextPow2(Math.max(16, triCount * 4));
  const vMask = vCap - 1;
  const vSlotIndex = new Int32Array(vCap);
  vSlotIndex.fill(-1);
  const vQx = new Int32Array(triCount * 3);
  const vQy = new Int32Array(triCount * 3);
  const vQz = new Int32Array(triCount * 3);
  let uniqueVerts = 0;

  // Packed undirected edge hash table (Float64 exact 53-bit integer key + Uint16 count)
  const eCap = nextPow2(Math.max(32, triCount * 4));
  const eMask = eCap - 1;
  const eKeys = new Float64Array(eCap);
  const eCounts = new Uint16Array(eCap);

  const recordEdge = (u: number, v: number): void => {
    const lo = u < v ? u : v;
    const hi = u < v ? v : u;
    // +1 so key 0 means empty slot; safe up to 67M vertices in IEEE-754 double
    const key = lo * 67108864 + hi + 1;
    let slot = (Math.imul(lo, 0x9e3779b1) ^ Math.imul(hi, 0x85ebca6b)) & eMask;
    while (true) {
      const k = eKeys[slot];
      if (k === 0) {
        eKeys[slot] = key;
        eCounts[slot] = 1;
        return;
      }
      if (k === key) {
        if (eCounts[slot] < 65535) eCounts[slot]++;
        return;
      }
      slot = (slot + 1) & eMask;
    }
  };

  for (let t = 0; t < triCount; t++) {
    const base = 84 + t * 50 + 12;
    let i0 = 0;
    let i1 = 0;
    let i2 = 0;
    for (let k = 0; k < 3; k++) {
      const off = base + k * 12;
      const qx = Math.round(dv.getFloat32(off, true) * 100000) | 0;
      const qy = Math.round(dv.getFloat32(off + 4, true) * 100000) | 0;
      const qz = Math.round(dv.getFloat32(off + 8, true) * 100000) | 0;
      let slot = (Math.imul(qx, 73856093) ^ Math.imul(qy, 19349663) ^ Math.imul(qz, 83492791)) & vMask;
      let vIdx = -1;
      while (true) {
        const existing = vSlotIndex[slot];
        if (existing === -1) {
          vIdx = uniqueVerts++;
          vSlotIndex[slot] = vIdx;
          vQx[vIdx] = qx;
          vQy[vIdx] = qy;
          vQz[vIdx] = qz;
          break;
        }
        if (vQx[existing] === qx && vQy[existing] === qy && vQz[existing] === qz) {
          vIdx = existing;
          break;
        }
        slot = (slot + 1) & vMask;
      }
      if (k === 0) i0 = vIdx;
      else if (k === 1) i1 = vIdx;
      else i2 = vIdx;
    }
    if (i0 === i1 || i1 === i2 || i2 === i0) continue;
    recordEdge(i0, i1);
    recordEdge(i1, i2);
    recordEdge(i2, i0);
  }

  let openEdges = 0;
  let nonManifoldEdges = 0;
  for (let s = 0; s < eCap; s++) {
    const c = eCounts[s];
    if (c === 0) continue;
    if ((c & 1) !== 0) openEdges++;
    if (c !== 2) nonManifoldEdges++;
  }
  return { vertices: uniqueVerts, openEdges, nonManifoldEdges };
}

function finalizeTelemetry(
  totalTriangles: number,
  vertices: number,
  minOx: number,
  minOy: number,
  minOz: number,
  maxOx: number,
  maxOy: number,
  maxOz: number,
  signedVol6: number,
  area2: number,
  openEdges: number,
  nonManifoldEdges: number
): FastStlTelemetry | null {
  if (totalTriangles <= 0 || !Number.isFinite(minOx)) return null;
  const volumeMm3 = Math.abs(signedVol6) / 6;
  const volumeCm3 = volumeMm3 / 1000;
  const areaMm2 = area2 * 0.5;
  const surfaceAreaCm2 = areaMm2 / 100;
  const plaSolidGrams = volumeCm3 * 1.24;
  const plaInfill25Grams = volumeCm3 * 1.24 * 0.42;
  return {
    triangles: totalTriangles,
    vertices,
    boundsMin: { x: round2(minOx), y: round2(minOy), z: round2(minOz) },
    boundsMax: { x: round2(maxOx), y: round2(maxOy), z: round2(maxOz) },
    sizeMm: {
      x: round1(maxOx - minOx),
      y: round1(maxOy - minOy),
      z: round1(maxOz - minOz),
    },
    volumeMm3: round1(volumeMm3),
    volumeCm3: round2(volumeCm3),
    surfaceAreaCm2: round2(surfaceAreaCm2),
    plaSolidGrams: round1(plaSolidGrams),
    plaInfill25Grams: round1(plaInfill25Grams),
    openEdges,
    nonManifoldEdges,
    isWatertight: openEdges === 0 && volumeMm3 > 1e-4,
    isTwoManifold: nonManifoldEdges === 0 && volumeMm3 > 1e-4,
  };
}

/**
 * Pure TypedArray Binary/ASCII STL parser producing CadStudio Three.js workplane coordinates `(x, z, y)`
 * with counter-clockwise outward winding `(v0, v2, v1)`, flat face normals, precomputed bounding boxes,
 * and O(1)-extra-memory physical telemetry (volume, surface area, dimensions).
 */
export function parseStlToWorkplaneArrays(
  stl: ArrayBuffer,
  maxDisplayTriangles = 2_400_000
): ParsedWorkplaneStlArrays {
  const byteLen = stl.byteLength;
  if (byteLen >= 84) {
    const dv = new DataView(stl);
    const triCount = dv.getUint32(80, true);
    if (84 + triCount * 50 === byteLen) {
      return parseBinaryStlToWorkplane(dv, triCount, maxDisplayTriangles);
    }
  }
  return parseAsciiStlToWorkplane(stl, maxDisplayTriangles);
}

function parseBinaryStlToWorkplane(
  dv: DataView,
  totalTriangles: number,
  maxDisplayTriangles: number
): ParsedWorkplaneStlArrays {
  if (totalTriangles <= 0) {
    return {
      positions: new Float32Array(0),
      normals: new Float32Array(0),
      totalTriangles: 0,
      displayedTriangles: 0,
      decimated: false,
      stride: 1,
      telemetry: null,
    };
  }

  const cap = Math.max(10_000, maxDisplayTriangles);
  const stride = totalTriangles > cap ? Math.ceil(totalTriangles / cap) : 1;
  const displayedTriangles = Math.ceil(totalTriangles / stride);
  const positions = new Float32Array(displayedTriangles * 9);
  const normals = new Float32Array(displayedTriangles * 9);

  let minOx = Infinity;
  let minOy = Infinity;
  let minOz = Infinity;
  let maxOx = -Infinity;
  let maxOy = -Infinity;
  let maxOz = -Infinity;
  let signedVol6 = 0;
  let area2 = 0;

  let outIdx = 0;
  for (let t = 0; t < totalTriangles; t += stride) {
    const base = 84 + t * 50;
    // Original OpenSCAD Z-up vertices v0=(ox0,oy0,oz0), v1=(ox1,oy1,oz1), v2=(ox2,oy2,oz2)
    const ox0 = dv.getFloat32(base + 12, true);
    const oy0 = dv.getFloat32(base + 16, true);
    const oz0 = dv.getFloat32(base + 20, true);

    const ox1 = dv.getFloat32(base + 24, true);
    const oy1 = dv.getFloat32(base + 28, true);
    const oz1 = dv.getFloat32(base + 32, true);

    const ox2 = dv.getFloat32(base + 36, true);
    const oy2 = dv.getFloat32(base + 40, true);
    const oz2 = dv.getFloat32(base + 44, true);

    if (ox0 < minOx) minOx = ox0;
    if (ox1 < minOx) minOx = ox1;
    if (ox2 < minOx) minOx = ox2;
    if (ox0 > maxOx) maxOx = ox0;
    if (ox1 > maxOx) maxOx = ox1;
    if (ox2 > maxOx) maxOx = ox2;

    if (oy0 < minOy) minOy = oy0;
    if (oy1 < minOy) minOy = oy1;
    if (oy2 < minOy) minOy = oy2;
    if (oy0 > maxOy) maxOy = oy0;
    if (oy1 > maxOy) maxOy = oy1;
    if (oy2 > maxOy) maxOy = oy2;

    if (oz0 < minOz) minOz = oz0;
    if (oz1 < minOz) minOz = oz1;
    if (oz2 < minOz) minOz = oz2;
    if (oz0 > maxOz) maxOz = oz0;
    if (oz1 > maxOz) maxOz = oz1;
    if (oz2 > maxOz) maxOz = oz2;

    // Signed 6x tetrahedron volume in OpenSCAD Z-up space
    signedVol6 +=
      ox0 * (oy1 * oz2 - oz1 * oy2) +
      oy0 * (oz1 * ox2 - ox1 * oz2) +
      oz0 * (ox1 * oy2 - oy1 * ox2);

    // Map to CadStudio workplane (x, z, y) with v1 & v2 swapped for outward CCW winding:
    // a = (ox0, oz0, oy0), b = (ox2, oz2, oy2), c = (ox1, oz1, oy1)
    positions[outIdx] = ox0;
    positions[outIdx + 1] = oz0;
    positions[outIdx + 2] = oy0;
    positions[outIdx + 3] = ox2;
    positions[outIdx + 4] = oz2;
    positions[outIdx + 5] = oy2;
    positions[outIdx + 6] = ox1;
    positions[outIdx + 7] = oz1;
    positions[outIdx + 8] = oy1;

    const e1x = ox2 - ox0;
    const e1y = oz2 - oz0;
    const e1z = oy2 - oy0;
    const e2x = ox1 - ox0;
    const e2y = oz1 - oz0;
    const e2z = oy1 - oy0;
    let nx = e1y * e2z - e1z * e2y;
    let ny = e1z * e2x - e1x * e2z;
    let nz = e1x * e2y - e1y * e2x;
    const lenSq = nx * nx + ny * ny + nz * nz;
    if (lenSq > 1e-24) {
      const len = Math.sqrt(lenSq);
      area2 += len;
      const inv = 1 / len;
      nx *= inv;
      ny *= inv;
      nz *= inv;
    } else {
      nx = 0;
      ny = 1;
      nz = 0;
    }

    normals[outIdx] = nx;
    normals[outIdx + 1] = ny;
    normals[outIdx + 2] = nz;
    normals[outIdx + 3] = nx;
    normals[outIdx + 4] = ny;
    normals[outIdx + 5] = nz;
    normals[outIdx + 6] = nx;
    normals[outIdx + 7] = ny;
    normals[outIdx + 8] = nz;
    outIdx += 9;
  }

  if (stride > 1) {
    signedVol6 *= stride;
    area2 *= stride;
  }

  // Workplane coords are (x=ox, y=oz, z=oy)
  const workplaneBounds = new Float32Array([minOx, minOz, minOy, maxOx, maxOz, maxOy]);

  let vertices = Math.max(4, Math.round(totalTriangles * 0.5) + 2);
  let openEdges = 0;
  let nonManifoldEdges = 0;
  if (totalTriangles <= EXACT_TOPOLOGY_MAX_TRIANGLES) {
    const topo = auditBinaryTopologyFast(dv, totalTriangles);
    vertices = topo.vertices;
    openEdges = topo.openEdges;
    nonManifoldEdges = topo.nonManifoldEdges;
  }

  const telemetry = finalizeTelemetry(
    totalTriangles,
    vertices,
    minOx,
    minOy,
    minOz,
    maxOx,
    maxOy,
    maxOz,
    signedVol6,
    area2,
    openEdges,
    nonManifoldEdges
  );

  return {
    positions,
    normals,
    totalTriangles,
    displayedTriangles,
    decimated: stride > 1,
    stride,
    workplaneBounds,
    telemetry,
  };
}

function parseAsciiStlToWorkplane(
  stl: ArrayBuffer,
  maxDisplayTriangles: number
): ParsedWorkplaneStlArrays {
  const text = new TextDecoder().decode(stl);
  const vertexRe =
    /vertex\s+([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)\s+([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)\s+([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/g;
  const rawVerts: number[] = [];
  let m: RegExpExecArray | null;
  while ((m = vertexRe.exec(text)) !== null) {
    rawVerts.push(Number(m[1]), Number(m[2]), Number(m[3]));
  }
  const totalTriangles = Math.floor(rawVerts.length / 9);
  if (totalTriangles <= 0) {
    return {
      positions: new Float32Array(0),
      normals: new Float32Array(0),
      totalTriangles: 0,
      displayedTriangles: 0,
      decimated: false,
      stride: 1,
      telemetry: null,
    };
  }
  const cap = Math.max(10_000, maxDisplayTriangles);
  const stride = totalTriangles > cap ? Math.ceil(totalTriangles / cap) : 1;
  const displayedTriangles = Math.ceil(totalTriangles / stride);
  const positions = new Float32Array(displayedTriangles * 9);
  const normals = new Float32Array(displayedTriangles * 9);

  let minOx = Infinity;
  let minOy = Infinity;
  let minOz = Infinity;
  let maxOx = -Infinity;
  let maxOy = -Infinity;
  let maxOz = -Infinity;
  let signedVol6 = 0;
  let area2 = 0;

  let outIdx = 0;
  for (let t = 0; t < totalTriangles; t += stride) {
    const i = t * 9;
    const ox0 = rawVerts[i];
    const oy0 = rawVerts[i + 1];
    const oz0 = rawVerts[i + 2];
    const ox1 = rawVerts[i + 3];
    const oy1 = rawVerts[i + 4];
    const oz1 = rawVerts[i + 5];
    const ox2 = rawVerts[i + 6];
    const oy2 = rawVerts[i + 7];
    const oz2 = rawVerts[i + 8];

    if (ox0 < minOx) minOx = ox0;
    if (ox1 < minOx) minOx = ox1;
    if (ox2 < minOx) minOx = ox2;
    if (ox0 > maxOx) maxOx = ox0;
    if (ox1 > maxOx) maxOx = ox1;
    if (ox2 > maxOx) maxOx = ox2;
    if (oy0 < minOy) minOy = oy0;
    if (oy1 < minOy) minOy = oy1;
    if (oy2 < minOy) minOy = oy2;
    if (oy0 > maxOy) maxOy = oy0;
    if (oy1 > maxOy) maxOy = oy1;
    if (oy2 > maxOy) maxOy = oy2;
    if (oz0 < minOz) minOz = oz0;
    if (oz1 < minOz) minOz = oz1;
    if (oz2 < minOz) minOz = oz2;
    if (oz0 > maxOz) maxOz = oz0;
    if (oz1 > maxOz) maxOz = oz1;
    if (oz2 > maxOz) maxOz = oz2;

    signedVol6 +=
      ox0 * (oy1 * oz2 - oz1 * oy2) +
      oy0 * (oz1 * ox2 - ox1 * oz2) +
      oz0 * (ox1 * oy2 - oy1 * ox2);

    positions[outIdx] = ox0;
    positions[outIdx + 1] = oz0;
    positions[outIdx + 2] = oy0;
    positions[outIdx + 3] = ox2;
    positions[outIdx + 4] = oz2;
    positions[outIdx + 5] = oy2;
    positions[outIdx + 6] = ox1;
    positions[outIdx + 7] = oz1;
    positions[outIdx + 8] = oy1;

    const e1x = ox2 - ox0;
    const e1y = oz2 - oz0;
    const e1z = oy2 - oy0;
    const e2x = ox1 - ox0;
    const e2y = oz1 - oz0;
    const e2z = oy1 - oy0;
    let nx = e1y * e2z - e1z * e2y;
    let ny = e1z * e2x - e1x * e2z;
    let nz = e1x * e2y - e1y * e2x;
    const lenSq = nx * nx + ny * ny + nz * nz;
    if (lenSq > 1e-24) {
      const len = Math.sqrt(lenSq);
      area2 += len;
      const inv = 1 / len;
      nx *= inv;
      ny *= inv;
      nz *= inv;
    } else {
      nx = 0;
      ny = 1;
      nz = 0;
    }
    for (let k = 0; k < 9; k += 3) {
      normals[outIdx + k] = nx;
      normals[outIdx + k + 1] = ny;
      normals[outIdx + k + 2] = nz;
    }
    outIdx += 9;
  }

  if (stride > 1) {
    signedVol6 *= stride;
    area2 *= stride;
  }

  const workplaneBounds = new Float32Array([minOx, minOz, minOy, maxOx, maxOz, maxOy]);
  const telemetry = finalizeTelemetry(
    totalTriangles,
    Math.max(4, Math.round(totalTriangles * 0.5) + 2),
    minOx,
    minOy,
    minOz,
    maxOx,
    maxOy,
    maxOz,
    signedVol6,
    area2,
    0,
    0
  );

  return {
    positions,
    normals,
    totalTriangles,
    displayedTriangles,
    decimated: stride > 1,
    stride,
    workplaneBounds,
    telemetry,
  };
}
