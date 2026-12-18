import * as THREE from 'three';

export interface CadPose {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
}

export interface MateFace {
  id: string;
  center: THREE.Vector3;
  normal: THREE.Vector3;
  origin: THREE.Vector3;
  orientation: THREE.Quaternion;
  triangles: number[];
}

const rad = THREE.MathUtils.degToRad;
const deg = THREE.MathUtils.radToDeg;
const planeTolerance = 0.0002;

// OpenSCAD applies X, then Y, then Z. The workplane swaps Y and Z,
// so the corresponding Three.js rotations also reverse handedness.
export function workplaneRotation(pose: Partial<CadPose>): THREE.Euler {
  return new THREE.Euler(-rad(pose.rx ?? 0), -rad(pose.rz ?? 0), -rad(pose.ry ?? 0), 'YZX');
}

export function cadRotationAngles(orientation: THREE.Quaternion) {
  const angles = new THREE.Euler().setFromQuaternion(orientation, 'YZX');
  return { rx: -deg(angles.x), ry: -deg(angles.z), rz: -deg(angles.y) };
}

export function selectMateFace(mesh: THREE.Mesh, faceIndex: number): MateFace | null {
  const geometry = mesh.geometry;
  const positions = geometry.getAttribute('position');
  const index = geometry.getIndex();
  const vertex = (offset: number) => new THREE.Vector3().fromBufferAttribute(positions, index ? index.getX(offset) : offset);
  const triangle = (offset: number) => [vertex(offset), vertex(offset + 1), vertex(offset + 2)] as const;
  const [a, b, c] = triangle(faceIndex * 3);
  const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
  if (normal.lengthSq() === 0) return null;
  if (mesh.userData.capsOnly && Math.abs(normal.y) < .9999) return null;

  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, a);
  const key = (point: THREE.Vector3) => point.toArray().map(n => Math.round(n / planeTolerance)).join(',');
  const candidates = new Map<number, { vertices: ReturnType<typeof triangle>; edges: string[]; area: number }>();
  const byEdge = new Map<string, number[]>();
  for (let i = 0; i + 2 < (index?.count ?? positions.count); i += 3) {
    const vertices = triangle(i);
    if (vertices.some(point => Math.abs(plane.distanceToPoint(point)) > planeTolerance)) continue;
    const [p, q, r] = vertices;
    const cross = q.clone().sub(p).cross(r.clone().sub(p));
    const area = cross.length() / 2;
    if (area === 0 || cross.dot(normal) < 1.99999 * area) continue;

    const keys = vertices.map(key);
    const edges = keys.map((start, j) => [start, keys[(j + 1) % 3]].sort().join('/'));
    candidates.set(i, { vertices, edges, area });
    for (const edge of edges) {
      const adjacent = byEdge.get(edge);
      if (adjacent) adjacent.push(i);
      else byEdge.set(edge, [i]);
    }
  }

  // Flood from the clicked triangle so separate coplanar surfaces stay separate.
  const seed = faceIndex * 3;
  if (!candidates.has(seed)) return null;
  const queue = [seed];
  const seen = new Set(queue);
  const center = new THREE.Vector3();
  const triangles: number[] = [];
  let totalArea = 0;
  mesh.updateWorldMatrix(true, false);
  for (const i of queue) {
    const { vertices, edges, area } = candidates.get(i)!;
    for (const point of vertices) {
      center.addScaledVector(point, area / 3);
      triangles.push(...mesh.localToWorld(point.clone()).toArray());
    }
    totalArea += area;
    for (const edge of edges) {
      for (const adjacent of byEdge.get(edge)!) {
        if (!seen.has(adjacent)) {
          seen.add(adjacent);
          queue.push(adjacent);
        }
      }
    }
  }
  return {
    id: mesh.userData.id,
    center: mesh.localToWorld(center.divideScalar(totalArea)),
    normal: normal.transformDirection(mesh.matrixWorld),
    origin: mesh.getWorldPosition(new THREE.Vector3()),
    orientation: mesh.getWorldQuaternion(new THREE.Quaternion()),
    triangles,
  };
}

export function solveFaceMate(moving: MateFace, target: MateFace, opposed: boolean, centerFaces: boolean, gap: number) {
  const desired = target.normal.clone().multiplyScalar(opposed ? -1 : 1);
  const swing = new THREE.Quaternion().setFromUnitVectors(moving.normal, desired);
  const orientation = moving.orientation.clone().premultiply(swing);

  // Rotate about the moving face centroid and then translate it into the target plane.
  const center = target.center.clone();
  if (!centerFaces) {
    const shift = moving.center.clone().sub(target.center);
    center.add(shift.addScaledVector(target.normal, -shift.dot(target.normal)));
  }
  center.addScaledVector(target.normal, gap);
  const position = moving.origin.clone().sub(moving.center).applyQuaternion(swing).add(center);
  const angles = cadRotationAngles(orientation);
  const clean = (value: number) => Number(value.toFixed(9));
  const pose: CadPose = {
    x: clean(position.x), y: clean(position.z), z: clean(position.y),
    rx: clean(angles.rx), ry: clean(angles.ry), rz: clean(angles.rz),
  };
  return { position, orientation, pose };
}

