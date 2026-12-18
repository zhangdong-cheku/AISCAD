import { latticeCoords, meshBricks, type BrickMesh, type SurfacePositions, type Vector3 } from './femMesh';
import {
  hasActiveBodyLoad,
  MAX_FEM_LOADS,
  MAX_FEM_RESOLUTION,
  MAX_FEM_SUPPORTS,
  MIN_FEM_RESOLUTION,
} from './femCase';

export type FemFace = 'x-' | 'x+' | 'y-' | 'y+' | 'z-' | 'z+';
export type FemLoadKind = 'force' | 'pressure' | 'torque' | 'point';
export type FemSupportDof = 'fixed' | 'roller';

export interface FemSupport {
  id?: string;
  label?: string;
  enabled?: boolean;
  kind?: 'face' | 'point';
  face?: FemFace;
  region?: [number, number, number, number];
  point?: Vector3;
  radius?: number;
  dof?: FemSupportDof;
  lockAxes?: [boolean, boolean, boolean];
  projectToExposed?: boolean;
}

export interface FemLoad {
  id?: string;
  label?: string;
  enabled?: boolean;
  kind?: FemLoadKind;
  face: FemFace;
  force: Vector3; // total force on this region, N (used for 'force' and 'point')
  /** Normal pressure in MPa (= N/mm²); positive presses inward (-normal), negative pulls outward (+normal). */
  pressure?: number;
  /** Applied moment / torque vector [Tx, Ty, Tz] in N·m around the loaded region centroid. */
  torqueNm?: Vector3;
  /** [uMin, uMax, vMin, vMax] fractions of the STL bounds. U and V follow the other two global axes in XYZ order. */
  region?: [number, number, number, number];
  /** 3D application point [x, y, z] in CAD mm when `kind === 'point'`. */
  point?: Vector3;
  /** Application radius in mm when `kind === 'point'` (defaults to ~1.6 voxel widths). */
  radius?: number;
  /** Project inward along `face` onto the first exposed solid surface in each column (for stepped brackets). */
  projectToExposed?: boolean;
}

export interface FemBodyLoad {
  /** Acceleration vector [gx, gy, gz] in m/s² along CAD XYZ (e.g. [0, 0, -9.81] for 1G self-weight). */
  gravity?: Vector3;
  /** Rotational centrifugal load around an axis in CAD mm and RPM. */
  centrifugal?: {
    axisOrigin: Vector3;
    axisDir: Vector3;
    rpm: number;
  };
  /** Uniform temperature change deltaT = T - T_ref in °C (K), paired with `thermalExpansion`. */
  deltaTempC?: number;
}

export interface FemInput {
  positions: SurfacePositions;
  fixedFace: FemFace;
  supports?: FemSupport[];
  loadFace?: FemFace;
  force?: Vector3;
  loads?: FemLoad[]; // if omitted, use the legacy whole-face loadFace / force
  bodyLoad?: FemBodyLoad;
  youngModulus: number; // MPa = N/mm²; STL coordinates are interpreted as mm
  poissonRatio: number;
  yieldStrength?: number; // MPa
  density?: number; // g/cm³
  thermalExpansion?: number; // 1/K
  resolution: number;
}

export interface FemResult {
  nodePositions: Float64Array; // original mm, XYZ for each compact node
  nodeDisplacements: Float64Array; // signed XYZ components in mm
  elementNodes: Int32Array; // 8 node ids per cell, XYZ bits of the corner index
  modelBounds: [Vector3, Vector3];
  centers: Float32Array;
  displacements: Float32Array; // element-centre magnitude in mm
  stresses: Float32Array; // element von Mises equivalent stress in MPa
  principalStresses: Float32Array; // first principal (max tensile) stress sigma_1 in MPa
  minPrincipalStresses: Float32Array; // third principal (min/compressive) stress sigma_3 in MPa
  shearStresses: Float32Array; // Tresca max shear stress tau_max in MPa
  safetyFactors: Float32Array; // per-element safety factor sigma_y / sigma_vm (0 if yieldStrength omitted)
  cellSize: Vector3;
  maxDisplacement: number; // peak over all nodes, mm
  maxStress: number; // peak von Mises over elements, MPa
  maxPrincipalStress: number; // peak tensile sigma_1, MPa
  minPrincipalStress: number; // peak compressive sigma_3, MPa
  maxShearStress: number; // peak Tresca shear tau_max, MPa
  yieldStrength?: number; // MPa
  minSafetyFactor?: number; // sigma_y / maxStress
  yieldedElementCount: number;
  strainEnergyMj: number; // total elastic strain energy 0.5 * u^T * f in mJ (N·mm)
  volumeMm3: number; // voxelized solid volume in mm³
  massGrams?: number; // estimated mass in grams when density is provided
  reaction: Vector3;
  reactionMoment: Vector3; // N mm, right hand rule about momentOrigin
  momentOrigin: Vector3; // centroid of the meshed clamp support, mm
  loadResults: { area: number; center: Vector3; resultantForce: Vector3 }[];
  elementCount: number;
  nodeCount: number;
  fixedNodeCount: number;
  loadedNodeCount: number;
  iterations: number;
  relativeResidual: number;
}

const FACE_NORMALS: Record<FemFace, Vector3> = {
  'x-': [-1, 0, 0],
  'x+': [1, 0, 0],
  'y-': [0, -1, 0],
  'y+': [0, 1, 0],
  'z-': [0, 0, -1],
  'z+': [0, 0, 1],
};

// Gradients of the eight trilinear shape functions in physical coordinates.
function gradients(size: Vector3, xi: number, eta: number, zeta: number) {
  const out = new Float64Array(24);
  for (let n = 0; n < 8; n++) {
    const sx = 2 * (n & 1) - 1,
      sy = 2 * ((n >> 1) & 1) - 1,
      sz = 2 * ((n >> 2) & 1) - 1;
    out[3 * n] = (sx * (1 + sy * eta) * (1 + sz * zeta)) / (4 * size[0]);
    out[3 * n + 1] = (sy * (1 + sx * xi) * (1 + sz * zeta)) / (4 * size[1]);
    out[3 * n + 2] = (sz * (1 + sx * xi) * (1 + sy * eta)) / (4 * size[2]);
  }
  return out;
}

