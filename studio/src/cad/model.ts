import { BUILTIN_SCAD_PARTS } from './scadLibrary';
import { readFemCase, type FemCase } from './femCase';
import { readExtensionsObject } from './jsonExtensions';
import { readSimCase, type SimCase } from './simCase';
import {
  readMaterialsCatalog,
  readSimulationSuite,
  type CadEngineeringMaterial,
  type CadSimulationSuite,
} from './simulationSuite';

/** A Tinkercad-style shape. Position is the center in millimetres, Z up, sitting on the workplane. */

export type SolidKind = 'box' | 'sphere' | 'cylinder' | 'cone' | 'torus' | 'pyramid';

export interface CadShape {
  id: string;
  kind: SolidKind;
  name: string;
  color: string;
  hole: boolean;
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
  /** Width (X), depth (Y) and height (Z), millimetres. */
  w: number;
  d: number;
  h: number;
  /** Radius, or the major radius of a torus. */
  r: number;
  /** Cone tip radius, or the tube radius of a torus. */
  r2: number;
}

/** An OpenSCAD module dropped on the workplane. `source` is the editable .scad file. */
export interface ScadPlacement {
  id: string;
  file: string;
  label: string;
  source: string;
  call: string;
  x: number;
  y: number;
  z: number;
  rx?: number;
  ry?: number;
  rz?: number;
  color?: string;
  hole: boolean;
  /** When true, hides this object in the 3D viewport via the Scene Object Outline eye toggle. */
  hidden?: boolean;
  /** Optional authored mechanical explosion direction vector `[vx, vy, vz]` (e.g. from `ex([...])`). */
  explodeVec?: [number, number, number];
  /** Optional reference to `design.materials[materialId]` or built-in engineering material ID. */
  materialId?: string;
  /** Optional extensible per-instance metadata preserved across save/load. */
  extensions?: Record<string, unknown>;
}

export interface CadExtraPartFile {
  file: string;
  source: string;
}

export interface CadProjectDesign {
  femCase?: FemCase;
  simCase?: SimCase;
  /** Shared engineering material definitions reusable across rigid-body, FEA, thermal, and custom solvers. */
  materials?: Record<string, CadEngineeringMaterial>;
  /** Extensible multi-study & multi-physics simulation configuration suite. */
  simulations?: CadSimulationSuite;
  /** Preserved vendor / custom top-level project extensions. */
  extensions?: Record<string, unknown>;
  title: string;
  shapes: CadShape[];
  placements: ScadPlacement[];
  parts: CadExtraPartFile[];
  script: string | null;
}

export const SHAPE_COLORS = [
  '#f03e3e',
  '#f76707',
  '#fab005',
  '#37b24d',
  '#12b886',
  '#1c7ed6',
  '#7048e8',
  '#e64980',
];

export const SHAPE_LABEL: Record<SolidKind, string> = {
  box: '立方体',
  sphere: '球体',
  cylinder: '圆柱',
  cone: '圆锥',
  torus: '圆环',
  pyramid: '棱锥',
};

const KIND_NAME: Record<SolidKind, string> = {
  box: '立方体',
  sphere: '球体',
  cylinder: '圆柱',
  cone: '圆锥',
  torus: '圆环',
  pyramid: '棱锥',
};

let seq = 1;

function num(v: number): string {
  if (!Number.isFinite(v)) return '0';
  return String(Math.round(v * 1000) / 1000);
}

/** How far the center sits above the workplane so the shape rests on it. */
export function restHeight(shape: Pick<CadShape, 'kind' | 'h' | 'r' | 'r2'>): number {
  if (shape.kind === 'sphere') return Math.max(0.1, shape.r);
  if (shape.kind === 'torus') return Math.max(0.1, shape.r2);
  return Math.max(0.1, shape.h) / 2;
}

export function createShape(kind: SolidKind, index = 0): CadShape {
  const shape: CadShape = {
    id: `s${Date.now().toString(36)}${seq++}`,
    kind,
    name: KIND_NAME[kind],
    color: SHAPE_COLORS[index % SHAPE_COLORS.length],
    hole: false,
    // New shapes land on the workplane center so a hole cuts the part immediately.
    x: 0,
    y: 0,
    z: 0,
    rx: 0,
    ry: 0,
    rz: 0,
    w: 30,
    d: 20,
    h: 16,
    r: kind === 'torus' ? 14 : 10,
    r2: kind === 'cone' ? 0 : 4,
  };
  shape.z = restHeight(shape);
  return shape;
}

export function shapePrimitiveCall(shape: CadShape): string {
  const w = Math.max(0.1, shape.w);
  const d = Math.max(0.1, shape.d);
  const h = Math.max(0.1, shape.h);
  const r = Math.max(0.1, shape.r);
  const r2 = Math.max(0, shape.r2);
  switch (shape.kind) {
    case 'box':
      return `solid_box(w=${num(w)}, d=${num(d)}, h=${num(h)});`;
    case 'sphere':
      return `solid_sphere(r=${num(r)});`;
    case 'cylinder':
      return `solid_cylinder(h=${num(h)}, r=${num(r)});`;
    case 'cone':
      return `solid_cone(h=${num(h)}, r=${num(r)}, r2=${num(r2)});`;
    case 'pyramid':
      return `solid_pyramid(w=${num(w)}, h=${num(h)});`;
    case 'torus':
      return `solid_torus(r=${num(Math.max(r, r2 + 0.2))}, tube=${num(Math.max(0.2, r2))});`;
    default:
      return 'solid_box();';
  }
}

