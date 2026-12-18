import type { CadProjectDesign, CadShape, ScadPlacement, SolidKind } from './model';
import { BUILTIN_SCAD_PARTS } from './scadLibrary';

export interface CadPerformanceCase {
  id: string;
  title: string;
  description: string;
  design: CadProjectDesign;
  expectedMinTriangles: number;
}

// Stable IDs make the same scene suitable for import, browser profiling and Node checks.
function shape(id: string, kind: SolidKind, values: Partial<CadShape>): CadShape {
  return {
    id, kind, name: id, color: '#1c7ed6', hole: false,
    x: 0, y: 0, z: 8, rx: 0, ry: 0, rz: 0,
    w: 30, d: 20, h: 16, r: 10, r2: 4,
    ...values,
  };
}

function placement(id: string, file: string, call: string, values: Partial<ScadPlacement>): ScadPlacement {
  const part = BUILTIN_SCAD_PARTS.find(candidate => candidate.file === file);
  if (!part) throw new Error(`CAD performance scene references missing built-in part: ${file}`);
  return {
    id, file, label: part.label, source: part.source, call,
    x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0,
    color: '#37b24d', hole: false,
    ...values,
  };
}

const enclosure: CadProjectDesign = {
  title: '性能场景 1：开孔控制盒', script: null, parts: [],
  shapes: [
    shape('case-outer', 'box', { w: 80, d: 54, h: 18, z: 9 }),
    shape('case-cavity', 'box', { w: 74, d: 48, h: 18, z: 12, hole: true }),
    ...[-1, 1].flatMap(sx => [-1, 1].map(sy =>
      shape(`case-hole-${sx}-${sy}`, 'cylinder', { x: sx * 32, y: sy * 19, z: 8, h: 30, r: 1.8, hole: true })
    )),
  ],
  placements: [
    ...[-1, 1].flatMap(sx => [-1, 1].map(sy =>
      placement(`case-post-${sx}-${sy}`, 'standoff.scad', 'standoff(h=10, flat=7, hole=2.5);', { x: sx * 32, y: sy * 19, z: 8 })
    )),
    ...[-1, 1].map(side =>
      placement(`case-slot-${side}`, 'slot.scad', 'slot(w=18, r=2, h=30);', { x: side * 17, y: 0, z: 8, rz: 90, hole: true })
    ),
  ],
};

const bracketAssembly: CadProjectDesign = {
  title: '性能场景 2：机械支架组合', script: null, parts: [],
  shapes: [
    shape('assembly-crossbar', 'box', { w: 110, d: 8, h: 6, y: -22, z: 13, rz: 8, color: '#f76707' }),
    ...[-36, 0, 36].map(x => shape(`assembly-through-${x}`, 'cylinder', { x, y: -25, z: 12, h: 32, r: 2, hole: true })),
  ],
  placements: [
    placement('assembly-base', 'plate.scad', 'plate(w=140, d=90, h=4, hole=3.2);', { z: 8 }),
    ...[-1, 1].map(side => placement(`assembly-servo-${side}`, 'servo_mount.scad', 'servo_mount(w=36, d=18, h=14, pocket_w=23.2, pocket_d=12.4, hole=2.2);', { x: side * 40, y: 8, z: 17, rz: side * 12 })),
    placement('assembly-sensor', 'sensor_bracket.scad', 'sensor_bracket(w=48, d=22, h=24, t=3, eye_r=8.2, pitch=26);', { y: 31, z: 22 }),
    ...[-1, 1].map(side => placement(`assembly-bracket-${side}`, 'bracket.scad', 'bracket(w=22, d=18, h=20, t=3);', { x: side * 53, y: -25, z: 20, rz: side * 90 })),
    ...[-50, 0, 50].flatMap(x => [-1, 1].map(side => placement(`assembly-post-${x}-${side}`, 'standoff.scad', 'standoff(h=12, flat=7, hole=2.5);', { x, y: side * 32, z: 16 }))),
    ...[-1, 1].flatMap(sx => [-1, 1].map(sy => placement(`assembly-foot-${sx}-${sy}`, 'foot.scad', 'foot(w=22, d=14, h=6, hole=3.2);', { x: sx * 52, y: sy * 28, z: 3, rz: sx * 10 }))),
    ...[-1, 1].map(side => placement(`assembly-adjustment-slot-${side}`, 'slot.scad', 'slot(w=14, r=2, h=32);', { x: side * 48, z: 12, rz: 90, hole: true })),
  ],
};