function brickStiffness(size: Vector3, lambda: number, mu: number) {
  const local = new Float64Array(8 * 8 * 9);
  const gauss = [-1 / Math.sqrt(3), 1 / Math.sqrt(3)];
  const weight = (size[0] * size[1] * size[2]) / 8;
  for (const xi of gauss) {
    for (const eta of gauss) {
      for (const zeta of gauss) {
        const g = gradients(size, xi, eta, zeta);
        for (let a = 0; a < 8; a++) {
          for (let b = 0; b < 8; b++) {
            let dot = 0;
            for (let i = 0; i < 3; i++) dot += g[a * 3 + i] * g[b * 3 + i];
            for (let i = 0; i < 3; i++) {
              for (let j = 0; j < 3; j++) {
                const kij =
                  lambda * g[a * 3 + i] * g[b * 3 + j] +
                  mu * (g[a * 3 + j] * g[b * 3 + i] + (i === j ? dot : 0));
                local[(8 * a + b) * 9 + 3 * i + j] += kij * weight;
              }
            }
          }
        }
      }
    }
  }
  return local;
}

// Compact sparse rows of 3x3 node blocks. A lattice point has at most 27 neighbours.
function assemble(mesh: BrickMesh, local: Float64Array) {
  const n = mesh.nodeLocations.length,
    [nx, ny, nz] = mesh.counts;
  const rowStart = new Int32Array(n + 1),
    columns: number[] = [];
  const lookup = new Int32Array(n * 27);
  mesh.nodeLocations.forEach((location, node) => {
    rowStart[node] = columns.length;
    const [x, y, z] = latticeCoords(location, nx + 1, ny + 1);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (x + dx < 0 || x + dx > nx || y + dy < 0 || y + dy > ny || z + dz < 0 || z + dz > nz)
            continue;
          const other = mesh.gridNodes[location + dx + (nx + 1) * (dy + (ny + 1) * dz)];
          if (other < 0) continue;
          lookup[node * 27 + 13 + dx + 3 * dy + 9 * dz] = columns.length;
          columns.push(other);
        }
      }
    }
  });
  rowStart[n] = columns.length;
  const values = new Float64Array(columns.length * 9);
  const slotOffset = (corner: number) =>
    (corner & 1) + 3 * ((corner >> 1) & 1) + 9 * (corner >> 2);
  const offsets = Array.from({ length: 8 }, (_, k) => slotOffset(k));
  for (let e = 0; e < mesh.nodes.length; e += 8) {
    for (let a = 0; a < 8; a++) {
      const node = mesh.nodes[e + a];
      for (let b = 0; b < 8; b++) {
        const to = 9 * lookup[node * 27 + 13 + offsets[b] - offsets[a]];
        const from = (a * 8 + b) * 9;
        for (let k = 0; k < 9; k++) values[to + k] += local[from + k];
      }
    }
  }
  const inverseDiagonal = new Float64Array(3 * n);
  for (let i = 0; i < n; i++) {
    const block = 9 * lookup[i * 27 + 13];
    for (let j = 0; j < 3; j++) inverseDiagonal[3 * i + j] = 1 / values[block + j * 4];
  }
  return { rowStart, columns: Int32Array.from(columns), values, inverseDiagonal };
}

type Stiffness = ReturnType<typeof assemble>;
function multiply(
  matrix: Stiffness,
  v: Float64Array,
  out: Float64Array,
  fixedDof?: Uint8Array
) {
  const { rowStart, columns, values } = matrix;
  for (let i = 0; i < rowStart.length - 1; i++) {
    const base = 3 * i;
    const fx = fixedDof ? fixedDof[base] : 0;
    const fy = fixedDof ? fixedDof[base + 1] : 0;
    const fz = fixedDof ? fixedDof[base + 2] : 0;
    let x = 0,
      y = 0,
      z = 0;
    if (!(fx && fy && fz)) {
      for (let b = rowStart[i]; b < rowStart[i + 1]; b++) {
        const j = 3 * columns[b],
          k = 9 * b;
        const vx = v[j],
          vy = v[j + 1],
          vz = v[j + 2];
        if (!fx) x += values[k] * vx + values[k + 1] * vy + values[k + 2] * vz;
        if (!fy) y += values[k + 3] * vx + values[k + 4] * vy + values[k + 5] * vz;
        if (!fz) z += values[k + 6] * vx + values[k + 7] * vy + values[k + 8] * vz;
      }
    }
    out[base] = x;
    out[base + 1] = y;
    out[base + 2] = z;
  }
}

