export type Vector3 = [number, number, number];
export type SurfacePositions = Float32Array | number[];

export interface BrickMesh {
  origin: Vector3;
  size: Vector3;
  counts: Vector3;
  centers: Float32Array;
  cells: number[];
  nodes: Int32Array; // eight node ids per brick, corner bits are X, Y, Z
  gridNodes: Int32Array; // compact id at each lattice point, -1 outside
  nodeLocations: number[]; // lattice index of each compact id
}

function projectedHit(p: SurfacePositions, i: number, y: number, z: number): number | undefined {
  const ay = p[i + 1], az = p[i + 2];
  let b = i + 3, c = i + 6;
  let area = (p[b + 1] - ay) * (p[c + 2] - az) - (p[b + 2] - az) * (p[c + 1] - ay);
  if (area === 0) return;
  if (area < 0) { [b, c] = [c, b]; area = -area; }
  const by = p[b + 1], bz = p[b + 2], cy = p[c + 1], cz = p[c + 2];
  const wa = (cy - by) * (z - bz) - (cz - bz) * (y - by);
  const wb = (ay - cy) * (z - cz) - (az - cz) * (y - cy);
  const wc = (by - ay) * (z - az) - (bz - az) * (y - ay);
  // Half-open triangle edges give shared edges exactly one owner.
  if (!insideEdge(wa, cy - by, cz - bz) || !insideEdge(wb, ay - cy, az - cz)
      || !insideEdge(wc, by - ay, bz - az)) return;
  return p[i] + (wb * (p[b] - p[i]) + wc * (p[c] - p[i])) / area;
}

function insideEdge(value: number, dy: number, dz: number) {
  return value > 0 || (value === 0 && (dz > 0 || (dz === 0 && dy < 0)));
}

function inspectSurface(p: SurfacePositions) {
  const triangleCount = p.length / 9;
  if (p.length % 9 !== 0 || triangleCount < 4) throw Error('需要包含完整三角面的封闭三维实体。');
  if (triangleCount > 150000) throw Error('模型超过 15 万个三角面，请降低 OpenSCAD 曲面细分后重试。');
  const low: Vector3 = [Infinity, Infinity, Infinity], high: Vector3 = [-Infinity, -Infinity, -Infinity];
  const vertexIds = new Map<string, number>();
  const edgeOwners = new Map<number, number>();
  const parent = Int32Array.from({ length: triangleCount }, (_, i) => i);
  const triangles: number[] = [];
  const representative = (i: number) => {
    while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; }
    return i;
  };
  const corners = [0, 0, 0];
  const edgeStride = 3 * triangleCount;
  let openEdges = 0;
  for (let i = 0; i < p.length; i += 9) {
    for (let k = 0; k < 3; k++) {
      const j = i + k * 3;
      for (let a = 0; a < 3; a++) {
        const x = p[j + a];
        if (!Number.isFinite(x)) throw Error('三角网格含有无效坐标。');
        low[a] = Math.min(low[a], x); high[a] = Math.max(high[a], x);
      }
      const key = p[j] + ',' + p[j + 1] + ',' + p[j + 2];
      let id = vertexIds.get(key);
      if (id === undefined) { id = vertexIds.size; vertexIds.set(key, id); }
      corners[k] = id;
    }
    if (corners[0] === corners[1] || corners[1] === corners[2] || corners[0] === corners[2]) continue;
    const tri = i / 9;
    triangles.push(i);
    for (let k = 0; k < 3; k++) {
      const a = corners[k], b = corners[(k + 1) % 3];
      const edgeKey = Math.min(a, b) * edgeStride + Math.max(a, b);
      const other = edgeOwners.get(edgeKey);
      if (other === undefined) {
        edgeOwners.set(edgeKey, tri);
        openEdges++;
      } else {
        if (other === -1) throw Error('模型含有非流形边，请合并或修复实体后重试。');
        parent[representative(tri)] = representative(other);
        edgeOwners.set(edgeKey, -1);
        openEdges--;
      }
    }
  }
  if (!triangles.length || openEdges !== 0) {
    throw Error('三角网格存在开口，请先生成封闭实体。');
  }
  const span = high.map((x, a) => x - low[a]) as Vector3;
  if (Math.min(...span) <= 1e-9 * Math.max(...span)) throw Error('模型缺少可划分的三维厚度。');

  // Distinguish enclosed cavity surfaces from additional separate solids, even
  // if an air gap is smaller than a voxel and rasterization would bridge it.
  for (const i of triangles) parent[i / 9] = representative(i / 9);
  const shells = new Map<number, number>();
  for (const i of triangles) if (!shells.has(parent[i / 9])) shells.set(parent[i / 9], i);
  if (shells.size > 1) {
    if (shells.size * triangles.length > 15000000) throw Error('独立壳面过多，请简化模型后重试。');
    let solidCount = 0;
    for (const [shell, sample] of shells) {
      let crossings = 0;
      for (const i of triangles) {
        if (parent[i / 9] === shell) continue;
        const x = projectedHit(p, i, p[sample + 1], p[sample + 2]);
        if (x !== undefined && x > p[sample]) crossings++;
      }
      if (crossings % 2 === 0) solidCount++;
    }
    if (solidCount !== 1) throw Error('模型包含分离实体，请选择一个连通零件或在 OpenSCAD 中连接各部分。');
  }
  return { low, span, triangles };
}

