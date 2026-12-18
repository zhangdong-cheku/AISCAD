import * as THREE from 'three';

export type CadInferenceKind = 'vertex' | 'midpoint' | 'edge';

export interface CadInference {
  kind: CadInferenceKind;
  point: THREE.Vector3;
  screen: THREE.Vector2;
}

const RADIUS: Record<CadInferenceKind, number> = { vertex: 7, midpoint: 7, edge: 10 };
const PRIORITY: Record<CadInferenceKind, number> = { vertex: 0, midpoint: 1, edge: 2 };
const edgesCache = new WeakMap<THREE.BufferGeometry, Float32Array>();

function featureEdges(geometry: THREE.BufferGeometry) {
  const cached = edgesCache.get(geometry);
  if (cached) return cached;
  // Exclude coplanar triangulation diagonals and shallow seams on curved surfaces.
  const edges = new THREE.EdgesGeometry(geometry, 20);
  const coordinates = edges.getAttribute('position').array as Float32Array;
  edgesCache.set(geometry, coordinates);
  edges.dispose();
  return coordinates;
}

export function findCadInference(
  mesh: THREE.Mesh,
  camera: THREE.PerspectiveCamera,
  viewport: { point: THREE.Vector2; width: number; height: number },
  verticesOnly: boolean,
  section: THREE.Plane | null,
  visible: (candidate: CadInference) => boolean,
): CadInference | null {
  mesh.updateWorldMatrix(true, false);
  const { point: pointer, width, height } = viewport;
  const projection = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const clip = new THREE.Vector4();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const mid = new THREE.Vector3();
  const edge = new THREE.Vector2();
  const fromA = new THREE.Vector2();
  const sa = new THREE.Vector2();
  const sb = new THREE.Vector2();
  const screen = new THREE.Vector2();
  const candidates: Array<CadInference & { distance: number }> = [];
  const seenVertices = new Set<string>();

  const project = (point: THREE.Vector3, target: THREE.Vector2) => {
    clip.set(point.x, point.y, point.z, 1).applyMatrix4(projection);
    if (clip.w <= 0 || Math.abs(clip.z) > clip.w) return 0;
    target.set((clip.x / clip.w + 1) * width / 2, (1 - clip.y / clip.w) * height / 2);
    return clip.w;
  };
  const add = (kind: CadInferenceKind, point: THREE.Vector3, target: THREE.Vector2) => {
    const distance = pointer.distanceToSquared(target);
    if (distance > RADIUS[kind] ** 2 || target.x < 0 || target.y < 0 || target.x > width || target.y > height ||
      (section && section.distanceToPoint(point) < -1e-6)) return;
    if (kind === 'vertex') {
      const key = `${point.x},${point.y},${point.z}`;
      if (seenVertices.has(key)) return;
      seenVertices.add(key);
    }
    candidates.push({ kind, point: point.clone(), screen: target.clone(), distance });
  };

  const coordinates = featureEdges(mesh.geometry);
  for (let index = 0; index < coordinates.length; index += 6) {
    a.fromArray(coordinates, index).applyMatrix4(mesh.matrixWorld);
    b.fromArray(coordinates, index + 3).applyMatrix4(mesh.matrixWorld);
    const wa = project(a, sa);
    const wb = project(b, sb);
    if (wa) add('vertex', a, sa);
    if (wb) add('vertex', b, sb);
    if (verticesOnly || !wa || !wb) continue;

    edge.subVectors(sb, sa);
    const lengthSquared = edge.lengthSq();
    if (lengthSquared < 1e-6) continue;
    const t = THREE.MathUtils.clamp(fromA.subVectors(pointer, sa).dot(edge) / lengthSquared, 0, 1);
    screen.copy(sa).addScaledVector(edge, t);
    if (screen.distanceToSquared(pointer) > RADIUS.edge ** 2) continue;
    // Convert the screen-space fraction into a perspective-correct fraction along the 3D edge.
    add('edge', mid.copy(a).lerp(b, t * wa / ((1 - t) * wb + t * wa)), screen);
    mid.copy(a).lerp(b, 0.5);
    if (project(mid, screen)) add('midpoint', mid, screen);
  }

  candidates.sort((a, b) => PRIORITY[a.kind] - PRIORITY[b.kind] || a.distance - b.distance);
  return candidates.slice(0, 12).find(visible) ?? null;
}