// Integrate the bilinear surface shape functions over each clipped brick face.
function faceWeights(
  mesh: BrickMesh,
  face: FemFace,
  nodePositions: Float64Array,
  region: FemLoad['region'] = [0, 1, 0, 1],
  projectToExposed = false
) {
  const axis = 'xyz'.indexOf(face[0]),
    plus = face[1] === '+';
  const [nx, ny] = mesh.counts,
    stride = [1, nx, nx * ny][axis];
  const [u, v] = [0, 1, 2].filter((a) => a !== axis);
  const uMin = region[0] * mesh.counts[u],
    uMax = region[1] * mesh.counts[u];
  const vMin = region[2] * mesh.counts[v],
    vMax = region[3] * mesh.counts[v];
  const layer = (cell: number) => Math.floor(cell / stride) % mesh.counts[axis];

  let extreme = plus ? -Infinity : Infinity;
  let columnExtremes: Int32Array | null = null;
  const nuCount = mesh.counts[u];
  if (projectToExposed) {
    columnExtremes = new Int32Array(nuCount * mesh.counts[v]).fill(plus ? -1 : 1e9);
    for (const cell of mesh.cells) {
      const coord = latticeCoords(cell, nx, ny);
      const col = coord[u] + nuCount * coord[v];
      columnExtremes[col] = plus
        ? Math.max(columnExtremes[col], coord[axis])
        : Math.min(columnExtremes[col], coord[axis]);
    }
  } else {
    for (const cell of mesh.cells) {
      extreme = plus ? Math.max(extreme, layer(cell)) : Math.min(extreme, layer(cell));
    }
  }

  const weights = new Float64Array(mesh.nodeLocations.length);
  let area = 0;
  mesh.cells.forEach((cell, e) => {
    const coord = latticeCoords(cell, nx, ny);
    const targetLayer = columnExtremes
      ? columnExtremes[coord[u] + nuCount * coord[v]]
      : extreme;
    if (coord[axis] !== targetLayer) return;
    const u0 = Math.max(0, uMin - coord[u]),
      u1 = Math.min(1, uMax - coord[u]);
    const v0 = Math.max(0, vMin - coord[v]),
      v1 = Math.min(1, vMax - coord[v]);
    if (u1 <= u0 || v1 <= v0) return;
    const facetArea = (u1 - u0) * mesh.size[u] * (v1 - v0) * mesh.size[v];
    const midU = (u0 + u1) / 2,
      midV = (v0 + v1) / 2;
    area += facetArea;
    for (let k = 0; k < 8; k++) {
      if (((k >> axis) & 1) !== Number(plus)) continue;
      const shape = ((k >> u) & 1 ? midU : 1 - midU) * ((k >> v) & 1 ? midV : 1 - midV);
      weights[mesh.nodes[8 * e + k]] += facetArea * shape;
    }
  });
  if (!Number.isFinite(area)) throw Error('端面面积超出数值范围，请检查模型单位和尺寸。');
  const center: Vector3 = [0, 0, 0];
  if (area > 0) {
    weights.forEach((weight, node) => {
      if (!weight) return;
      for (let k = 0; k < 3; k++) {
        center[k] += (weight / area) * (nodePositions[3 * node + k] - mesh.origin[k]);
      }
    });
    for (let k = 0; k < 3; k++) center[k] += mesh.origin[k];
  }
  return { weights, area, center };
}

function boundaryNodeFlags(mesh: BrickMesh): Uint8Array {
  const faceSet = new Set<number>();
  const inPlane = [
    [1, 2],
    [0, 2],
    [0, 1],
  ] as const;
  const cells = mesh.nodes;
  for (let start = 0; start < cells.length; start += 8) {
    for (let axis = 0; axis < 3; axis++) {
      for (const side of [-1, 1]) {
        const base = side > 0 ? 1 << axis : 0;
        const key = 3 * cells[start + base] + axis;
        if (!faceSet.delete(key)) faceSet.add(key);
      }
    }
  }
  const skin = new Uint8Array(mesh.nodeLocations.length);
  for (let start = 0; start < cells.length; start += 8) {
    for (let axis = 0; axis < 3; axis++) {
      const [u, v] = inPlane[axis];
      for (const side of [-1, 1]) {
        const base = side > 0 ? 1 << axis : 0;
        const key = 3 * cells[start + base] + axis;
        if (!faceSet.has(key)) continue;
        skin[cells[start + base]] = 1;
        skin[cells[start + (base | (1 << u))]] = 1;
        skin[cells[start + (base | (1 << u) | (1 << v))]] = 1;
        skin[cells[start + (base | (1 << v))]] = 1;
      }
    }
  }
  return skin;
}

function pointWeights(
  mesh: BrickMesh,
  nodePositions: Float64Array,
  skinNodes: Uint8Array,
  point: Vector3,
  radius?: number
) {
  const maxStep = Math.max(...mesh.size);
  const effRadius = radius && radius > 0 ? Math.max(radius, 0.75 * maxStep) : Math.max(1.6 * maxStep, 2.5);
  const n = mesh.nodeLocations.length;
  const dists = new Float64Array(n);
  let minDist = Infinity;
  for (let i = 0; i < n; i++) {
    const dx = nodePositions[3 * i] - point[0];
    const dy = nodePositions[3 * i + 1] - point[1];
    const dz = nodePositions[3 * i + 2] - point[2];
    const d = Math.hypot(dx, dy, dz);
    dists[i] = d;
    if (skinNodes[i] && d < minDist) minDist = d;
  }
  if (!Number.isFinite(minDist)) {
    for (let i = 0; i < n; i++) minDist = Math.min(minDist, dists[i]);
  }
  const cutoff = Math.max(effRadius, minDist + 0.85 * maxStep);
  const weights = new Float64Array(n);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    if (skinNodes[i] && dists[i] <= cutoff) {
      const w = Math.max(0.08, 1 - dists[i] / (cutoff * 1.08));
      weights[i] = w;
      sum += w;
    }
  }
  if (sum <= 0) {
    for (let i = 0; i < n; i++) {
      if (dists[i] <= cutoff) {
        const w = Math.max(0.08, 1 - dists[i] / (cutoff * 1.08));
        weights[i] = w;
        sum += w;
      }
    }
  }
  const approxArea = Math.PI * effRadius * effRadius;
  const center: Vector3 = [0, 0, 0];
  if (sum > 0) {
    for (let i = 0; i < n; i++) {
      if (!weights[i]) continue;
      weights[i] = (weights[i] / sum) * approxArea;
      for (let k = 0; k < 3; k++) {
        center[k] += (weights[i] / approxArea) * nodePositions[3 * i + k];
      }
    }
  }
  return { weights, area: sum > 0 ? approxArea : 0, center };
}