const robotChassis: CadProjectDesign = {
  title: '性能场景 3：多体机器人底盘', script: null, parts: [],
  shapes: [
    shape('robot-electronics', 'box', { w: 52, d: 28, h: 12, y: 5, z: 18, color: '#f76707' }),
    ...[-1, 1].flatMap(sx => [-1, 1].flatMap(sy => [
      shape(`robot-wheel-${sx}-${sy}`, 'cylinder', { x: sx * 83, y: sy * 30, z: 22, h: 14, r: 19, ry: 90, color: '#343a40' }),
      shape(`robot-tire-${sx}-${sy}`, 'torus', { x: sx * 83, y: sy * 30, z: 22, r: 18, r2: 4, ry: 90, color: '#495057' }),
      shape(`robot-hub-hole-${sx}-${sy}`, 'cylinder', { x: sx * 83, y: sy * 30, z: 22, h: 22, r: 2, ry: 90, hole: true }),
    ])),
    ...[-1, 1].map(side => shape(`robot-axle-${side}`, 'cylinder', { y: side * 30, z: 22, h: 176, r: 3, ry: 90, color: '#868e96' })),
    shape('robot-battery-window', 'box', { w: 48, d: 24, h: 18, y: -27, z: 10, hole: true }),
    ...[-1, 1].map(side => shape(`robot-wire-hole-${side}`, 'cylinder', { x: side * 20, y: 5, z: 26, h: 60, r: 3.5, hole: true })),
  ],
  placements: [
    placement('robot-base', 'rounded_box.scad', 'rounded_box(w=150, d=100, h=6, r=7);', { z: 9 }),
    placement('robot-upper-deck', 'plate.scad', 'plate(w=80, d=50, h=3, hole=3.2);', { z: 41.5, rz: 4 }),
    ...[-1, 1].flatMap(sx => [-1, 1].map(sy => placement(`robot-post-${sx}-${sy}`, 'standoff.scad', 'standoff(h=28, flat=8, hole=3);', { x: sx * 32, y: sy * 17, z: 26 }))),
    ...[-1, 1].map(side => placement(`robot-servo-${side}`, 'servo_mount.scad', 'servo_mount(w=36, d=18, h=14, pocket_w=23.2, pocket_d=12.4, hole=2.2);', { x: side * 42, z: 19, rz: side * 10 })),
    placement('robot-front-sensor', 'sensor_bracket.scad', 'sensor_bracket(w=48, d=22, h=24, t=3, eye_r=8.2, pitch=26);', { y: 38, z: 24, rz: 180 }),
    ...[-1, 1].flatMap(sx => [-1, 1].map(sy => placement(`robot-axle-bracket-${sx}-${sy}`, 'bracket.scad', 'bracket(w=20, d=18, h=16, t=3);', { x: sx * 60, y: sy * 30, z: 20, rz: sx * 90 }))),
    ...[-1, 1].map(side => placement(`robot-adjustment-slot-${side}`, 'slot.scad', 'slot(w=18, r=2.5, h=20);', { x: side * 53, y: -8, z: 10, rz: 25, hole: true })),
  ],
};

export const CAD_PERFORMANCE_CASES: Array<CadPerformanceCase> = [
  { id: 'enclosure-hole-array', title: enclosure.title, description: '12 个编辑实体：控制盒、内腔、四孔阵列、四铜柱与两个旋转腰孔。', design: enclosure, expectedMinTriangles: 200 },
  { id: 'mechanical-bracket-assembly', title: bracketAssembly.title, description: '22 个编辑实体：底板、双舵机架、传感器架、角码、铜柱、支脚、斜梁与通孔。', design: bracketAssembly, expectedMinTriangles: 1200 },
  { id: 'robot-multibody-chassis', title: robotChassis.title, description: '33 个编辑实体：双层底盘、四轮胎、双轴、支架、电子盒与电池/穿线/调节开孔。', design: robotChassis, expectedMinTriangles: 4000 },
];
