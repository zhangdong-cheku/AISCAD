import * as THREE from 'three';
import { cadRotationAngles, workplaneRotation, type CadPose } from './faceMate';

export const CAD_AXIS_COLORS = [0xe03849, 0x168948, 0x2460ea] as const;

// CAD coordinates are Z-up. Three.js uses Y-up in the workplane view.
const directions = [
  new THREE.Vector3(1, 0, 0),
  new THREE.Vector3(0, 0, 1),
  new THREE.Vector3(0, 1, 0),
];
const up = new THREE.Vector3(0, 1, 0);

type AxisIndex = 0 | 1 | 2;
type Handle = { axis: AxisIndex; kind: 'move' } |
  { axis: AxisIndex; kind: 'rotate'; tangent: THREE.Vector2; radiusPixels: number };

const coordinateKeys = ['x', 'y', 'z'] as const;
const rotationKeys = ['rx', 'ry', 'rz'] as const;
const axisCount = 3;
const ringSegments = 96;
const ringStep = 2 * Math.PI / ringSegments;

function segmentDistance(point: THREE.Vector2, start: THREE.Vector2, end: THREE.Vector2) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared === 0 ? 0 : THREE.MathUtils.clamp(((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared, 0, 1);
  return Math.hypot(point.x - start.x - t * dx, point.y - start.y - t * dy);
}

const round = (value: number) => Math.round(value * 1000) / 1000;

export function createSelectionGizmo() {
  const group = new THREE.Group();
  group.visible = false;
  const resources = new Set<{ dispose(): void }>();
  const labels: THREE.Sprite[] = [];
  const ringPaths: THREE.Vector3[][] = [];
  const cone = new THREE.ConeGeometry(1, 1, 14);
  resources.add(cone);

  for (const [i, axis] of directions.entries()) {
    const color = CAD_AXIS_COLORS[i];
    const lineStyle = { color, depthTest: false, depthWrite: false, toneMapped: false };
    const arrowGeometry = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), axis.clone().multiplyScalar(1.18)]);
    const arrowMaterial = new THREE.LineBasicMaterial(lineStyle);
    const arrow = new THREE.Line(arrowGeometry, arrowMaterial);
    arrow.renderOrder = 102;
    group.add(arrow);
    resources.add(arrowGeometry).add(arrowMaterial);

    const tipMaterial = new THREE.MeshBasicMaterial(lineStyle);
    const arrowHead = new THREE.Mesh(cone, tipMaterial);
    arrowHead.scale.set(.046, .14, .046);
    arrowHead.position.copy(axis).multiplyScalar(1.18);
    arrowHead.quaternion.setFromUnitVectors(up, axis);
    arrowHead.renderOrder = 103;
    group.add(arrowHead);
    resources.add(tipMaterial);

    // CAD positive rotation carries the next basis vector toward the third.
    // This also accounts for the reflected Y/Z mapping of the workplane.
    const from = directions[(i + 1) % 3];
    const toward = directions[(i + 2) % 3];
    const ringPoint = (angle: number) => from.clone().multiplyScalar(Math.cos(angle)).addScaledVector(toward, Math.sin(angle));
    const points = Array.from({ length: ringSegments }, (_, segment) => ringPoint(segment * ringStep));
    ringPaths.push(points);
    const ringGeometry = new THREE.BufferGeometry().setFromPoints(points);
    const ringMaterial = new THREE.LineBasicMaterial({ ...lineStyle, transparent: true, opacity: .8 });
    const ring = new THREE.LineLoop(ringGeometry, ringMaterial);
    ring.renderOrder = 101;
    group.add(ring);
    resources.add(ringGeometry).add(ringMaterial);

    const angle = Math.PI * (.27 + i * .34);
    const tangent = from.clone().multiplyScalar(-Math.sin(angle)).addScaledVector(toward, Math.cos(angle));
    const ringHead = new THREE.Mesh(cone, tipMaterial);
    ringHead.scale.set(.036, .105, .036);
    ringHead.position.copy(ringPoint(angle));
    ringHead.quaternion.setFromUnitVectors(up, tangent);
    ringHead.renderOrder = 103;
    group.add(ringHead);

    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;
    ctx.fillStyle = '#' + color.toString(16).padStart(6, '0');
    ctx.beginPath();
    ctx.arc(32, 32, 29, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 36px system-ui';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('XYZ'[i], 32, 32);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    const labelMaterial = new THREE.SpriteMaterial({ map, depthTest: false, depthWrite: false, toneMapped: false });
    const label = new THREE.Sprite(labelMaterial);
    label.position.copy(axis).multiplyScalar(1.43);
    label.renderOrder = 104;
    group.add(label);
    labels.push(label);
    resources.add(map).add(labelMaterial);
  }

  let previous: THREE.Mesh | null = null;
  let objectRadius = 0;
  const viewDirection = new THREE.Vector3();
  const toPivot = new THREE.Vector3();
  let unitsPerPixel = 1;
  return {
    group,
    update(mesh: THREE.Mesh | null, camera: THREE.PerspectiveCamera, viewportHeight: number) {
      group.visible = !!mesh;
      if (!mesh) return;
      if (mesh !== previous) {
        if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
        const sphere = mesh.geometry.boundingSphere;
        objectRadius = sphere ? sphere.radius + sphere.center.length() : 0;
        previous = mesh;
      }
      mesh.getWorldPosition(group.position);
      camera.getWorldDirection(viewDirection);
      const depth = toPivot.subVectors(group.position, camera.position).dot(viewDirection);
      group.visible = depth > camera.near;
      if (!group.visible) return;
      unitsPerPixel = 2 * depth * Math.tan(THREE.MathUtils.degToRad(camera.getEffectiveFOV()) / 2) / viewportHeight;
      const radius = THREE.MathUtils.clamp(objectRadius * 1.1, 42 * unitsPerPixel, 112 * unitsPerPixel);
      group.scale.setScalar(radius);
      for (const label of labels) label.scale.setScalar(21 * unitsPerPixel / radius);
    },
    pick(point: THREE.Vector2, camera: THREE.PerspectiveCamera, width: number, height: number): Handle | null {
      if (!group.visible) return null;
      const projected = new THREE.Vector3();
      const project = (local: THREE.Vector3, out: THREE.Vector2) => {
        projected.copy(local).multiplyScalar(group.scale.x).add(group.position).project(camera);
        return out.set((projected.x + 1) * width / 2, (1 - projected.y) * height / 2);
      };
      const a = new THREE.Vector2();
      const b = new THREE.Vector2();
      let hit: Handle | null = null;
      let best = 12;
      // Tips and labels take precedence where a ring crosses an arrow.
      for (let i = 0; i < axisCount; i++) {
        const axis = directions[i];
        const tipDistance = segmentDistance(point, project(axis.clone().multiplyScalar(1.13), a), project(axis.clone().multiplyScalar(1.43), b));
        if (tipDistance < best) {
          best = tipDistance;
          hit = { axis: i as AxisIndex, kind: 'move' };
        }
      }
      if (hit) return hit;
      best = 7;
      for (let i = 0; i < axisCount; i++) {
        const axis = directions[i];
        const distance = segmentDistance(point, project(axis.clone().multiplyScalar(.24), a), project(axis.clone().multiplyScalar(1.13), b));
        if (distance < best) {
          best = distance;
          hit = { axis: i as AxisIndex, kind: 'move' };
        }
        const ring = ringPaths[i];
        project(ring[0], a);
        for (let j = 1; j <= ring.length; j++) {
          project(ring[j % ring.length], b);
          const distance = segmentDistance(point, a, b);
          if (distance < best && !a.equals(b)) {
            best = distance;
            const tangent = b.clone().sub(a);
            const radiusPixels = tangent.length() / ringStep;
            hit = { axis: i as AxisIndex, kind: 'rotate', tangent: tangent.normalize(), radiusPixels };
          }
          a.copy(b);
        }
      }
      return hit;
    },
    beginDrag(handle: Handle, startRay: THREE.Ray, startPoint: THREE.Vector2, camera: THREE.PerspectiveCamera, initial: CadPose) {
      const axis = directions[handle.axis];
      const pivot = group.position.clone();
      const point = new THREE.Vector3();
      const pixelScale = unitsPerPixel;
      if (handle.kind === 'move') {
        const view = camera.position.clone().sub(pivot).normalize();
        const planeNormal = view.clone().addScaledVector(axis, -view.dot(axis));
        const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(planeNormal.normalize(), pivot);
        const start = Math.abs(view.dot(axis)) < .98 ? startRay.intersectPlane(plane, new THREE.Vector3()) : null;
        const key = coordinateKeys[handle.axis];
        return (ray: THREE.Ray, screen: THREE.Vector2): Partial<CadPose> | null => {
          if (start && !ray.intersectPlane(plane, point)) return null;
          const distance = start ? point.sub(start).dot(axis) : (startPoint.y - screen.y) * pixelScale;
          return Number.isFinite(distance)
            ? { [key]: Math.abs(distance) < 1e-9 ? initial[key] : round(initial[key] + distance) }
            : null;
        };
      }
      const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(axis, pivot);
      const previous = Math.abs(startRay.direction.dot(axis)) >= .18
        ? startRay.intersectPlane(plane, new THREE.Vector3())?.sub(pivot).normalize() : undefined;
      const basis = new THREE.Quaternion().setFromEuler(workplaneRotation(initial));
      const delta = new THREE.Quaternion();
      const cross = new THREE.Vector3();
      const screenDelta = new THREE.Vector2();
      const minimumRadius = group.scale.x * .12;
      let angle = 0;
      let lastAngles = initial;
      return (ray: THREE.Ray, screen: THREE.Vector2): Partial<CadPose> | null => {
        if (previous && previous.lengthSq() > 0) {
          if (!ray.intersectPlane(plane, point) || point.sub(pivot).length() < minimumRadius) return null;
          point.normalize();
          angle += Math.atan2(axis.dot(cross.crossVectors(previous, point)), previous.dot(point));
          previous.copy(point);
        } else {
          // A ring seen nearly edge-on is still draggable along its screen tangent.
          angle = -screenDelta.subVectors(screen, startPoint).dot(handle.tangent) / Math.max(28, handle.radiusPixels);
        }
        const raw = cadRotationAngles(delta.setFromAxisAngle(axis, angle).multiply(basis));
        const alternate = { rx: raw.rx + 180, ry: 180 - raw.ry, rz: raw.rz + 180 };
        const unwrap = (candidate: typeof raw) => {
          for (const key of rotationKeys) candidate[key] += 360 * Math.round((lastAngles[key] - candidate[key]) / 360);
          return rotationKeys.reduce((sum, key) => sum + (lastAngles[key] - candidate[key]) ** 2, 0);
        };
        const primaryDistance = unwrap(raw);
        const result = unwrap(alternate) < primaryDistance ? alternate : raw;
        lastAngles = { ...initial, ...result };
        return { rx: round(result.rx), ry: round(result.ry), rz: round(result.rz) };
      };
    },
    dispose() {
      resources.forEach(resource => resource.dispose());
    },
  };
}