/** Solve 3x3 symmetric linear system J * omega = M with Tikhonov regularization for moment distribution. */
function solve3x3MomentOmega(J: Float64Array, M: Vector3): Vector3 {
  const trace = J[0] + J[4] + J[8];
  if (!(trace > 1e-18)) throw Error('施矩区域的转动惯量过小，请扩大作用区域或提高网格精度。');
  const reg = 1e-12 * trace;
  const a00 = J[0] + reg,
    a01 = J[1],
    a02 = J[2];
  const a10 = J[3],
    a11 = J[4] + reg,
    a12 = J[5];
  const a20 = J[6],
    a21 = J[7],
    a22 = J[8] + reg;

  const c00 = a11 * a22 - a12 * a21;
  const c01 = -(a10 * a22 - a12 * a20);
  const c02 = a10 * a21 - a11 * a20;
  const c11 = a00 * a22 - a02 * a20;
  const c12 = -(a00 * a21 - a01 * a20);
  const c22 = a00 * a11 - a01 * a10;

  const det = a00 * c00 + a01 * c01 + a02 * c02;
  if (Math.abs(det) < 1e-24 * trace ** 3) {
    throw Error('施矩区域的节点共线，无法形成有效力偶矩，请扩大施矩区域。');
  }
  return [
    (c00 * M[0] + c01 * M[1] + c02 * M[2]) / det,
    (c01 * M[0] + c11 * M[1] + c12 * M[2]) / det,
    (c02 * M[0] + c12 * M[1] + c22 * M[2]) / det,
  ];
}

function conjugateGradients(
  matrix: Stiffness,
  load: Float64Array,
  fixedDof: Uint8Array,
  positions: Float64Array,
  origin: Vector3
) {
  const n = load.length,
    u = new Float64Array(n),
    r = load.slice();
  const p = new Float64Array(n),
    ap = new Float64Array(n),
    z = new Float64Array(n);
  let rho = 0,
    forceSquared = 0;
  for (let i = 0; i < n; i++) {
    if (fixedDof[i]) r[i] = 0;
    p[i] = r[i] * matrix.inverseDiagonal[i];
    rho += r[i] * p[i];
    forceSquared += r[i] * r[i];
  }
  if (!Number.isFinite(forceSquared) || (forceSquared === 0 && r.some((value) => value !== 0))) {
    throw Error('有效载荷超出数值范围，请检查各力分量和单位。');
  }
  let iterations = 0;
  const limit = Math.min(6000, Math.max(300, n));
  while (forceSquared > 0 && iterations < limit) {
    iterations++;
    multiply(matrix, p, ap, fixedDof);
    let curvature = 0;
    for (let i = 0; i < n; i++) curvature += p[i] * ap[i];
    if (!(curvature > 0) || !Number.isFinite(curvature)) break;
    const alpha = rho / curvature;
    let normSquared = 0,
      nextRho = 0;
    for (let i = 0; i < n; i++) {
      u[i] += alpha * p[i];
      r[i] -= alpha * ap[i];
      normSquared += r[i] * r[i];
      z[i] = fixedDof[i] ? 0 : matrix.inverseDiagonal[i] * r[i];
      nextRho += r[i] * z[i];
    }
    if (normSquared <= 1e-14 * forceSquared) break;
    const beta = nextRho / rho;
    for (let i = 0; i < n; i++) p[i] = z[i] + beta * p[i];
    rho = nextRho;
  }
  // Re-evaluate actual free-DOF residual and constrained reactions using the original K and f.
  multiply(matrix, u, ap);
  let errorSquared = 0;
  const reaction: Vector3 = [0, 0, 0];
  const reactionMoment: Vector3 = [0, 0, 0];
  const nodeCount = n / 3;
  for (let node = 0; node < nodeCount; node++) {
    const i = 3 * node;
    const dfx = ap[i] - load[i];
    const dfy = ap[i + 1] - load[i + 1];
    const dfz = ap[i + 2] - load[i + 2];
    const rx = fixedDof[i] ? dfx : 0;
    const ry = fixedDof[i + 1] ? dfy : 0;
    const rz = fixedDof[i + 2] ? dfz : 0;
    if (fixedDof[i] || fixedDof[i + 1] || fixedDof[i + 2]) {
      reaction[0] += rx;
      reaction[1] += ry;
      reaction[2] += rz;
      const x = positions[i] - origin[0],
        y = positions[i + 1] - origin[1],
        zPos = positions[i + 2] - origin[2];
      reactionMoment[0] += y * rz - zPos * ry;
      reactionMoment[1] += zPos * rx - x * rz;
      reactionMoment[2] += x * ry - y * rx;
    }
    if (!fixedDof[i]) errorSquared += dfx * dfx;
    if (!fixedDof[i + 1]) errorSquared += dfy * dfy;
    if (!fixedDof[i + 2]) errorSquared += dfz * dfz;
  }
  const relativeResidual = forceSquared > 0 ? Math.sqrt(errorSquared / forceSquared) : 0;
  if (
    !(relativeResidual < 1e-6) ||
    !reaction.every(Number.isFinite) ||
    !reactionMoment.every(Number.isFinite)
  ) {
    throw Error(
      '当前网格的静力求解未收敛，请检查约束是否消除了全部刚体移动/转动自由度（如滑动支承需配合其他方向限位），或调整网格精度。'
    );
  }
  return { u, reaction, reactionMoment, iterations, relativeResidual };
}

/** Closed-form principal eigenvalues sigma_1 >= sigma_2 >= sigma_3 of symmetric 3x3 stress tensor. */
function principalStressValues(
  sxx: number,
  syy: number,
  szz: number,
  sxy: number,
  syz: number,
  szx: number
): [number, number, number] {
  const q = (sxx + syy + szz) / 3;
  const dxx = sxx - q,
    dyy = syy - q,
    dzz = szz - q;
  const p2 = dxx * dxx + dyy * dyy + dzz * dzz + 2 * (sxy * sxy + syz * syz + szx * szx);
  if (p2 <= 1e-28) return [q, q, q];
  const p = Math.sqrt(p2 / 6);
  const bxx = dxx / p,
    byy = dyy / p,
    bzz = dzz / p;
  const bxy = sxy / p,
    byz = syz / p,
    bzx = szx / p;
  const detB =
    bxx * (byy * bzz - byz * byz) -
    bxy * (bxy * bzz - byz * bzx) +
    bzx * (bxy * byz - byy * bzx);
  const r = Math.max(-1, Math.min(1, detB * 0.5));
  const phi = Math.acos(r) / 3;
  const s1 = q + 2 * p * Math.cos(phi);
  const s3 = q + 2 * p * Math.cos(phi + (2 * Math.PI) / 3);
  const s2 = 3 * q - s1 - s3;
  return [s1, s2, s3];
}

