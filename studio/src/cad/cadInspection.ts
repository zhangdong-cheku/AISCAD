import * as THREE from 'three';

export const CAD_MEASUREMENTS = {
  point: { label: '点坐标', count: 1, hint: '在模型上选一点，读取 OpenSCAD 的 X、Y、Z 坐标。' },
  distance: { label: '两点距离', count: 2, hint: '选两个点，查看直线距离及各轴的位移。可跨零件选点。' },
  angle: { label: '三点夹角', count: 3, hint: '依次选第一个端点、角的顶点和第二个端点。' },
  circle: { label: '圆孔／轴径', count: 3, hint: '吸附并选取同一圈圆边上的三个分散顶点。' },
  planes: { label: '面角与间距', count: 2, hint: '在两个平面上各点一下。平行时显示两平面的法向间距。' },
} as const;

export type CadMeasurement = keyof typeof CAD_MEASUREMENTS;

export interface SurfacePick {
  point: THREE.Vector3;
  normal: THREE.Vector3;
  id: string | undefined;
  origin: THREE.Vector3;
  orientation: THREE.Quaternion;
}

export function pickCadSurface(hit: THREE.Intersection, snap: boolean): SurfacePick | null {
  const mesh = hit.object;
  const face = hit.face;
  if (!(mesh instanceof THREE.Mesh) || !face) return null;
  mesh.updateWorldMatrix(true, false);
  let point = hit.point;
  if (snap) {
    const positions = mesh.geometry.getAttribute('position');
    const localPoint = mesh.worldToLocal(hit.point.clone());
    const vertex = new THREE.Vector3();
    let nearest = face.a;
    let shortest = Infinity;
    for (let index = 0; index < positions.count; index++) {
      const distance = vertex.fromBufferAttribute(positions, index).distanceToSquared(localPoint);
      if (distance < shortest) {
        shortest = distance;
        nearest = index;
      }
    }
    point = mesh.localToWorld(vertex.fromBufferAttribute(positions, nearest));
  }
  return {
    point,
    normal: face.normal.clone().applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld)),
    id: mesh.userData.id,
    origin: mesh.getWorldPosition(new THREE.Vector3()),
    orientation: mesh.getWorldQuaternion(new THREE.Quaternion()),
  };
}

export function circleFromPoints(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) {
  const u = b.clone().sub(a);
  const v = c.clone().sub(a);
  const cross = u.clone().cross(v);
  const denominator = cross.lengthSq();
  if (denominator < 1e-14 || denominator < u.lengthSq() * v.lengthSq() * 1e-8) return null;
  const center = v.clone().cross(cross).multiplyScalar(u.lengthSq())
    .add(cross.clone().cross(u).multiplyScalar(v.lengthSq())).divideScalar(2 * denominator).add(a);
  const normal = cross.normalize();
  const majorAxis = normal.toArray().reduce((index, value, axis, values) =>
    Math.abs(value) > Math.abs(values[index]) ? axis : index, 0);
  if (normal.getComponent(majorAxis) < 0) normal.negate();
  return { center, normal, radius: center.distanceTo(a) };
}

export function circleOutline(circle: NonNullable<ReturnType<typeof circleFromPoints>>, first: THREE.Vector3) {
  const u = first.clone().sub(circle.center);
  const v = circle.normal.clone().cross(u);
  return Array.from({ length: 65 }, (_, index) => {
    const angle = index * Math.PI / 32;
    return circle.center.clone().addScaledVector(u, Math.cos(angle)).addScaledVector(v, Math.sin(angle));
  });
}

export function cadNumber(value: number) {
  return Number(value.toFixed(3)).toString();
}

export function cadCoordinates(point: THREE.Vector3) {
  return `X ${cadNumber(point.x)} / Y ${cadNumber(point.z)} / Z ${cadNumber(point.y)}`;
}

export function measurementResult(kind: CadMeasurement, picks: readonly SurfacePick[]): string | null {
  if (picks.length !== CAD_MEASUREMENTS[kind].count) return null;
  const [a, b, c] = picks;
  const degrees = (value: number) => `${cadNumber(THREE.MathUtils.radToDeg(value))}°`;
  if (kind === 'point') return `${cadCoordinates(a.point)} mm`;
  if (kind === 'distance') return `${cadNumber(a.point.distanceTo(b.point))} mm · Δ ${cadCoordinates(b.point.clone().sub(a.point))} mm`;
  if (kind === 'planes') {
    const angle = degrees(a.normal.angleTo(b.normal));
    const gap = Math.abs(b.point.clone().sub(a.point).dot(a.normal));
    return Math.abs(a.normal.dot(b.normal)) > 0.99999
      ? `法线夹角 ${angle} · 间距 ${cadNumber(gap)} mm`
      : `法线夹角 ${angle} · 平面不平行`;
  }
  if (kind === 'circle') {
    const circle = circleFromPoints(a.point, b.point, c.point);
    return circle ? `直径 ${cadNumber(2 * circle.radius)} mm · 半径 ${cadNumber(circle.radius)} mm` : '三点无法定圆，请重新选点。';
  }
  const first = a.point.clone().sub(b.point);
  const second = c.point.clone().sub(b.point);
  return first.lengthSq() && second.lengthSq() ? degrees(first.angleTo(second)) : '两条边需要不同的端点，请重新选点。';
}
