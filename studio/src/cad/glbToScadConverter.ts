/**
 * Isomorphic Binary glTF 2.0 (.glb) -> Parametric Watertight OpenSCAD (.scad) Converter.
 * Works identically in Node CLI (`scripts/polyforkSync.mjs`) and in the browser (`PolyforkBrowserModal.tsx`).
 *
 * Key engineering features:
 * 1. Full scene-graph world transform evaluation (matrix or TRS quaternion/scale/translation).
 * 2. Coordinate remapping: Three.js right-handed Y-up (metres) -> OpenSCAD right-handed Z-up (millimetres, centered).
 * 3. Connected shells, winding repair, planar boundary capping and explicit convex-hull approximation.
 * Topology checks are not a self-intersection/printability proof: validate the final boolean STL separately.
 * glTF reference: https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html
 */

export interface GlbConvertOptions {
  /** Safe OpenSCAD identifier without `.scad`, e.g. `pf_taxi_rank_sign` */
  moduleName: string;
  /** Human-readable title */
  title: string;
  /** CC BY 4.0 or custom attribution line */
  credit?: string;
  /** Default height in millimetres in the generated OpenSCAD module (auto-computed if omitted) */
  defaultHeightMm?: number;
  /** Keep zero-thickness surface grime/lettering decal quads (default false for cleaner 3D-printable CAD solids) */
  includeDecals?: boolean;
  /** Fail instead of changing the shape when a shell requires convexification. */
  allowHullFallback?: boolean;
  /** Normalized mesh-coordinate grid; default 1e-5. A coarser value must be verified with STL export. */
  weldTolerance?: number;
}

export interface GlbConvertResult {
  moduleName: string;
  fileName: string;
  scadSource: string;
  inputTriangles: number;
  emittedTriangles: number;
  shellCount: number;
  manifoldShells: number;
  hullFallbackShells: number;
  cappedShells: number;
  thickenedShells: number;
  skippedDecalShells: number;
  warnings: string[];
  weldTolerance: number;
  originalSizeMeters: { x: number; y: number; z: number };
  defaultDimsMm: { w: number; d: number; h: number };
}

interface GltfAccessor {
  bufferView?: number;
  byteOffset?: number;
  componentType: number;
  count: number;
  type: string;
  normalized?: boolean;
  sparse?: {
    count: number;
    indices: { bufferView: number; byteOffset?: number; componentType: number };
    values: { bufferView: number; byteOffset?: number };
  };
}

interface GltfBufferView {
  buffer: number;
  byteOffset?: number;
  byteLength: number;
  byteStride?: number;
}

interface GltfPrimitive {
  attributes: Record<string, number>;
  indices?: number;
  mode?: number;
  material?: number;
}

interface GltfNode {
  mesh?: number;
  children?: number[];
  matrix?: number[];
  translation?: [number, number, number];
  rotation?: [number, number, number, number];
  scale?: [number, number, number];
}

interface GltfJson {
  asset?: { version?: string };
  buffers?: Array<{ byteLength: number; uri?: string }>;
  extensionsRequired?: string[];
  skins?: unknown[];
  animations?: unknown[];
  scene?: number;
  scenes?: Array<{ nodes?: number[] }>;
  nodes?: GltfNode[];
  meshes?: Array<{ primitives: GltfPrimitive[] }>;
  accessors?: GltfAccessor[];
  bufferViews?: GltfBufferView[];
  materials?: Array<{
    name?: string;
    pbrMetallicRoughness?: { baseColorFactor?: [number, number, number, number] };
  }>;
}

type Vec3 = [number, number, number];
type Tri = { a: Vec3; b: Vec3; c: Vec3; colorHex: string };

const IDENT_M4 = [
  1, 0, 0, 0,
  0, 1, 0, 0,
  0, 0, 1, 0,
  0, 0, 0, 1,
];

function mulMat4(a: number[], b: number[]): number[] {
  const out = new Array<number>(16).fill(0);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      out[col * 4 + row] =
        a[0 * 4 + row] * b[col * 4 + 0] +
        a[1 * 4 + row] * b[col * 4 + 1] +
        a[2 * 4 + row] * b[col * 4 + 2] +
        a[3 * 4 + row] * b[col * 4 + 3];
    }
  }
  return out;
}

function trsToMat4(
  t: [number, number, number] = [0, 0, 0],
  q: [number, number, number, number] = [0, 0, 0, 1],
  s: [number, number, number] = [1, 1, 1]
): number[] {
  const [x, y, z, w] = q;
  const x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2;
  const yy = y * y2, yz = y * z2, zz = z * z2;
  const wx = w * x2, wy = w * y2, wz = w * z2;
  const [sx, sy, sz] = s;
  return [
    (1 - (yy + zz)) * sx, (xy + wz) * sx, (xz - wy) * sx, 0,
    (xy - wz) * sy, (1 - (xx + zz)) * sy, (yz + wx) * sy, 0,
    (xz + wy) * sz, (yz - wx) * sz, (1 - (xx + yy)) * sz, 0,
    t[0], t[1], t[2], 1,
  ];
}