function elementResults(
  mesh: BrickMesh,
  u: Float64Array,
  load: Float64Array,
  lambda: number,
  mu: number,
  thermalBeta: number,
  yieldStrength?: number
) {
  const gauss = [-1 / Math.sqrt(3), 1 / Math.sqrt(3)];
  const gaussGrads: Float64Array[] = [];
  for (const xi of gauss) {
    for (const eta of gauss) {
      for (const zeta of gauss) {
        gaussGrads.push(gradients(mesh.size, xi, eta, zeta));
      }
    }
  }
  const centerGrad = gradients(mesh.size, 0, 0, 0);

  const cellCount = mesh.cells.length;
  const stresses = new Float32Array(cellCount);
  const displacements = new Float32Array(cellCount);
  const principalStresses = new Float32Array(cellCount);
  const minPrincipalStresses = new Float32Array(cellCount);
  const shearStresses = new Float32Array(cellCount);
  const safetyFactors = new Float32Array(cellCount);

  const du = new Float64Array(9);
  let maxDisplacement = 0,
    maxStress = 0,
    maxPrincipalStress = -Infinity,
    minPrincipalStress = Infinity,
    maxShearStress = 0,
    yieldedElementCount = 0;

  for (let i = 0; i < u.length; i += 3) {
    maxDisplacement = Math.max(maxDisplacement, Math.hypot(u[i], u[i + 1], u[i + 2]));
  }

  let strainEnergyMj = 0;
  for (let i = 0; i < u.length; i++) {
    strainEnergyMj += 0.5 * u[i] * load[i];
  }

  const evalTensor = (g: Float64Array, e: number) => {
    du.fill(0);
    for (let k = 0; k < 8; k++) {
      const base = 3 * mesh.nodes[8 * e + k];
      const gk = 3 * k;
      const ux = u[base],
        uy = u[base + 1],
        uz = u[base + 2];
      du[0] += ux * g[gk];
      du[1] += ux * g[gk + 1];
      du[2] += ux * g[gk + 2];
      du[3] += uy * g[gk];
      du[4] += uy * g[gk + 1];
      du[5] += uy * g[gk + 2];
      du[6] += uz * g[gk];
      du[7] += uz * g[gk + 1];
      du[8] += uz * g[gk + 2];
    }
    const tr = du[0] + du[4] + du[8];
    const hydro = lambda * tr - thermalBeta;
    const sxx = hydro + 2 * mu * du[0];
    const syy = hydro + 2 * mu * du[4];
    const szz = hydro + 2 * mu * du[8];
    const sxy = mu * (du[1] + du[3]);
    const syz = mu * (du[5] + du[7]);
    const szx = mu * (du[2] + du[6]);
    const vm = Math.sqrt(
      ((sxx - syy) ** 2 + (syy - szz) ** 2 + (szz - sxx) ** 2) * 0.5 +
        3 * (sxy ** 2 + syz ** 2 + szx ** 2)
    );
    return { sxx, syy, szz, sxy, syz, szx, vm };
  };

  for (let e = 0; e < cellCount; e++) {
    let cx = 0,
      cy = 0,
      cz = 0;
    for (let k = 0; k < 8; k++) {
      const base = 3 * mesh.nodes[8 * e + k];
      cx += u[base] * 0.125;
      cy += u[base + 1] * 0.125;
      cz += u[base + 2] * 0.125;
    }

    // Evaluate L2 RMS von Mises across the 8 Gauss points to capture bending/torsion accurately
    // even across single-layer thin walls, while matching exact uniform stress states.
    let vmSqSum = 0;
    let peakG = evalTensor(centerGrad, e);
    for (const g of gaussGrads) {
      const st = evalTensor(g, e);
      vmSqSum += st.vm * st.vm;
      if (st.vm > peakG.vm) peakG = st;
    }
    const vmRms = Math.sqrt(vmSqSum / gaussGrads.length);
    const [s1, , s3] = principalStressValues(
      peakG.sxx,
      peakG.syy,
      peakG.szz,
      peakG.sxy,
      peakG.syz,
      peakG.szx
    );
    const tauMax = 0.5 * Math.max(0, s1 - s3);

    stresses[e] = vmRms;
    displacements[e] = Math.hypot(cx, cy, cz);
    principalStresses[e] = s1;
    minPrincipalStresses[e] = s3;
    shearStresses[e] = tauMax;

    if (yieldStrength && yieldStrength > 0) {
      const sf = vmRms > 1e-9 ? Math.min(999, yieldStrength / vmRms) : 999;
      safetyFactors[e] = sf;
      if (vmRms > yieldStrength) yieldedElementCount++;
    }

    maxStress = Math.max(maxStress, vmRms);
    maxPrincipalStress = Math.max(maxPrincipalStress, s1);
    minPrincipalStress = Math.min(minPrincipalStress, s3);
    maxShearStress = Math.max(maxShearStress, tauMax);

    if (
      !Number.isFinite(stresses[e]) ||
      !Number.isFinite(displacements[e]) ||
      !Number.isFinite(s1)
    ) {
      throw Error('计算结果超出数值范围，请检查尺寸、力和材料单位。');
    }
  }

  if (!Number.isFinite(maxPrincipalStress)) maxPrincipalStress = 0;
  if (!Number.isFinite(minPrincipalStress)) minPrincipalStress = 0;

  const minSafetyFactor =
    yieldStrength && yieldStrength > 0
      ? maxStress > 1e-9
        ? yieldStrength / maxStress
        : 999
      : undefined;

  return {
    stresses,
    displacements,
    principalStresses,
    minPrincipalStresses,
    shearStresses,
    safetyFactors,
    maxStress,
    maxDisplacement,
    maxPrincipalStress,
    minPrincipalStress,
    maxShearStress,
    minSafetyFactor,
    yieldedElementCount,
    strainEnergyMj: Math.max(0, strainEnergyMj),
  };
}