function placed(shape: CadShape): string {
  return `translate([${num(shape.x)}, ${num(shape.y)}, ${num(shape.z)}]) rotate([${num(shape.rx)}, ${num(shape.ry)}, ${num(shape.rz)}]) ${shapePrimitiveCall(shape)}`;
}

function placedPart(part: ScadPlacement): string {
  const call = part.call.trim().replace(/;\s*$/, '');
  const rx = part.rx ?? 0;
  const ry = part.ry ?? 0;
  const rz = part.rz ?? 0;
  const rot =
    rx !== 0 || ry !== 0 || rz !== 0 ? ` rotate([${num(rx)}, ${num(ry)}, ${num(rz)}])` : '';
  return `translate([${num(part.x)}, ${num(part.y)}, ${num(part.z)}])${rot} ${call};`;
}

export function pairIntersectionToScad(first: ScadPlacement, second: ScadPlacement): string {
  const files = [...new Set([first.file, second.file])].map((file) => `use <parts/${file}>`).join('\n');
  return `$fn = 48;\n${files}\nintersection() {\n  ${placedPart(first)}\n  ${placedPart(second)}\n}\n`;
}

/** OpenSCAD source for the current workplane. Each solid is a loaded .scad module. */
export function designToScad(shapes: CadShape[], parts: ScadPlacement[] = []): string {
  const solids = [
    ...shapes.filter((s) => !s.hole).map(placed),
    ...parts.filter((p) => !p.hole).map(placedPart),
  ];
  const holes = [
    ...shapes.filter((s) => s.hole).map(placed),
    ...parts.filter((p) => p.hole).map(placedPart),
  ];
  if (solids.length === 0) return '';
  const uses = [
    ...new Set([
      ...shapes.map((shape) => `use <parts/solid_${shape.kind}.scad>`),
      ...parts.map((part) => `use <parts/${part.file}>`),
    ]),
  ].join('\n');
  const block = (list: string[]) => list.map((line) => `  ${line}`).join('\n');
  if (holes.length === 0) {
    return `$fn = 48;\n${uses}\nunion() {\n${block(solids)}\n}\n`;
  }
  return `$fn = 48;\n${uses}\ndifference() {\n  union() {\n${block(solids)}\n  }\n  union() {\n${block(holes)}\n  }\n}\n`;
}

export function createEmptyCadDesign(title = '未命名 3D 设计'): CadProjectDesign {
  return {
    title,
    shapes: [],
    placements: [],
    parts: [],
    script: null,
  };
}

export function normalizeCadDesign(
  raw: unknown,
  fallbackTitle = '未命名 3D 设计'
): CadProjectDesign {
  if (!raw || typeof raw !== 'object') {
    return createEmptyCadDesign(fallbackTitle);
  }
  const obj = raw as Partial<CadProjectDesign>;
  const femCase = readFemCase(obj.femCase);
  const simCase = readSimCase(obj.simCase);
  const materials = readMaterialsCatalog(obj.materials);
  const simulations = readSimulationSuite(obj.simulations);
  const extensions = readExtensionsObject(obj.extensions, 6);
  return {
    ...(femCase ? { femCase } : {}),
    ...(simCase ? { simCase } : {}),
    ...(materials ? { materials } : {}),
    ...(simulations ? { simulations } : {}),
    ...(extensions ? { extensions } : {}),
    title: typeof obj.title === 'string' && obj.title.trim() ? obj.title : fallbackTitle,
    shapes: [],
    placements: [
      ...(Array.isArray(obj.placements) ? obj.placements : []),
      ...(Array.isArray(obj.shapes) ? obj.shapes.flatMap((shape) => {
        if (!shape || typeof shape !== 'object') return [];
        const rec = shape as unknown as Record<string, unknown>;
        if (
          typeof shape.id !== 'string' || !shape.id.trim() ||
          typeof shape.name !== 'string' ||
          typeof shape.color !== 'string' ||
          typeof shape.hole !== 'boolean' ||
          !['x', 'y', 'z', 'rx', 'ry', 'rz', 'w', 'd', 'h', 'r', 'r2'].every(
            (key) => typeof rec[key] === 'number' && Number.isFinite(rec[key] as number)
          )
        ) {
          return [];
        }
        const file = `solid_${shape.kind}.scad`;
        const module = BUILTIN_SCAD_PARTS.find((part) => part.file === file);
        if (!module) return [];
        const { id, name: label, x, y, z, rx, ry, rz, color, hole } = shape;
        return [{ id, label, file, source: module.source, call: shapePrimitiveCall(shape), x, y, z, rx, ry, rz, color, hole }];
      }) : []),
    ],
    parts: Array.isArray(obj.parts) ? obj.parts : [],
    script: typeof obj.script === 'string' ? obj.script : null,
  };
}