function transformVec3(m: number[], p: Vec3): Vec3 {
  return [
    m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
    m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
    m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  const toByte = (v: number) => {
    const linear = Math.max(0, Math.min(1, v));
    return Math.round(255 * (linear <= 0.0031308 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - 0.055));
  };
  return '#' + [toByte(r), toByte(g), toByte(b)].map((n) => n.toString(16).padStart(2, '0')).join('');
}

function typeComponents(type: string): number {
  if (type === 'SCALAR') return 1;
  if (type === 'VEC2') return 2;
  if (type === 'VEC3') return 3;
  if (type === 'VEC4') return 4;
  throw new Error(`Unsupported glTF accessor type: ${type}`);
}

function componentByteSize(componentType: number): number {
  if (componentType === 5120 || componentType === 5121) return 1;
  if (componentType === 5122 || componentType === 5123) return 2;
  if (componentType === 5125 || componentType === 5126) return 4;
  throw new Error(`Unsupported glTF accessor componentType: ${componentType}`);
}

function readScalar(dv: DataView, byteOffset: number, componentType: number): number {
  switch (componentType) {
    case 5120: return dv.getInt8(byteOffset);
    case 5121: return dv.getUint8(byteOffset);
    case 5122: return dv.getInt16(byteOffset, true);
    case 5123: return dv.getUint16(byteOffset, true);
    case 5125: return dv.getUint32(byteOffset, true);
    case 5126: return dv.getFloat32(byteOffset, true);
    default: throw new Error(`Unsupported glTF accessor componentType: ${componentType}`);
  }
}

function readAccessorValues(json: GltfJson, binOffset: number, dv: DataView, accessorIdx: number): number[][] {
  const acc = json.accessors?.[accessorIdx];
  if (!acc) throw new Error(`Missing glTF accessor ${accessorIdx}`);
  if (!Number.isInteger(acc.count) || acc.count < 1 || acc.count > 3_000_000) throw new Error('Invalid or excessive accessor count');
  const comps = typeComponents(acc.type);
  const compBytes = componentByteSize(acc.componentType);
  const readRows = (viewIndex: number, byteOffset: number, count: number, type: number, width: number, sparse = false): number[][] => {
    const bv = json.bufferViews?.[viewIndex];
    if (!bv || bv.buffer !== 0) throw new Error('Missing bufferView or unsupported external GLB buffer');
    const bytes = componentByteSize(type), stride = sparse ? width * bytes : bv.byteStride ?? width * bytes;
    const viewOffset = bv.byteOffset ?? 0;
    if (![viewOffset, bv.byteLength, byteOffset, stride].every(Number.isInteger) || viewOffset < 0 || byteOffset < 0 || stride < width * bytes || stride % bytes !== 0 || byteOffset % bytes !== 0) throw new Error('Invalid accessor offset or stride');
    if (viewOffset + bv.byteLength > (json.buffers?.[0]?.byteLength ?? 0) || byteOffset + (count - 1) * stride + width * bytes > bv.byteLength) throw new Error('Accessor exceeds its bufferView');
    const start = binOffset + viewOffset + byteOffset;
    return Array.from({ length: count }, (_, i) => Array.from({ length: width }, (_, c) => {
      const value = readScalar(dv, start + i * stride + c * bytes, type);
      if (!Number.isFinite(value)) throw new Error('Non-finite glTF accessor value');
      return value;
    }));
  };
  const out = acc.bufferView === undefined
    ? Array.from({ length: acc.count }, () => new Array<number>(comps).fill(0))
    : readRows(acc.bufferView, acc.byteOffset ?? 0, acc.count, acc.componentType, comps);
  if (acc.sparse) {
    const sparse = acc.sparse;
    if (!Number.isInteger(sparse.count) || sparse.count < 1 || sparse.count > acc.count || ![5121, 5123, 5125].includes(sparse.indices.componentType)) throw new Error('Invalid sparse accessor');
    const indices = readRows(sparse.indices.bufferView, sparse.indices.byteOffset ?? 0, sparse.count, sparse.indices.componentType, 1, true);
    const values = readRows(sparse.values.bufferView, sparse.values.byteOffset ?? 0, sparse.count, acc.componentType, comps, true);
    let previous = -1;
    indices.forEach(([index], i) => {
      if (index <= previous || index >= acc.count) throw new Error('Sparse accessor indices must be ordered and in range');
      out[index] = values[i]; previous = index;
    });
  }
  if (acc.normalized) {
    if (![5120, 5121, 5122, 5123].includes(acc.componentType)) throw new Error('Invalid normalized accessor component type');
    const divisor = ({ 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 } as Record<number, number>)[acc.componentType];
    for (const row of out) for (let c = 0; c < comps; c++) row[c] = Math.max(-1, row[c] / divisor);
  }
  return out;
}

function readIndexValues(json: GltfJson, binOffset: number, dv: DataView, accessorIdx: number): number[] {
  const acc = json.accessors?.[accessorIdx];
  if (!acc || acc.type !== 'SCALAR' || acc.normalized || ![5121, 5123, 5125].includes(acc.componentType)) throw new Error('Invalid glTF index accessor');
  return readAccessorValues(json, binOffset, dv, accessorIdx).map(([v]) => v);
}

export function sanitizeScadIdentifier(raw: string): string {
  const clean = raw
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return /^[a-z_]/.test(clean) ? clean : `pf_${clean || 'asset'}`;
}

function chooseDefaultHeightMm(sizeMeters: { x: number; y: number; z: number }): number {
  const hM = Math.max(0.01, sizeMeters.y);
  const maxSpan = Math.max(sizeMeters.x, sizeMeters.y, sizeMeters.z);
  if (maxSpan <= 0.12) return Math.round(Math.max(24, Math.min(72, hM * 450)));
  if (maxSpan <= 0.6) return Math.round(Math.max(36, Math.min(80, hM * 140)));
  if (maxSpan <= 2.5) return Math.round(Math.max(48, Math.min(88, hM * 38)));
  return Math.round(Math.max(55, Math.min(96, 68 * (hM / maxSpan) + 28)));
}

function triCrossNorm(a: Vec3, b: Vec3, c: Vec3): number {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const cx = uy * vz - uz * vy;
  const cy = uz * vx - ux * vz;
  const cz = ux * vy - uy * vx;
  return Math.hypot(cx, cy, cz);
}

function signedVolume6(pts: Vec3[], faces: Array<[number, number, number]>): number {
  let vol6 = 0;
  for (const [ia, ib, ic] of faces) {
    const a = pts[ia], b = pts[ib], c = pts[ic];
    vol6 +=
      a[0] * (b[1] * c[2] - b[2] * c[1]) +
      a[1] * (b[2] * c[0] - b[0] * c[2]) +
      a[2] * (b[0] * c[1] - b[1] * c[0]);
  }
  return vol6;
}

interface ShellAnalysis {
  points: Vec3[];
  faces: Array<[number, number, number]>;
  isStrict2Manifold: boolean;
  isThinDecal: boolean;
  colorHex: string;
  capped: boolean;
  thickened: boolean;
  multipleColors: boolean;
}

// Ear clipping preserves concave planar openings; a centroid fan can cross their boundary.
function triangulatePlanarLoop(points: Vec3[], loop: number[]): Array<[number, number, number]> | null {
  let normal: Vec3 = [0, 0, 0];
  for (let i = 0; i < loop.length; i++) {
    const p = points[loop[i]], q = points[loop[(i + 1) % loop.length]];
    normal = [normal[0] + (p[1] - q[1]) * (p[2] + q[2]), normal[1] + (p[2] - q[2]) * (p[0] + q[0]), normal[2] + (p[0] - q[0]) * (p[1] + q[1])];
  }
  const length = Math.hypot(...normal);
  if (length < 1e-12) return null;
  normal = normal.map((n) => n / length) as Vec3;
  const origin = points[loop[0]];
  if (loop.some((i) => Math.abs(points[i].reduce((sum, v, k) => sum + (v - origin[k]) * normal[k], 0)) > 2e-5)) return null;
  const dropAxis = normal.map(Math.abs).indexOf(Math.max(...normal.map(Math.abs)));
  const projected = points.map((p) => p.filter((_, i) => i !== dropAxis));
  const cross = (a: number, b: number, c: number) => (projected[b][0] - projected[a][0]) * (projected[c][1] - projected[a][1]) - (projected[b][1] - projected[a][1]) * (projected[c][0] - projected[a][0]);
  const area = loop.reduce((sum, a, i) => { const b = loop[(i + 1) % loop.length]; return sum + projected[a][0] * projected[b][1] - projected[b][0] * projected[a][1]; }, 0);
  const sign = Math.sign(area), pending = [...loop], faces: Array<[number, number, number]> = [];
  while (pending.length > 3) {
    let found = false;
    for (let i = 0; i < pending.length; i++) {
      const a = pending[(i + pending.length - 1) % pending.length], b = pending[i], c = pending[(i + 1) % pending.length];
      if (sign * cross(a, b, c) <= 1e-12) continue;
      if (pending.some((p) => p !== a && p !== b && p !== c && sign * cross(a, b, p) >= -1e-12 && sign * cross(b, c, p) >= -1e-12 && sign * cross(c, a, p) >= -1e-12)) continue;
      faces.push([a, b, c]); pending.splice(i, 1); found = true; break;
    }
    if (!found) return null;
  }
  if (pending.length === 3 && triCrossNorm(points[pending[0]], points[pending[1]], points[pending[2]]) > 1e-12) faces.push(pending as [number, number, number]);
  return faces;
}

function analyzeAndRepairShells(tris: Tri[], decalThickness: number, weldTolerance: number): ShellAnalysis[] {
  if (tris.length === 0) return [];
  // Weld at 1e-5 normalized units; don't collapse small but intentional mechanical features.
  const QUANT = Math.round(1 / weldTolerance);
  const vertList: Vec3[] = [];
  const vertMap = new Map<string, number>();
  const getVid = (p: Vec3): number => {
    const qx = Math.round(p[0] * QUANT);
    const qy = Math.round(p[1] * QUANT);
    const qz = Math.round(p[2] * QUANT);
    const k = `${qx},${qy},${qz}`;
    const hit = vertMap.get(k);
    if (hit !== undefined) return hit;
    const id = vertList.length;
    vertList.push([qx / QUANT, qy / QUANT, qz / QUANT]);
    vertMap.set(k, id);
    return id;
  };

  const indexedTris: Array<{ f: [number, number, number]; color: string }> = [];
  const seenTriSet = new Set<string>();
  for (const t of tris) {
    const i0 = getVid(t.a);
    const i1 = getVid(t.b);
    const i2 = getVid(t.c);
    if (i0 === i1 || i1 === i2 || i2 === i0) continue;
    if (triCrossNorm(vertList[i0], vertList[i1], vertList[i2]) <= 1e-9) continue;
    const canonical = [i0, i1, i2].slice().sort((a, b) => a - b).join(',');
    if (seenTriSet.has(canonical)) continue;
    seenTriSet.add(canonical);
    indexedTris.push({ f: [i0, i1, i2], color: t.colorHex });
  }

  // Group triangles into connected components via undirected edges with degree == 2
  const edgeToTris = new Map<string, number[]>();
  const uEdgeKey = (u: number, v: number) => (u < v ? `${u}|${v}` : `${v}|${u}`);
  indexedTris.forEach(({ f }, ti) => {
    for (const [u, v] of [[f[0], f[1]], [f[1], f[2]], [f[2], f[0]]]) {
      const k = uEdgeKey(u, v);
      const arr = edgeToTris.get(k);
      if (arr) arr.push(ti);
      else edgeToTris.set(k, [ti]);
    }
  });

  const visited = new Uint8Array(indexedTris.length);
  const shells: ShellAnalysis[] = [];

  for (let start = 0; start < indexedTris.length; start++) {
    if (visited[start]) continue;
    const compIndices: number[] = [];
    const queue = [start];
    visited[start] = 1;
    while (queue.length > 0) {
      const cur = queue.pop()!;
      compIndices.push(cur);
      const f = indexedTris[cur].f;
      for (const [u, v] of [[f[0], f[1]], [f[1], f[2]], [f[2], f[0]]]) {
        const neighbors = edgeToTris.get(uEdgeKey(u, v))!;
        // Only merge across manifold 2-triangle edges so pinched/touching sub-parts split cleanly
        if (neighbors.length === 2) {
          for (const nb of neighbors) {
            if (!visited[nb]) {
              visited[nb] = 1;
              queue.push(nb);
            }
          }
        }
      }
    }

    // Build local vertex table for this component
    const localPts: Vec3[] = [];
    const globalToLocal = new Map<number, number>();
    const mapLocal = (gid: number): number => {
      const hit = globalToLocal.get(gid);
      if (hit !== undefined) return hit;
      const lid = localPts.length;
      localPts.push(vertList[gid]);
      globalToLocal.set(gid, lid);
      return lid;
    };

    const colorCounts = new Map<string, number>();
    let localFaces: Array<[number, number, number]> = compIndices.map((ti) => {
      const item = indexedTris[ti];
      colorCounts.set(item.color, (colorCounts.get(item.color) ?? 0) + 1);
      return [mapLocal(item.f[0]), mapLocal(item.f[1]), mapLocal(item.f[2])];
    });

    let dominantColor = '#94a3b8';
    let bestCount = -1;
    for (const [col, cnt] of colorCounts) {
      if (cnt > bestCount) {
        bestCount = cnt;
        dominantColor = col;
      }
    }

    // Bounding box of component to detect zero-thickness planar decals
    const minB: Vec3 = [Infinity, Infinity, Infinity];
    const maxB: Vec3 = [-Infinity, -Infinity, -Infinity];
    for (const p of localPts) {
      for (let a = 0; a < 3; a++) {
        if (p[a] < minB[a]) minB[a] = p[a];
        if (p[a] > maxB[a]) maxB[a] = p[a];
      }
    }
    const spans = [maxB[0] - minB[0], maxB[1] - minB[1], maxB[2] - minB[2]].sort((a, b) => a - b);
    const [pa, pb, pc] = localFaces[0].map((i) => localPts[i]);
    const u = pb.map((n, i) => n - pa[i]), v = pc.map((n, i) => n - pa[i]);
    let planeNormal: Vec3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const normalLength = Math.hypot(...planeNormal);
    planeNormal = planeNormal.map((n) => n / normalLength) as Vec3;
    const isThinDecal = localPts.every((p) => Math.abs(p.reduce((sum, n, i) => sum + (n - pa[i]) * planeNormal[i], 0)) < 1e-5);

    // Propagate orientation through shared edges before capping. A globally reversed or locally
    // flipped triangle is repairable; merely checking signed volume does not repair the latter.
    const localEdges = new Map<string, Array<{ face: number; forward: boolean }>>();
    localFaces.forEach((face, fi) => {
      for (let k = 0; k < 3; k++) {
        const a = face[k], b = face[(k + 1) % 3], key = uEdgeKey(a, b);
        const entries = localEdges.get(key) ?? []; entries.push({ face: fi, forward: a < b }); localEdges.set(key, entries);
      }
    });
    const flip = new Map<number, boolean>();
    let orientable = true;
    for (let fi = 0; fi < localFaces.length; fi++) {
      if (flip.has(fi)) continue;
      flip.set(fi, false); const todo = [fi];
      while (todo.length) {
        const current = todo.pop()!, face = localFaces[current];
        for (let k = 0; k < 3; k++) {
          const entries = localEdges.get(uEdgeKey(face[k], face[(k + 1) % 3]))!;
          if (entries.length !== 2) continue;
          const own = entries.find((e) => e.face === current)!, other = entries.find((e) => e.face !== current)!;
          const expected = flip.get(current)! !== (own.forward === other.forward);
          if (flip.has(other.face)) { if (flip.get(other.face) !== expected) orientable = false; }
          else { flip.set(other.face, expected); todo.push(other.face); }
        }
      }
    }
    if (orientable) localFaces = localFaces.map(([a, b, c], i) => flip.get(i) ? [a, c, b] : [a, b, c]);

    // Check manifoldness and boundary edges
    const checkManifold = (pts: Vec3[], faces: Array<[number, number, number]>): { ok: boolean; openDirected: Array<[number, number]> } => {
      const uCounts = new Map<string, number>();
      const dirSet = new Set<string>();
      for (const [a, b, c] of faces) {
        if (triCrossNorm(pts[a], pts[b], pts[c]) <= 1e-9) return { ok: false, openDirected: [] };
        for (const [u, v] of [[a, b], [b, c], [c, a]] as Array<[number, number]>) {
          const dk = `${u}->${v}`;
          if (dirSet.has(dk)) return { ok: false, openDirected: [] }; // Mobius / duplicate winding edge
          dirSet.add(dk);
          const uk = uEdgeKey(u, v);
          uCounts.set(uk, (uCounts.get(uk) ?? 0) + 1);
        }
      }
      const openDirected: Array<[number, number]> = [];
      for (const [a, b, c] of faces) {
        for (const [u, v] of [[a, b], [b, c], [c, a]] as Array<[number, number]>) {
          const cnt = uCounts.get(uEdgeKey(u, v))!;
          if (cnt > 2) return { ok: false, openDirected: [] };
          if (cnt === 1) openDirected.push([u, v]);
        }
      }
      // Edge degree alone misses pinched vertices. In a closed 2-manifold the triangle link
      // around each vertex is exactly one cycle (not two independent fans sharing a point).
      if (openDirected.length === 0) {
        const links = new Map<number, Array<[number, number]>>();
        for (const [a, b, c] of faces) for (const [vertex, x, y] of [[a, b, c], [b, c, a], [c, a, b]]) {
          const entries = links.get(vertex) ?? []; entries.push([x, y]); links.set(vertex, entries);
        }
        for (const edges of links.values()) {
          const neighbors = new Map<number, number[]>();
          for (const [a, b] of edges) {
            neighbors.set(a, [...(neighbors.get(a) ?? []), b]);
            neighbors.set(b, [...(neighbors.get(b) ?? []), a]);
          }
          if ([...neighbors.values()].some((list) => list.length !== 2)) return { ok: false, openDirected: [] };
          const seen = new Set<number>(), todo = [edges[0][0]];
          while (todo.length) { const at = todo.pop()!; if (seen.has(at)) continue; seen.add(at); todo.push(...neighbors.get(at)!); }
          if (seen.size !== neighbors.size) return { ok: false, openDirected: [] };
        }
      }
      return { ok: openDirected.length === 0, openDirected };
    };

    let status = checkManifold(localPts, localFaces);
    let capped = false, thickened = false;

    // Open, planar patches become closed 0.4 mm prisms when explicitly requested; a hull of
    // coplanar points would remain empty. Preserve each triangle and add only boundary sidewalls.
    if (isThinDecal && orientable && status.openDirected.length > 0) {
      const n = localPts.length, originalFaces = localFaces;
      localPts.push(...localPts.map((p) => p.map((value, axis) => value + planeNormal[axis] * decalThickness) as Vec3));
      localFaces = [
        ...originalFaces.map(([a, b, c]) => [a, c, b] as [number, number, number]),
        ...originalFaces.map(([a, b, c]) => [a + n, b + n, c + n] as [number, number, number]),
        ...status.openDirected.flatMap(([a, b]) => [[a, b, b + n], [a, b + n, a + n]] as Array<[number, number, number]>),
      ];
      status = checkManifold(localPts, localFaces); thickened = status.ok;
    }

    // Attempt boundary-loop fan capping if the shell has clean open boundary loops
    if (!isThinDecal && orientable && !status.ok && status.openDirected.length >= 3 && status.openDirected.length <= 1000) {
      const nextMap = new Map<number, number[]>();
      for (const [u, v] of status.openDirected) {
        // Boundary cap needs opposite edge v -> u!
        const arr = nextMap.get(v);
        if (arr) arr.push(u);
        else nextMap.set(v, [u]);
      }
      const simpleLoops = [...nextMap.values()].every((arr) => arr.length === 1);
      if (simpleLoops) {
        const usedStarts = new Set<number>();
        const cappedPts = localPts.slice();
        const cappedFaces = localFaces.slice();
        for (const startV of nextMap.keys()) {
          if (usedStarts.has(startV)) continue;
          const loop: number[] = [];
          let cur = startV;
          while (!usedStarts.has(cur)) {
            usedStarts.add(cur);
            loop.push(cur);
            const nx = nextMap.get(cur)?.[0];
            if (nx === undefined) break;
            cur = nx;
          }
          if (loop.length >= 3 && cur === startV) {
            const capFaces = triangulatePlanarLoop(cappedPts, loop);
            if (capFaces) cappedFaces.push(...capFaces);
          }
        }
        const recheck = checkManifold(cappedPts, cappedFaces);
        if (recheck.ok) {
          localPts.splice(0, localPts.length, ...cappedPts);
          localFaces = cappedFaces;
          status = recheck;
          capped = true;
        }
      }
    }

    let strictManifold = status.ok;
    if (strictManifold) {
      const vol6 = signedVolume6(localPts, localFaces);
      if (Math.abs(vol6) <= 1e-8) {
        strictManifold = false;
      } else if (vol6 > 0) {
        // OpenSCAD polyhedron expects CW when viewed from outside (negative signedVolume6)
        localFaces = localFaces.map(([a, b, c]) => [a, c, b]);
      }
    }

    // Check 3D thickness for hull() fallback: skip 2D coplanar degeneracies unless thickened
    if (!strictManifold && spans[0] < 0.002) {
      if (isThinDecal) {
        shells.push({ points: localPts, faces: localFaces, isStrict2Manifold: false, isThinDecal: true, colorHex: dominantColor, capped, thickened, multipleColors: colorCounts.size > 1 });
        continue;
      }
      // Perturb slightly along thin axis so 3D convex hull is non-degenerate
      const minAxis = [maxB[0] - minB[0], maxB[1] - minB[1], maxB[2] - minB[2]].indexOf(spans[0]);
      const extraPt: Vec3 = [...localPts[0]] as Vec3;
      extraPt[minAxis] += 0.006;
      localPts.push(extraPt);
    }

    shells.push({
      points: localPts,
      faces: localFaces,
      isStrict2Manifold: strictManifold,
      isThinDecal,
      colorHex: dominantColor,
      capped,
      thickened,
      multipleColors: colorCounts.size > 1,
    });
  }

  return shells;
}

function fmtNum(n: number): string {
  const r = Math.round(n * 100000) / 100000;
  return Object.is(r, -0) ? '0' : String(r);
}

export function convertGlbToOpenScad(
  glbInput: ArrayBuffer | ArrayBufferView,
  options: GlbConvertOptions
): GlbConvertResult {
  const glbBuffer: ArrayBuffer =
    glbInput instanceof ArrayBuffer
      ? glbInput
      : (glbInput.buffer.slice(
          glbInput.byteOffset,
          glbInput.byteOffset + glbInput.byteLength
        ) as ArrayBuffer);
  const dv = new DataView(glbBuffer);
  if (glbBuffer.byteLength < 20 || dv.getUint32(0, true) !== 0x46546c67) {
    throw new Error('Invalid GLB binary header (expected glTF 2.0 magic 0x46546C67)');
  }
  const version = dv.getUint32(4, true);
  if (version !== 2) {
    throw new Error(`Unsupported GLB version: ${version}`);
  }
  if (dv.getUint32(8, true) !== glbBuffer.byteLength) throw new Error('GLB declared length does not match input');
  if (glbBuffer.byteLength > 128 * 1024 * 1024) throw new Error('GLB exceeds 128 MB conversion limit');
  if (options.defaultHeightMm !== undefined && (!Number.isFinite(options.defaultHeightMm) || options.defaultHeightMm <= 0)) throw new Error('defaultHeightMm must be positive and finite');
  const weldTolerance = options.weldTolerance ?? 1e-5;
  if (![1e-5, 1e-4].includes(weldTolerance)) throw new Error('weldTolerance must be 0.00001 or 0.0001 normalized units');

  let offset = 12;
  let json: GltfJson | null = null;
  let binOffset = 0;
  let binLength = 0;
  while (offset + 8 <= glbBuffer.byteLength) {
    const chunkLen = dv.getUint32(offset, true);
    const chunkType = dv.getUint32(offset + 4, true);
    const dataStart = offset + 8;
    if (chunkLen % 4 !== 0 || dataStart + chunkLen > glbBuffer.byteLength) throw new Error('GLB chunk exceeds input or has invalid alignment');
    if (offset === 12 && chunkType !== 0x4e4f534a) throw new Error('GLB must begin with JSON chunk');
    if (chunkType === 0x4e4f534a) {
      if (json) throw new Error('Duplicate GLB JSON chunk');
      const txt = new TextDecoder().decode(new Uint8Array(glbBuffer, dataStart, chunkLen));
      json = JSON.parse(txt) as GltfJson;
    } else if (chunkType === 0x004e4942) {
      if (binOffset) throw new Error('Duplicate GLB BIN chunk');
      binOffset = dataStart;
      binLength = chunkLen;
    }
    offset = dataStart + chunkLen;
  }
  if (!json) throw new Error('GLB missing JSON chunk');
  if (offset !== glbBuffer.byteLength || !binOffset) throw new Error('Truncated GLB or missing BIN chunk');
  if (json.asset?.version !== '2.0') throw new Error('Expected glTF asset.version 2.0');
  if (json.buffers?.length !== 1 || json.buffers[0].uri || !Number.isInteger(json.buffers[0].byteLength) || json.buffers[0].byteLength <= 0 || json.buffers[0].byteLength > binLength || binLength - json.buffers[0].byteLength > 3) throw new Error('Only a single embedded GLB buffer is supported');
  const unsupported = (json.extensionsRequired ?? []).filter((ext) => ext !== 'KHR_mesh_quantization');
  if (unsupported.length) throw new Error(`Unsupported required glTF extension: ${unsupported.join(', ')}`);
  const warnings: string[] = [];
  if (json.skins?.length || json.animations?.length) warnings.push('Animation and skin deformation are not applied; the static mesh pose is converted.');

  const rawTris: Tri[] = [];
  const activeNodes = new Set<number>();
  const visitedNodes = new Set<number>();
  const visitNode = (nodeIdx: number, parentMat: number[]) => {
    const node = json!.nodes?.[nodeIdx];
    if (!node) throw new Error(`Missing scene node ${nodeIdx}`);
    if (activeNodes.has(nodeIdx)) throw new Error('Cycle in GLB scene graph');
    if (visitedNodes.has(nodeIdx)) throw new Error('GLB node has multiple parents or duplicate scene roots');
    if (activeNodes.size > 256) throw new Error('GLB scene hierarchy exceeds depth limit');
    activeNodes.add(nodeIdx); visitedNodes.add(nodeIdx);
    const localMat = node.matrix
      ? node.matrix
      : trsToMat4(node.translation, node.rotation, node.scale);
    const worldMat = mulMat4(parentMat, localMat);
    if (localMat.length !== 16 || !localMat.every(Number.isFinite) || !worldMat.every(Number.isFinite)) throw new Error('Invalid node transform');

    if (node.mesh !== undefined) {
      const mesh = json!.meshes?.[node.mesh];
      if (!mesh) throw new Error(`Missing mesh ${node.mesh}`);
      for (const prim of mesh.primitives) {
        if (prim.mode !== undefined && prim.mode !== 4) { warnings.push(`Skipped primitive mode ${prim.mode}; only TRIANGLES are supported.`); continue; }
        const posIdx = prim.attributes.POSITION;
        if (posIdx === undefined || json!.accessors?.[posIdx]?.type !== 'VEC3') throw new Error('TRIANGLES primitive requires VEC3 POSITION');
        const positions = readAccessorValues(json!, binOffset, dv, posIdx);
        const colors = prim.attributes.COLOR_0 !== undefined
          ? readAccessorValues(json!, binOffset, dv, prim.attributes.COLOR_0)
          : null;
        if (colors && (colors.length !== positions.length || ![3, 4].includes(colors[0]?.length))) throw new Error('Invalid COLOR_0 accessor');
        const matFactor = prim.material !== undefined
          ? json!.materials?.[prim.material]?.pbrMetallicRoughness?.baseColorFactor
          : undefined;
        const baseHex = matFactor ? rgbToHex(matFactor[0], matFactor[1], matFactor[2]) : '#94a3b8';

        const indices = prim.indices !== undefined
          ? readIndexValues(json!, binOffset, dv, prim.indices)
          : positions.map((_, idx) => idx);
        if (indices.length % 3) throw new Error('TRIANGLES index count must be divisible by three');
        if (rawTris.length + indices.length / 3 > 1_000_000) throw new Error('GLB exceeds one million triangles');

        for (let i = 0; i + 2 < indices.length; i += 3) {
          const ia = indices[i], ib = indices[i + 1], ic = indices[i + 2];
          const pa = positions[ia], pb = positions[ib], pc = positions[ic];
          if (!pa || !pb || !pc) throw new Error('Primitive index exceeds POSITION accessor');
          const wa = transformVec3(worldMat, [pa[0], pa[1], pa[2]]);
          const wb = transformVec3(worldMat, [pb[0], pb[1], pb[2]]);
          const wc = transformVec3(worldMat, [pc[0], pc[1], pc[2]]);
          // Remap Three.js (X right, Y up, Z front) -> OpenSCAD (X right, Y = -Z_three, Z = +Y_three)
          // Note: (x, y, z) -> (x, -z, y) has determinant = +1 (proper right-handed rotation -90 deg around X!), preserving orientation!
          const sa: Vec3 = [wa[0], -wa[2], wa[1]];
          const sb: Vec3 = [wb[0], -wb[2], wb[1]];
          const sc: Vec3 = [wc[0], -wc[2], wc[1]];
          const col = colors && colors[ia]
            ? rgbToHex(...[0, 1, 2].map((axis) => (colors[ia][axis] + colors[ib][axis] + colors[ic][axis]) / 3 * (matFactor?.[axis] ?? 1)) as [number, number, number])
            : baseHex;
          rawTris.push({ a: sa, b: sb, c: sc, colorHex: col });
        }
      }
    }

    for (const childIdx of node.children ?? []) {
      visitNode(childIdx, worldMat);
    }
    activeNodes.delete(nodeIdx);
  };

  const rootScene = json.scenes?.[json.scene ?? 0];
  if (json.scenes?.length && !rootScene) throw new Error('GLB references an invalid default scene');
  const childNodes = new Set(json.nodes?.flatMap((node) => node.children ?? []));
  const rootNodes = rootScene?.nodes ?? json.nodes?.flatMap((_, i) => childNodes.has(i) ? [] : [i]) ?? [];
  if (!rootNodes.length && json.nodes?.length) throw new Error('GLB scene has no roots (possibly a cycle)');
  for (const ni of rootNodes) visitNode(ni, IDENT_M4);

  if (rawTris.length === 0) {
    throw new Error(`GLB "${options.title}" contains zero triangles`);
  }

  // Compute bounding box in OpenSCAD axes (metres)
  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  for (const t of rawTris) {
    for (const p of [t.a, t.b, t.c]) {
      if (p[0] < minX) minX = p[0];
      if (p[0] > maxX) maxX = p[0];
      if (p[1] < minY) minY = p[1];
      if (p[1] > maxY) maxY = p[1];
      if (p[2] < minZ) minZ = p[2];
      if (p[2] > maxZ) maxZ = p[2];
    }
  }

  const spanX = Math.max(1e-4, maxX - minX);
  const spanY = Math.max(1e-4, maxY - minY);
  const spanZ = Math.max(1e-4, maxZ - minZ);
  const normalizationSpan = maxZ - minZ > 1e-8 ? spanZ : Math.max(spanX, spanY);
  if (maxZ - minZ <= 1e-8) warnings.push('The source is horizontal and planar; it is thickened before scaling, with 0.4 mm thickness at the automatic default size.');
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const cz = minZ;

  // Normalize to unit height with XY centered and the lowest vertex on Z = 0.
  const normTris: Tri[] = rawTris.map((t) => ({
    colorHex: t.colorHex,
    a: [(t.a[0] - cx) / normalizationSpan, (t.a[1] - cy) / normalizationSpan, (t.a[2] - cz) / normalizationSpan],
    b: [(t.b[0] - cx) / normalizationSpan, (t.b[1] - cy) / normalizationSpan, (t.b[2] - cz) / normalizationSpan],
    c: [(t.c[0] - cx) / normalizationSpan, (t.c[1] - cy) / normalizationSpan, (t.c[2] - cz) / normalizationSpan],
  }));

  const moduleName = sanitizeScadIdentifier(options.moduleName);
  // A thin terrain tile must not become metres wide simply to reach a 55 mm nominal height.
  // Explicit user heights remain authoritative; automatic sizes keep every source axis <=100 mm.
  const initialScaleMm = options.defaultHeightMm ?? Math.min(
    chooseDefaultHeightMm({ x: spanX, y: spanZ, z: spanY }),
    100 * normalizationSpan / Math.max(spanX, spanY, spanZ)
  );
  const analyzed = analyzeAndRepairShells(normTris, 0.4 / initialScaleMm, weldTolerance);
  const usableShells = analyzed.filter((s) => options.includeDecals || !s.isThinDecal);
  const skippedDecalShells = analyzed.length - usableShells.length;
  if (!usableShells.length) throw new Error('GLB contains no solid shells; enable includeDecals to thicken planar surfaces');
  // Thickening a tilted decal or discarding a lower decal can change the lowest vertex.
  let outputMinZ = Infinity, outputMaxZ = -Infinity;
  const outputMinXY = [Infinity, Infinity], outputMaxXY = [-Infinity, -Infinity];
  for (const shell of usableShells) for (const p of shell.points) {
    outputMinZ = Math.min(outputMinZ, p[2]); outputMaxZ = Math.max(outputMaxZ, p[2]);
    for (let axis = 0; axis < 2; axis++) { outputMinXY[axis] = Math.min(outputMinXY[axis], p[axis]); outputMaxXY[axis] = Math.max(outputMaxXY[axis], p[axis]); }
  }
  const outputHeight = outputMaxZ - outputMinZ;
  if (outputHeight <= 1e-12) throw new Error('Repaired GLB has no measurable solid height');
  // Keep the established vertex coordinates/precision, and normalize the final retained mesh
  // in the wrapper. Automatic default geometry stays the same size, while an explicitly
  // requested height is now the actual height after decal removal and shell repair.
  const defaultHeightMm = options.defaultHeightMm ?? initialScaleMm * outputHeight;
  if (weldTolerance !== 1e-5) warnings.push(`Coarser vertex grid ${weldTolerance} normalized units (${(weldTolerance * defaultHeightMm / outputHeight).toPrecision(3)} mm at default scale); geometry was approximated for boolean robustness.`);
  if (outputMinZ !== 0) for (const shell of usableShells) shell.points = shell.points.map(([x, y, z]) => [x, y, z - outputMinZ]);
  if (skippedDecalShells) warnings.push(`Skipped ${skippedDecalShells} planar decal shells.`);
  if (usableShells.some((s) => s.multipleColors)) warnings.push('A connected multicolor shell uses its dominant face color; vertex color gradients are not retained.');
  const aspectX = (outputMaxXY[0] - outputMinXY[0]) / outputHeight;
  const aspectY = (outputMaxXY[1] - outputMinXY[1]) / outputHeight;
  const wMm = Math.round(defaultHeightMm * aspectX * 10) / 10;
  const dMm = Math.round(defaultHeightMm * aspectY * 10) / 10;

  let manifoldShells = 0;
  let hullFallbackShells = 0;
  let emittedTriangles = 0;

  const shellBlocks = usableShells.map((sh, idx) => {
    const ptsStr = sh.points.map((p) => `[${fmtNum(p[0])},${fmtNum(p[1])},${fmtNum(p[2])}]`).join(',');
    const facesStr = sh.faces.map((f) => `[${f[0]},${f[1]},${f[2]}]`).join(',');
    emittedTriangles += sh.faces.length;
    if (sh.isStrict2Manifold) {
      manifoldShells++;
      return `  // Shell ${idx + 1} (2-manifold, ${sh.faces.length} tris)\n  color("${sh.colorHex}") polyhedron(points=[${ptsStr}], faces=[${facesStr}], convexity=6);`;
    } else {
      if (options.allowHullFallback === false) throw new Error(`Shell ${idx + 1} is not a closed orientable solid; convex-hull approximation is disabled`);
      hullFallbackShells++;
      return `  // Shell ${idx + 1} (convex-hull approximation; concavities are lost, ${sh.points.length} verts)\n  color("${sh.colorHex}") hull() polyhedron(points=[${ptsStr}], faces=[${facesStr}], convexity=4);`;
    }
  });

  if (hullFallbackShells) warnings.push(`${hullFallbackShells} shells require convex-hull approximation; verify the exported STL before fabrication.`);
  const commentText = (value: string) => value.replace(/[\r\n\u2028\u2029]/g, ' ');
  const creditComment = options.credit ? `// Credit: ${commentText(options.credit)}\n` : '';
  const scadSource = `// ${commentText(options.title)} — Converted from Three.js Low-Poly GLB to Parametric OpenSCAD
${creditComment}// Original real-world scale: ${spanX.toFixed(2)} × ${spanY.toFixed(2)} × ${spanZ.toFixed(2)} m (${rawTris.length} tris -> ${usableShells.length} shells)
${warnings.map((warning) => `// Conversion note: ${warning}`).join('\n')}
module ${moduleName}(height_mm=${defaultHeightMm}, scale_pct=100, base_pad_h=0, mount_hole_d=0) {
  h_eff = max(0.0001, height_mm) * max(0.1, scale_pct) / 100;
  mesh_scale = h_eff / ${outputHeight};
  pad_h = max(0, base_pad_h);
  hole_r = max(0, mount_hole_d) / 2;
  pad_r = max(4, max(${Math.max(0.12, Math.round(Math.max(aspectX, aspectY) * 540) / 1000)} * h_eff, hole_r + 2.5));
  difference() {
    union() {
      translate([0, 0, pad_h]) scale([mesh_scale, mesh_scale, mesh_scale])
        _${moduleName}_mesh();
      if (pad_h > 0) {
        cylinder(h=pad_h + min(0.4, h_eff * 0.01), r=pad_r, $fn=44);
      }
    }
    if (hole_r > 0) {
      // The optional pad owns its blind mounting hole. Without a pad, intersect the
      // cutter with a downward-shifted copy of the real mesh to preserve local tops
      // on recessed/sloped geometry. Areas thinner than the roof are left uncut.
      mounting_h = pad_h > 0 ? pad_h : h_eff;
      roof_h = min(0.4, mounting_h * 0.2);
      hole_depth = min(max(6, min(h_eff * 0.45, 14)), mounting_h - roof_h);
      if (pad_h > 0) {
        translate([0, 0, -0.1])
          cylinder(h=hole_depth + 0.1, r=hole_r, $fn=28);
      } else {
        intersection() {
          translate([0, 0, -0.1])
            cylinder(h=hole_depth + 0.1, r=hole_r, $fn=28);
          translate([0, 0, -roof_h]) scale([mesh_scale, mesh_scale, mesh_scale])
            _${moduleName}_mesh();
        }
      }
    }
  }
}

module _${moduleName}_mesh() {
  union() {
${shellBlocks.join('\n')}
  }
}
`;

  return {
    moduleName,
    fileName: `${moduleName}.scad`,
    scadSource,
    inputTriangles: rawTris.length,
    emittedTriangles,
    shellCount: usableShells.length,
    manifoldShells,
    hullFallbackShells,
    cappedShells: usableShells.filter((s) => s.capped).length,
    thickenedShells: usableShells.filter((s) => s.thickened).length,
    skippedDecalShells,
    warnings: [...new Set(warnings)],
    weldTolerance,
    originalSizeMeters: {
      x: Math.round(spanX * 1000) / 1000,
      y: Math.round(spanZ * 1000) / 1000,
      z: Math.round(spanY * 1000) / 1000,
    },
    defaultDimsMm: { w: wMm, d: dMm, h: defaultHeightMm },
  };
}