export function solveFem(input: FemInput): FemResult {
  const {
    fixedFace,
    youngModulus: E,
    poissonRatio: nu,
    resolution,
    yieldStrength,
    density,
    thermalExpansion,
    bodyLoad,
  } = input;

  const activeSupports: FemSupport[] =
    input.supports && input.supports.length > 0
      ? input.supports.filter((s) => s.enabled !== false)
      : [{ kind: 'face', face: fixedFace, dof: 'fixed' }];

  if (!activeSupports.length || activeSupports.length > MAX_FEM_SUPPORTS) {
    throw Error(`请设置 1 至 ${MAX_FEM_SUPPORTS} 处有效约束支座。`);
  }
  for (const [idx, sup] of activeSupports.entries()) {
    const label = sup.label || `约束 ${idx + 1}`;
    if (sup.kind === 'point') {
      if (!Array.isArray(sup.point) || sup.point.length !== 3 || !sup.point.every(Number.isFinite)) {
        throw Error(`${label}：请指定有效的三维约束坐标 (mm)。`);
      }
    } else if (!sup.face || !/^[xyz][+-]$/.test(sup.face)) {
      throw Error(`${label}：请选择有效的固定/支承端面。`);
    }
    if (sup.region !== undefined) {
      const r = sup.region;
      if (
        !Array.isArray(r) ||
        r.length !== 4 ||
        !r.every(Number.isFinite) ||
        !(0 <= r[0] && r[0] < r[1] && r[1] <= 1 && 0 <= r[2] && r[2] < r[3] && r[3] <= 1)
      ) {
        throw Error(`${label}：支承端面区域须在 0% 至 100% 内，且起点小于终点。`);
      }
    }
  }

  const rawLoads =
    input.loads === undefined && input.loadFace && input.force
      ? [{ face: input.loadFace, force: input.force, region: undefined }]
      : (input.loads ?? []);
  const activeLoads = rawLoads.filter((l) => l.enabled !== false);
  const activeBody = hasActiveBodyLoad(bodyLoad);

  if ((activeLoads.length < 1 && !activeBody) || rawLoads.length > MAX_FEM_LOADS) {
    throw Error(`请至少启用 1 组外部载荷或体积载荷（最多 ${MAX_FEM_LOADS} 组载荷）。`);
  }

  const singleFullFixed =
    activeSupports.length === 1 &&
    activeSupports[0].kind !== 'point' &&
    !activeSupports[0].region &&
    (activeSupports[0].dof ?? 'fixed') === 'fixed'
      ? activeSupports[0].face
      : undefined;

  for (const [index, spec] of activeLoads.entries()) {
    const label = spec.label || `载荷 ${index + 1}`;
    const kind: FemLoadKind = spec.kind ?? (spec.point ? 'point' : 'force');
    if (kind !== 'point') {
      if (!spec || !/^[xyz][+-]$/.test(spec.face)) {
        throw Error(`${label}：请选择有效的受力端面。`);
      }
      if (singleFullFixed && spec.face === singleFullFixed && !spec.projectToExposed) {
        throw Error(`${label}：请选择与全固定端面不同的受力端面。`);
      }
    }
    if (kind === 'force' || kind === 'point') {
      if (
        !Array.isArray(spec.force) ||
        spec.force.length !== 3 ||
        !spec.force.every(Number.isFinite) ||
        !spec.force.some((value) => value !== 0) ||
        !Number.isFinite(Math.hypot(...spec.force))
      ) {
        throw Error(`${label}：请至少输入一个非零的有限力分量（N）。`);
      }
      if (kind === 'point') {
        if (!Array.isArray(spec.point) || spec.point.length !== 3 || !spec.point.every(Number.isFinite)) {
          throw Error(`${label}：请指定有效的三维施力点坐标（mm）。`);
        }
      }
    } else if (kind === 'pressure') {
      if (typeof spec.pressure !== 'number' || !Number.isFinite(spec.pressure) || spec.pressure === 0) {
        throw Error(`${label}：请输入非零的有限压强值（MPa）。`);
      }
    } else if (kind === 'torque') {
      if (
        !Array.isArray(spec.torqueNm) ||
        spec.torqueNm.length !== 3 ||
        !spec.torqueNm.every(Number.isFinite) ||
        !spec.torqueNm.some((v) => v !== 0)
      ) {
        throw Error(`${label}：请输入至少一个非零的扭矩分量（N·m）。`);
      }
    }
    const rect = spec.region;
    if (
      rect !== undefined &&
      (!Array.isArray(rect) ||
        rect.length !== 4 ||
        !rect.every(Number.isFinite) ||
        !(0 <= rect[0] && rect[0] < rect[1] && rect[1] <= 1 && 0 <= rect[2] && rect[2] < rect[3] && rect[3] <= 1))
    ) {
      throw Error(`${label}：端面区域两轴范围须在 0% 至 100% 内，且起点小于终点。`);
    }
  }

  if (!(E > 0) || !Number.isFinite(E) || !Number.isFinite(nu) || !(nu > -1 && nu < 0.5)) {
    throw Error('杨氏模量须为有限正数，泊松比须在 −1 和 0.5 之间。');
  }
  if (
    !Number.isInteger(resolution) ||
    resolution < MIN_FEM_RESOLUTION ||
    resolution > MAX_FEM_RESOLUTION
  ) {
    throw Error(`网格精度须为 ${MIN_FEM_RESOLUTION} 至 ${MAX_FEM_RESOLUTION} 之间的整数。`);
  }

  const mesh = meshBricks(input.positions, resolution);
  const nodeCount = mesh.nodeLocations.length;
  const nodePositions = new Float64Array(3 * nodeCount);
  mesh.nodeLocations.forEach((index, node) => {
    const location = latticeCoords(index, mesh.counts[0] + 1, mesh.counts[1] + 1);
    for (let k = 0; k < 3; k++) {
      nodePositions[3 * node + k] = mesh.origin[k] + location[k] * mesh.size[k];
    }
  });

  const mu = E / (2 * (1 + nu)),
    lambda = (E * nu) / ((1 + nu) * (1 - 2 * nu));
  const skinNodes = boundaryNodeFlags(mesh);

  const fixedDof = new Uint8Array(3 * nodeCount);
  const fixedNodeMask = new Uint8Array(nodeCount);
  let totalSupportArea = 0;
  const momentOrigin: Vector3 = [0, 0, 0];

  for (const [idx, sup] of activeSupports.entries()) {
    const label = sup.label || `约束 ${idx + 1}`;
    const patch =
      sup.kind === 'point' && sup.point
        ? pointWeights(mesh, nodePositions, skinNodes, sup.point, sup.radius)
        : faceWeights(mesh, sup.face!, nodePositions, sup.region, sup.projectToExposed);
    if (!(patch.area > 0)) {
      throw Error(`${label}：支承区域未覆盖实体网格节点，请调整区域范围或提高网格精度。`);
    }
    const faceAxis = sup.face ? 'xyz'.indexOf(sup.face[0]) : -1;
    const axes: [boolean, boolean, boolean] = sup.lockAxes
      ? sup.lockAxes
      : sup.dof === 'roller' && faceAxis >= 0
        ? [faceAxis === 0, faceAxis === 1, faceAxis === 2]
        : [true, true, true];

    patch.weights.forEach((w, node) => {
      if (w <= 0) return;
      fixedNodeMask[node] = 1;
      if (axes[0]) fixedDof[3 * node] = 1;
      if (axes[1]) fixedDof[3 * node + 1] = 1;
      if (axes[2]) fixedDof[3 * node + 2] = 1;
    });
    for (let k = 0; k < 3; k++) momentOrigin[k] += patch.center[k] * patch.area;
    totalSupportArea += patch.area;
  }
  if (totalSupportArea > 0) {
    for (let k = 0; k < 3; k++) momentOrigin[k] /= totalSupportArea;
  }

  for (let axis = 0; axis < 3; axis++) {
    let hasAxisLock = false;
    for (let node = 0; node < nodeCount; node++) {
      if (fixedDof[3 * node + axis]) {
        hasAxisLock = true;
        break;
      }
    }
    if (!hasAxisLock) {
      throw Error(
        `当前约束在 ${'XYZ'[axis]} 方向没有任何位移限制，存在刚体漂移自由度。请添加固定约束或该方向的滑动限位。`
      );
    }
  }

  const load = new Float64Array(3 * nodeCount);
  const loaded = new Uint8Array(nodeCount);
  const loadResults = activeLoads.map((spec, index) => {
    const label = spec.label || `载荷 ${index + 1}`;
    const kind: FemLoadKind = spec.kind ?? (spec.point ? 'point' : 'force');
    const patch =
      kind === 'point' && spec.point
        ? pointWeights(mesh, nodePositions, skinNodes, spec.point, spec.radius)
        : faceWeights(mesh, spec.face, nodePositions, spec.region, spec.projectToExposed);
    const { weights, area, center } = patch;
    if (!(area > 0)) {
      throw Error(`${label}：施力区域未覆盖实体网格，请调整范围或提高网格精度。`);
    }

    const resultantForce: Vector3 = [0, 0, 0];

    if (kind === 'force' || kind === 'point') {
      weights.forEach((weight, node) => {
        if (weight === 0) return;
        loaded[node] = 1;
        for (let k = 0; k < 3; k++) {
          const fk = (weight / area) * spec.force[k];
          load[3 * node + k] += fk;
          resultantForce[k] += fk;
        }
      });
    } else if (kind === 'pressure') {
      const normal = FACE_NORMALS[spec.face];
      const pMpa = spec.pressure!;
      // Positive pressure pushes inward along -normal (MPa * mm² = N).
      weights.forEach((weight, node) => {
        if (weight === 0) return;
        loaded[node] = 1;
        for (let k = 0; k < 3; k++) {
          const fk = -pMpa * weight * normal[k];
          load[3 * node + k] += fk;
          resultantForce[k] += fk;
        }
      });
    } else if (kind === 'torque') {
      const momentNmm: Vector3 = [
        spec.torqueNm![0] * 1000,
        spec.torqueNm![1] * 1000,
        spec.torqueNm![2] * 1000,
      ];
      const J = new Float64Array(9);
      weights.forEach((w, node) => {
        if (w === 0) return;
        const dx = nodePositions[3 * node] - center[0];
        const dy = nodePositions[3 * node + 1] - center[1];
        const dz = nodePositions[3 * node + 2] - center[2];
        const r2 = dx * dx + dy * dy + dz * dz;
        J[0] += w * (r2 - dx * dx);
        J[1] -= w * dx * dy;
        J[2] -= w * dx * dz;
        J[3] -= w * dy * dx;
        J[4] += w * (r2 - dy * dy);
        J[5] -= w * dy * dz;
        J[6] -= w * dz * dx;
        J[7] -= w * dz * dy;
        J[8] += w * (r2 - dz * dz);
      });
      const omega = solve3x3MomentOmega(J, momentNmm);
      weights.forEach((w, node) => {
        if (w === 0) return;
        loaded[node] = 1;
        const dx = nodePositions[3 * node] - center[0];
        const dy = nodePositions[3 * node + 1] - center[1];
        const dz = nodePositions[3 * node + 2] - center[2];
        // f_i = w_i * (omega x d_i)
        load[3 * node] += w * (omega[1] * dz - omega[2] * dy);
        load[3 * node + 1] += w * (omega[2] * dx - omega[0] * dz);
        load[3 * node + 2] += w * (omega[0] * dy - omega[1] * dx);
      });
    }

    return { area, center, resultantForce };
  });

  const cellVolumeMm3 = mesh.size[0] * mesh.size[1] * mesh.size[2];
  const volumeMm3 = mesh.cells.length * cellVolumeMm3;
  const effDensityGcm3 = density && density > 0 ? density : undefined;
  const massGrams = effDensityGcm3 ? effDensityGcm3 * 1e-3 * volumeMm3 : undefined;

  let thermalBeta = 0;
  if (bodyLoad) {
    const rhoKgMm3 = (effDensityGcm3 ?? 2.7) * 1e-6;
    const nodeLumpedMassKg = (rhoKgMm3 * cellVolumeMm3) / 8;

    if (bodyLoad.gravity && bodyLoad.gravity.some((g) => g !== 0)) {
      const [gx, gy, gz] = bodyLoad.gravity;
      for (let e = 0; e < mesh.cells.length; e++) {
        for (let k = 0; k < 8; k++) {
          const node = mesh.nodes[8 * e + k];
          loaded[node] = 1;
          load[3 * node] += nodeLumpedMassKg * gx;
          load[3 * node + 1] += nodeLumpedMassKg * gy;
          load[3 * node + 2] += nodeLumpedMassKg * gz;
        }
      }
    }

    if (bodyLoad.centrifugal && bodyLoad.centrifugal.rpm !== 0) {
      const { axisOrigin, axisDir, rpm } = bodyLoad.centrifugal;
      const axisNorm = Math.hypot(...axisDir);
      if (axisNorm < 1e-9) throw Error('离心旋转轴方向向量不能为零。');
      const ax = axisDir[0] / axisNorm,
        ay = axisDir[1] / axisNorm,
        az = axisDir[2] / axisNorm;
      const omegaRadS = (rpm * 2 * Math.PI) / 60;
      const omega2MmToM = omegaRadS * omegaRadS * 1e-3;
      for (let e = 0; e < mesh.cells.length; e++) {
        for (let k = 0; k < 8; k++) {
          const node = mesh.nodes[8 * e + k];
          loaded[node] = 1;
          const dx = nodePositions[3 * node] - axisOrigin[0];
          const dy = nodePositions[3 * node + 1] - axisOrigin[1];
          const dz = nodePositions[3 * node + 2] - axisOrigin[2];
          const proj = dx * ax + dy * ay + dz * az;
          const rx = dx - proj * ax;
          const ry = dy - proj * ay;
          const rz = dz - proj * az;
          const factor = nodeLumpedMassKg * omega2MmToM;
          load[3 * node] += factor * rx;
          load[3 * node + 1] += factor * ry;
          load[3 * node + 2] += factor * rz;
        }
      }
    }

    if (bodyLoad.deltaTempC && bodyLoad.deltaTempC !== 0) {
      const alpha = thermalExpansion && thermalExpansion !== 0 ? thermalExpansion : 2.3e-5;
      thermalBeta = (3 * lambda + 2 * mu) * alpha * bodyLoad.deltaTempC;
      const axArea = (mesh.size[1] * mesh.size[2]) / 4;
      const ayArea = (mesh.size[0] * mesh.size[2]) / 4;
      const azArea = (mesh.size[0] * mesh.size[1]) / 4;
      for (let e = 0; e < mesh.cells.length; e++) {
        for (let k = 0; k < 8; k++) {
          const node = mesh.nodes[8 * e + k];
          loaded[node] = 1;
          const sx = 2 * (k & 1) - 1;
          const sy = 2 * ((k >> 1) & 1) - 1;
          const sz = 2 * ((k >> 2) & 1) - 1;
          load[3 * node] += thermalBeta * sx * axArea;
          load[3 * node + 1] += thermalBeta * sy * ayArea;
          load[3 * node + 2] += thermalBeta * sz * azArea;
        }
      }
    }
  }

  let hasFreeLoad = false;
  for (let i = 0; i < load.length; i++) {
    if (!fixedDof[i] && Math.abs(load[i]) > 1e-18) {
      hasFreeLoad = true;
      break;
    }
  }
  if (!hasFreeLoad) {
    throw Error('所有受载自由度均已被约束锁死，请调整施力位置使其作用于非固定区域。');
  }

  const matrix = assemble(mesh, brickStiffness(mesh.size, lambda, mu));
  const { u, reaction, reactionMoment, iterations, relativeResidual } = conjugateGradients(
    matrix,
    load,
    fixedDof,
    nodePositions,
    momentOrigin
  );
  const upper = mesh.origin.map((x, k) => x + mesh.size[k] * mesh.counts[k]) as Vector3;
  const elemRes = elementResults(mesh, u, load, lambda, mu, thermalBeta, yieldStrength);

  return {
    ...elemRes,
    ...(yieldStrength && yieldStrength > 0 ? { yieldStrength } : {}),
    volumeMm3,
    ...(massGrams !== undefined ? { massGrams } : {}),
    reaction,
    reactionMoment,
    momentOrigin,
    loadResults,
    iterations,
    relativeResidual,
    nodePositions,
    nodeDisplacements: u,
    elementNodes: mesh.nodes,
    modelBounds: [mesh.origin, upper],
    centers: mesh.centers,
    cellSize: mesh.size,
    nodeCount,
    elementCount: mesh.cells.length,
    fixedNodeCount: fixedNodeMask.reduce((a, b) => a + b, 0),
    loadedNodeCount: loaded.reduce((a, b) => a + b, 0),
  };
}