export function latticeCoords(index: number, nx: number, ny: number): Vector3 {
  return [index % nx, Math.floor(index / nx) % ny, Math.floor(index / (nx * ny))];
}

function checkConnected(occupied: Uint8Array, cells: number[], counts: Vector3) {
  if (!cells.length) throw Error('该网格精度未识别到实体，请提高精度或调整模型厚度。');
  const [nx, ny] = counts;
  const strides = [1, nx, nx * ny];
  const queue = [cells[0]];
  occupied[cells[0]] = 2;
  for (let read = 0; read < queue.length; read++) {
    const id = queue[read], coords = latticeCoords(id, nx, ny);
    for (let a = 0; a < 3; a++) for (const sign of [-1, 1]) {
      const next = id + sign * strides[a], coord = coords[a] + sign;
      if (coord >= 0 && coord < counts[a] && occupied[next] === 1) {
        queue.push(next); occupied[next] = 2;
      }
    }
  }
  if (queue.length !== cells.length) throw Error('体素网格存在不连通的区域，请提高精度或加厚连接部位。');
}

export function meshBricks(p: SurfacePositions, resolution: number): BrickMesh {
  const { low, span, triangles } = inspectSurface(p);
  const longest = Math.max(...span);
  const counts = span.map(length => Math.max(2, Math.round(resolution * length / longest))) as Vector3;
  const [nx, ny, nz] = counts;
  const size = span.map((length, a) => length / counts[a]) as Vector3;
  const rays = Array.from({ length: ny * nz }, () => [] as number[]);
  // Infinitesimal ray offset avoids hitting triangulation vertices on symmetric models.
  const ySample = 0.500000311, zSample = 0.500000733;
  let work = 0;
  for (const i of triangles) {
    const ymin = Math.min(p[i + 1], p[i + 4], p[i + 7]), ymax = Math.max(p[i + 1], p[i + 4], p[i + 7]);
    const zmin = Math.min(p[i + 2], p[i + 5], p[i + 8]), zmax = Math.max(p[i + 2], p[i + 5], p[i + 8]);
    const y0 = Math.max(0, Math.ceil((ymin - low[1]) / size[1] - ySample));
    const y1 = Math.min(ny - 1, Math.floor((ymax - low[1]) / size[1] - ySample));
    const z0 = Math.max(0, Math.ceil((zmin - low[2]) / size[2] - zSample));
    const z1 = Math.min(nz - 1, Math.floor((zmax - low[2]) / size[2] - zSample));
    work += Math.max(0, 1 + y1 - y0) * Math.max(0, 1 + z1 - z0);
    if (work > 10000000) throw Error('模型表面过于复杂，请简化模型或降低网格精度。');
    for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) {
      const x = projectedHit(p, i, low[1] + (y + ySample) * size[1], low[2] + (z + zSample) * size[2]);
      if (x !== undefined) rays[y + ny * z].push(x);
    }
  }
  const occupied = new Uint8Array(nx * ny * nz), cells: number[] = [], centers: number[] = [];
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) {
    const hits = rays[y + ny * z].sort((a, b) => a - b);
    if (hits.length % 2) throw Error('网格射线遇到未闭合的表面，请检查实体几何。');
    let boundary = 0;
    for (let x = 0; x < nx; x++) {
      const cx = low[0] + (x + 0.5) * size[0];
      while (boundary < hits.length && hits[boundary] <= cx) boundary++;
      if (boundary % 2 === 0) continue;
      const cell = x + nx * (y + ny * z);
      occupied[cell] = 1; cells.push(cell);
      centers.push(cx, low[1] + (y + 0.5) * size[1], low[2] + (z + 0.5) * size[2]);
    }
  }
  checkConnected(occupied, cells, counts);
  const gridNodes = new Int32Array((nx + 1) * (ny + 1) * (nz + 1)).fill(-1);
  const nodes = new Int32Array(8 * cells.length), nodeLocations: number[] = [];
  cells.forEach((cell, e) => {
    const [x, y, z] = latticeCoords(cell, nx, ny);
    for (let k = 0; k < 8; k++) {
      const point = x + (k & 1) + (nx + 1) * (y + ((k >> 1) & 1) + (ny + 1) * (z + (k >> 2)));
      if (gridNodes[point] < 0) { gridNodes[point] = nodeLocations.length; nodeLocations.push(point); }
      nodes[e * 8 + k] = gridNodes[point];
    }
  });
  return { origin: low, size, counts, nodes, gridNodes, nodeLocations, cells, centers: new Float32Array(centers) };
}
