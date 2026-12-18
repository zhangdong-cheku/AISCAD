import type { ScadPlacement } from './model';
import { buildCall, paramsFromCall, parseModule } from './scadLibrary';

export type SketchShape = 'rectangle' | 'circle';
export type SketchPoint = { x: number; y: number };

const rectangleFile = 'workplane_rectangle.scad';
const circleFile = 'workplane_circle.scad';
const rectangleSource = `module workplane_rectangle(w=30, d=20, h=3, wall=0) {
  linear_extrude(height=h) difference() {
    square([w, d], center=true);
    if (wall > 0) square([w-2*wall, d-2*wall], center=true);
  }
}`;
const circleSource = `module workplane_circle(r=10, h=3, wall=0) {
  $fn = 64;
  linear_extrude(height=h) difference() {
    circle(r=r);
    if (wall > 0) circle(r=r-wall);
  }
}`;

export const sketchDimension = (value: number) => Number(value.toFixed(3));

export function sketchProfile(shape: SketchShape, first: SketchPoint, last: SketchPoint) {
  const w = sketchDimension(Math.abs(last.x - first.x));
  const d = sketchDimension(Math.abs(last.y - first.y));
  const r = sketchDimension(Math.hypot(last.x - first.x, last.y - first.y));
  return shape === 'rectangle'
    ? { center: { x: sketchDimension((first.x + last.x) / 2), y: sketchDimension((first.y + last.y) / 2) }, values: { w, d } }
    : { center: first, values: { r } };
}

export function makeSketchPlacement(shape: SketchShape, first: SketchPoint, last: SketchPoint, id: string): ScadPlacement | null {
  const { center, values } = sketchProfile(shape, first, last);
  if (Object.values(values).some(value => value < .1 || !Number.isFinite(value))) return null;
  const rectangle = shape === 'rectangle';
  const file = rectangle ? rectangleFile : circleFile;
  const params = Object.entries(values).map(([name, value]) => `${name}=${value}`);
  const call = `${file.slice(0, -5)}(${[...params, 'h=3', 'wall=0'].join(', ')});`;
  return {
    id, file, call, label: rectangle ? '草图矩形' : '草图圆', source: rectangle ? rectangleSource : circleSource,
    ...center, z: 0, color: rectangle ? '#0ea5e9' : '#14b8a6', hole: false,
  };
}

export function readSketchPlacement(part: ScadPlacement) {
  const shape = part.file === rectangleFile ? 'rectangle' : part.file === circleFile ? 'circle' : null;
  if (!shape) return null;
  const module = parseModule(part.source);
  if (!module || module.name !== part.file.slice(0, -5)) return null;
  const params = paramsFromCall(module.params, part.call);
  const value = (key: string) => Number(params.find(param => param.name === key)?.value);
  const radius = value('r');
  const w = shape === 'rectangle' ? value('w') : radius * 2;
  const d = shape === 'rectangle' ? value('d') : radius * 2;
  const h = value('h');
  const wall = value('wall');
  if (![w, d, h, wall].every(Number.isFinite) || Math.min(w, d, h) < .1 || wall < 0 || wall >= Math.min(w, d) / 2) return null;
  return { shape, w, d, h, wall, module: module.name, params };
}

export function updateSketchPlacement(part: ScadPlacement, key: 'h' | 'wall', rawValue: number): ScadPlacement | null {
  const sketch = readSketchPlacement(part);
  const value = sketchDimension(rawValue);
  if (!sketch || !Number.isFinite(value) || value === sketch[key]) return null;
  if (key === 'h' ? value < .1 || value > 1000 : value < 0 || value >= Math.min(sketch.w, sketch.d) / 2) return null;
  return { ...part, call: buildCall(sketch.module, sketch.params.map(param => param.name === key ? { ...param, value: String(value) } : param)) };
}
