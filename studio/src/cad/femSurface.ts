import type { FemFace, FemLoad, FemResult } from './femSolver';
import type { Vector3 as Vec } from './femMesh';

export type Quad = [number, number, number, number];
export interface SkinFace {
  nodes: Quad; // increasing global in-plane axes, corners (0,0), (1,0), (1,1), (0,1)
  cell: number;
  axis: number;
  side: number;
}
export interface Surface {
  original: Vec[];
  faces: SkinFace[];
  ends: Map<FemFace, SkinFace[]>;
  bounds: [Vec, Vec];
}

function readVec(data: ArrayLike<number>, idx: number): Vec {
  return [data[3 * idx], data[3 * idx + 1], data[3 * idx + 2]];
}

const IN_PLANE = [[1, 2], [0, 2], [0, 1]] as const;

export function femSurface(result: FemResult | null): Surface {
  const original = result
    ? Array.from({ length: result.nodeCount }, (_, i) => readVec(result.nodePositions, i))
    : Array.from({ length: 8 }, (_, i): Vec => [2.3 * (i & 1), 1.25 * (i >> 1 & 1), 1.05 * (i >> 2)]);
  const cells = result?.elementNodes ?? [0, 1, 2, 3, 4, 5, 6, 7];
  const lo: Vec = [Infinity, Infinity, Infinity], hi: Vec = [-Infinity, -Infinity, -Infinity];
  for (const p of original) for (let i = 0; i < 3; i++) {
    lo[i] = Math.min(lo[i], p[i]);
    hi[i] = Math.max(hi[i], p[i]);
  }
  const faces = new Map<number, SkinFace>();
  for (let start = 0; start < cells.length; start += 8) {
    for (let axis = 0; axis < 3; axis++) for (const side of [-1, 1]) {
      const base = side > 0 ? 1 << axis : 0;
      const [u, v] = IN_PLANE[axis];
      // Both adjacent elements use the same bottom-left node for their shared face.
      const key = 3 * cells[start + base] + axis;
      if (faces.delete(key)) continue;
      const nodes: Quad = [cells[start + base], cells[start + (base | 1 << u)],
        cells[start + (base | 1 << u | 1 << v)], cells[start + (base | 1 << v)]];
      faces.set(key, { nodes, cell: start / 8, axis, side });
    }
  }
  const ends = new Map<FemFace, SkinFace[]>();
  for (const f of faces.values()) {
    const extreme = f.side > 0 ? hi[f.axis] : lo[f.axis];
    if (original[f.nodes[0]][f.axis] !== extreme) continue;
    const name = ('xyz'[f.axis] + (f.side > 0 ? '+' : '-')) as FemFace;
    if (!ends.has(name)) ends.set(name, []);
    ends.get(name)!.push(f);
  }
  return { original, faces: [...faces.values()], ends, bounds: result?.modelBounds ?? [lo, hi] };
}

export function displacedNodes(surface: Surface, result: FemResult | null, multiplier: number): Vec[] {
  if (!result || multiplier === 0) return surface.original;
  return surface.original.map((p, i) => [
    p[0] + multiplier * result.nodeDisplacements[3 * i],
    p[1] + multiplier * result.nodeDisplacements[3 * i + 1],
    p[2] + multiplier * result.nodeDisplacements[3 * i + 2],
  ]);
}

export function centerDisplacement(result: FemResult, cell: number): Vec {
  const value: Vec = [0, 0, 0];
  for (let k = 0; k < 8; k++) {
    const node = result.elementNodes[cell * 8 + k];
    for (let axis = 0; axis < 3; axis++) value[axis] += result.nodeDisplacements[node * 3 + axis] / 8;
  }
  return value;
}

function interpolate(nodes: Vec[], corners: Quad, s: number, t: number): Vec {
  const [a, b, c, d] = corners.map(i => nodes[i]);
  const weights = [(1 - s) * (1 - t), s * (1 - t), s * t, (1 - s) * t];
  return a.map((_, i) => a[i] * weights[0] + b[i] * weights[1] + c[i] * weights[2] + d[i] * weights[3]) as Vec;
}

// Clip each occupied boundary facet in the material coordinates, then interpolate its
// corners on the displaced brick. Open holes receive no painted area or force weight.
export function surfacePatch(surface: Surface, nodes: Vec[], face: FemFace, region?: FemLoad['region']) {
  const [s0, s1, t0, t1] = region ?? [0, 1, 0, 1];
  if (!(0 <= s0 && s0 < s1 && s1 <= 1 && 0 <= t0 && t0 < t1 && t1 <= 1)) return null;
  const group = surface.ends.get(face) ?? [];
  const [min, max] = surface.bounds;
  const polygons: Vec[][] = [];
  const center: Vec = [0, 0, 0];
  let area = 0;
  for (const facet of group) {
    const [u, v] = IN_PLANE[facet.axis];
    const a = surface.original[facet.nodes[0]], c = surface.original[facet.nodes[2]];
    const du = c[u] - a[u], dv = c[v] - a[v];
    const local = (k: number, fraction: number, length: number) =>
      Math.min(1, Math.max(0, (min[k] - a[k] + fraction * (max[k] - min[k])) / length));
    const l = local(u, s0, du), r = local(u, s1, du), b = local(v, t0, dv), t = local(v, t1, dv);
    if (r <= l || t <= b) continue;
    const point = (s: number, v: number) => interpolate(nodes, facet.nodes, s, v);
    const weight = (r - l) * du * (t - b) * dv;
    const mid = point((l + r) / 2, (b + t) / 2);
    for (let k = 0; k < 3; k++) center[k] += mid[k] * weight;
    area += weight;
    if (region) polygons.push([point(l, b), point(r, b), point(r, t), point(l, t)]);
  }
  if (!area) return null;
  return { polygons, center: center.map(x => x / area) as Vec, area };
}
