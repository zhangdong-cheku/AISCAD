/** Basic & preset parts written as OpenSCAD modules. The 2026.10.25 web build loads them with `use <parts/...>`. */

import { listScadModules, splitScadArguments } from './scadSyntax';
import { BOSL_SCAD_PARTS } from './boslScadParts';
import { MECHANICAL_SCAD_PARTS } from './mechanicalScadParts';
import { EXPANDED_SCAD_PARTS } from './scadExpandedParts';
import { PRACTICAL_SCAD_PARTS } from './practicalScadParts';
import { WORKSHOP_SCAD_PARTS } from './workshopScadParts';
import { INSTRUMENT_SCAD_PARTS } from './instrumentScadParts';
import { ROBOT_TRANSMISSION_PARTS } from './robotTransmissionParts';
import { ROBOT_PARTS } from './robotKit';
import { SIM_ACTUATOR_PARTS } from './simActuatorParts';
import { SCAD_MODULE_LIBRARIES } from './scadModuleLibs';

export const OPENSCAD_WEB_BUILD = '2026.10.25';

export type ScadPresetIconKey =
  | 'cpu'
  | 'servo'
  | 'sensor'
  | 'rounded-box'
  | 'plate'
  | 'bracket'
  | 'tube'
  | 'standoff'
  | 'washer'
  | 'foot'
  | 'hole-cylinder'
  | 'slot'
  | 'gear'
  | 'bearing'
  | 'fastener'
  | 'code';

export type CadLibraryPackId = 'native' | 'sand3d' | 'polyfork' | 'mcad_bosl' | 'imported';

export type Sand3dGroupId =
  | 'profile_solid'
  | 'drive_turned'
  | 'bracket_cad'
  | 'mechanism'
  | 'daily_design'
  | 'boolean_feature';

export type PolyforkClassId =
  | 'prop'
  | 'building'
  | 'vehicle'
  | 'character'
  | 'animal'
  | 'ultra'
  | 'attachment'
  | 'terrain'
  | 'hand';

export interface ScadPartFile {
  file: string;
  label: string;
  source: string;
  icon?: ScadPresetIconKey;
  summary?: string;
  category?: 'mcu' | 'actuator' | 'simulation' | 'sensor' | 'mech' | 'struct' | 'hole' | 'drive' | 'robot_drive' | 'hardware' | 'imported' | 'enclosure' | 'wiring' | 'interface';
  libraryPack?: CadLibraryPackId;
  sand3dGroup?: Sand3dGroupId;
  polyforkClass?: PolyforkClassId;
  polyforkKit?: string;
  triangles?: number;
  credit?: string;
  dimsHint?: string;
  defaultZ?: number;
  /** Insert as a hole unless the user turns it off in the dialog. */
  hole?: boolean;
}

export interface ScadParam {
  name: string;
  value: string;
  defaultValue?: string;
  required?: boolean;
}

export const BUILTIN_SCAD_PARTS: ScadPartFile[] = [
  {
    file: 'solid_box.scad',
    label: '立方体',
    source: `module solid_box(w=30, d=20, h=16) {
  cube([w, d, h], center=true);
}
`,
  },
  {
    file: 'solid_sphere.scad',
    label: '球体',
    source: `module solid_sphere(r=10) {
  sphere(r=r);
}
`,
  },
  {
    file: 'solid_cylinder.scad',
    label: '圆柱',
    source: `module solid_cylinder(h=16, r=10) {
  cylinder(h=h, r=r, center=true);
}
`,
  },
  {
    file: 'solid_cone.scad',
    label: '圆锥',
    source: `module solid_cone(h=16, r=10, r2=0) {
  cylinder(h=h, r1=r, r2=r2, center=true);
}
`,
  },
  {
    file: 'solid_torus.scad',
    label: '圆环',
    source: `module solid_torus(r=14, tube=4) {
  rotate_extrude($fn=48)
    translate([max(r, tube + 0.2), 0, 0])
      circle(r=max(0.2, tube), $fn=24);
}
`,
  },
  {
    file: 'solid_pyramid.scad',
    label: '棱锥',
    source: `module solid_pyramid(w=30, h=16) {
  cylinder(h=h, r1=w / 2, r2=0, center=true, $fn=4);
}
`,
  },
  {
    file: 'esp32_case.scad',
    label: 'ESP32 外壳',
    icon: 'cpu',
    summary: '带四角支撑柱与 USB 口开槽的 ESP32 底壳',
    source: `// ESP32 开发板参数化底壳（带四角铜柱位与 Type-C 口开窗）
module esp32_case(w=58, d=34, h=16, wall=2.2, usb_w=10, usb_h=5) {
  difference() {
    // 外壳主体
    cube([w, d, h], center=true);
    // 内部腔体
    translate([0, 0, wall])
      cube([max(4, w - wall * 2), max(4, d - wall * 2), h], center=true);
    // 右侧 USB-C 接口开槽
    translate([w / 2, 0, 1.5])
      cube([wall * 3, usb_w, usb_h], center=true);
  }
  // 四角 PCB 支撑柱
  for (sx = [-1, 1], sy = [-1, 1]) {
    translate([sx * (w / 2 - wall - 3), sy * (d / 2 - wall - 3), -h / 2 + 2.5])
      difference() {
        cylinder(h=5, r=2.6, center=true, $fn=24);
        cylinder(h=6, r=1.1, center=true, $fn=16);
      }
  }
}
`,
  },
  {
    file: 'servo_mount.scad',
    label: '舵机支架',
    icon: 'servo',
    summary: 'SG90 9g 微型舵机固定安装座',
    source: `// SG90 9g 舵机固定安装座（含左右螺丝耳孔）
module servo_mount(w=36, d=18, h=14, pocket_w=23.2, pocket_d=12.4, hole=2.2) {
  difference() {
    union() {
      cube([w, d, h], center=true);
      // 底部加宽固定翼
      translate([0, 0, -h / 2 + 1.5])
        cube([w + 10, d, 3], center=true);
    }
    // SG90 机身槽位
    translate([0, 0, 1.5])
      cube([pocket_w, pocket_d, h + 2], center=true);
    // 出线槽
    translate([-pocket_w / 2 - 3, 0, 2])
      cube([8, 4.5, h], center=true);
    // 两侧安装孔
    for (sx = [-1, 1]) {
      translate([sx * (w / 2 + 2.2), 0, -h / 2 + 1.5])
        cylinder(h=8, r=hole / 2, center=true, $fn=24);
    }
  }
}
`,
  },
  {
    file: 'sensor_bracket.scad',
    label: '传感器架',
    icon: 'sensor',
    summary: 'HC-SR04 超声波双孔 L 型固定架',
    source: `// HC-SR04 超声波测距模块双圆孔 L 型支架
module sensor_bracket(w=48, d=22, h=24, t=3, eye_r=8.2, pitch=26) {
  difference() {
    union() {
      // 底部安装板
      translate([0, 0, -h / 2 + t / 2])
        cube([w, d, t], center=true);
      // 前立面板
      translate([0, -d / 2 + t / 2, 0])
        cube([w, t, h], center=true);
    }
    // 超声波收发探头双孔
    for (sx = [-1, 1]) {
      translate([sx * (pitch / 2), -d / 2 + t / 2, 2])
        rotate([90, 0, 0])
          cylinder(h=t + 4, r=eye_r, center=true, $fn=36);
    }
    // 底座安装螺丝孔
    for (sx = [-1, 1]) {
      translate([sx * (w / 2 - 7), 3, -h / 2 + t / 2])
        cylinder(h=t + 4, r=1.7, center=true, $fn=20);
    }
  }
}
`,
  },
  {
    file: 'rounded_box.scad',
    label: '圆角块',
    icon: 'rounded-box',
    summary: '四角平滑倒角的参数化盒体',
    source: `module rounded_box(w=40, d=24, h=12, r=3) {
  hull() {
    for (x = [-1, 1], y = [-1, 1]) {
      translate([x * max(0.5, w / 2 - r), y * max(0.5, d / 2 - r), 0])
        cylinder(h=h, r=r, center=true, $fn=32);
    }
  }
}
`,
  },
  {
    file: 'plate.scad',
    label: '安装板',
    icon: 'plate',
    summary: '四角带螺丝通孔的底板',
    source: `module plate(w=60, d=30, h=3, hole=3.2) {
  difference() {
    cube([w, d, h], center=true);
    for (x = [-1, 1], y = [-1, 1])
      translate([x * (w / 2 - 8), y * (d / 2 - 8), 0])
        cylinder(h=h + 2, r=hole / 2, center=true, $fn=24);
  }
}
`,
  },
  {
    file: 'bracket.scad',
    label: '角铁支架',
    icon: 'bracket',
    summary: 'L 型结构连接角码',
    source: `module bracket(w=36, d=28, h=20, t=3) {
  difference() {
    cube([w, d, h], center=true);
    translate([t, t, t]) cube([w, d, h], center=true);
  }
}
`,
  },
  {
    file: 'tube.scad',
    label: '空心圆管',
    icon: 'tube',
    summary: '可调壁厚的圆柱套筒',
    source: `module tube(h=20, r=8, wall=2) {
  difference() {
    cylinder(h=h, r=r, center=true, $fn=40);
    cylinder(h=h + 2, r=max(0.4, r - wall), center=true, $fn=40);
  }
}
`,
  },
  {
    file: 'standoff.scad',
    label: '六角铜柱',
    icon: 'standoff',
    summary: 'M2.5 / M3 PCB 隔离六角柱',
    source: `module standoff(h=12, flat=6, hole=2.5) {
  difference() {
    cylinder(h=h, r=flat / 2, center=true, $fn=6);
    cylinder(h=h + 2, r=hole / 2, center=true, $fn=24);
  }
}
`,
  },
  {
    file: 'washer.scad',
    label: '垫圈',
    icon: 'washer',
    summary: '螺丝平垫片 / 隔圈',
    source: `module washer(r=8, hole=3.2, h=1.6) {
  difference() {
    cylinder(h=h, r=r, center=true, $fn=36);
    cylinder(h=h + 2, r=hole / 2, center=true, $fn=24);
  }
}
`,
  },
  {
    file: 'foot.scad',
    label: '底座支脚',
    icon: 'foot',
    summary: '带沉头螺丝孔的机壳脚垫',
    source: `module foot(w=28, d=18, h=8, hole=3.2) {
  difference() {
    cube([w, d, h], center=true);
    cylinder(h=h + 2, r=hole / 2, center=true, $fn=24);
  }
}
`,
  },
  {
    file: 'hole_cylinder.scad',
    label: '圆孔(挖孔)',
    icon: 'hole-cylinder',
    summary: '布尔减法圆形通孔',
    hole: true,
    source: `module hole_cylinder(h=40, r=4) {
  cylinder(h=h, r=r, center=true, $fn=36);
}
`,
  },
  {
    file: 'slot.scad',
    label: '长圆腰孔',
    icon: 'slot',
    summary: '可调节安装间距的长条孔',
    hole: true,
    source: `module slot(w=16, r=2.5, h=20) {
  hull() {
    translate([-w / 2, 0, 0]) cylinder(h=h, r=r, center=true, $fn=28);
    translate([w / 2, 0, 0]) cylinder(h=h, r=r, center=true, $fn=28);
  }
}
`,
  },
  {
    file: 'custom_module.scad',
    label: '自定义代码',
    icon: 'code',
    summary: '从零编写自定义 OpenSCAD 参数化模块',
    source: `// 自定义 OpenSCAD 参数化元件（修改下方代码与参数后点击插入/更新）
module custom_part(w=32, d=24, h=10, hole_r=3) {
  difference() {
    cube([w, d, h], center=true);
    cylinder(h=h + 2, r=hole_r, center=true, $fn=32);
  }
}
`,
  },
];

function dedupePartsByFile(parts: ScadPartFile[]): ScadPartFile[] {
  const seen = new Set<string>();
  const out: ScadPartFile[] = [];
  for (const part of parts) {
    if (seen.has(part.file)) continue;
    seen.add(part.file);
    out.push(part);
  }
  return out;
}

export const PRESET_SCAD_PARTS: ScadPartFile[] = dedupePartsByFile([
  ...SIM_ACTUATOR_PARTS,
  ...ROBOT_PARTS,
  ...BUILTIN_SCAD_PARTS.filter((part) => !part.file.startsWith('solid_')),
  ...EXPANDED_SCAD_PARTS,
  ...PRACTICAL_SCAD_PARTS,
  ...WORKSHOP_SCAD_PARTS,
  ...INSTRUMENT_SCAD_PARTS,
  ...ROBOT_TRANSMISSION_PARTS,
  ...MECHANICAL_SCAD_PARTS,
  ...BOSL_SCAD_PARTS,
]);

export async function mcadFiles(sources: Iterable<string>): Promise<Array<{ path: string; source: string }>> {
  if (![...sources].some(source => /(?:include|use)\s*<\s*(?:[\w.\/-]+\/)?MCAD\//.test(source))) return [];
  const { MCAD_SOURCES } = await import('./mcadSources');
  return Object.entries(MCAD_SOURCES).flatMap(([name, source]) => [
    { path: `MCAD/${name}`, source },
    // A module in parts/ resolves its include paths relative to that directory.
    ...(name.endsWith('.scad') ? [{ path: `parts/MCAD/${name}`, source }] : []),
  ]);
}

export function withBoslPreamble(source: string, dependencies: Iterable<string>): string {
  const stripComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  const root = stripComments(source);
  if (/\binclude\s*<\s*(?:parts\/)?BOSL2\/std\.scad\s*>/.test(root)) return source;
  const usesBosl = /\b(?:include|use)\s*<\s*(?:parts\/)?BOSL2\//;
  if (![root, ...[...dependencies].map(stripComments)].some(text => usesBosl.test(text))) return source;
  // BOSL2 uses dynamic special variables which must be initialized in the root program.
  return 'include <BOSL2/std.scad>\n' + source;
}

export function userScadFiles(parts: Array<{ file: string; source: string }>) {
  const result = new Map<string, string>();
  for (const { file, source } of parts) {
    result.set(`parts/${file}`, source);
    if (file.includes('/')) result.set(file, source);
  }
  return [...result].map(([path, source]) => ({ path, source }));
}

export function parseModule(source: string): { name: string; params: ScadParam[] } | null {
  const signature = listScadModules(source)[0];
  return signature ? {
    name: signature.name,
    params: signature.params.map(({ name, defaultValue }) => ({ name, value: defaultValue ?? '0' })),
  } : null;
}

export function paramsFromCall(params: ScadParam[], call: string): ScadParam[] {
  const args = call.slice(call.indexOf('(') + 1, call.lastIndexOf(')'));
  const values = new Map<string, string>();
  for (const argument of splitScadArguments(args)) {
    const match = /^([$A-Za-z_][$\w]*)\s*=\s*([\s\S]+)$/.exec(argument);
    if (match) values.set(match[1], match[2].trim());
  }
  return params.map(param => ({ ...param, value: values.get(param.name) ?? param.value }));
}

export function buildCall(name: string, params: ScadParam[]): string {
  const args = params
    .filter((param) => param.name && param.value.trim() !== '')
    .map((param) => `${param.name}=${param.value.trim()}`)
    .join(', ');
  return `${name}(${args});`;
}

/** Rough millimetre size so a placed part can be clicked before its OpenSCAD mesh finishes compiling. */
export function placementSize(call: string): { w: number; d: number; h: number } {
  const nums = new Map<string, number>();
  for (const match of call.matchAll(/([A-Za-z_]\w*)\s*=\s*(-?\d+(?:\.\d+)?)/g)) {
    nums.set(match[1], Number(match[2]));
  }
  const radius = nums.get('r') ?? nums.get('tube') ?? nums.get('eye_r');
  const diam =
    nums.get('outer_d') ??
    nums.get('flange_d') ??
    nums.get('coil_d') ??
    nums.get('base_d') ??
    (nums.has('m') && nums.has('teeth') ? (nums.get('m')! * nums.get('teeth')!) + 2 * nums.get('m')! : undefined);
  const flat = nums.get('flat');
  const width =
    nums.get('w') ??
    nums.get('base_w') ??
    nums.get('plate_w') ??
    nums.get('seat_w') ??
    nums.get('span_w') ??
    nums.get('length') ??
    (diam !== undefined ? diam : radius !== undefined ? radius * 2 : flat !== undefined ? flat : nums.get('height_mm') ? nums.get('height_mm')! * 0.65 : 24);
  const depth =
    nums.get('d') ??
    nums.get('seat_d') ??
    nums.get('depth') ??
    width;
  const height =
    nums.get('h') ??
    nums.get('height_mm') ??
    nums.get('total_h') ??
    nums.get('thickness') ??
    nums.get('tube') ??
    (radius !== undefined ? Math.max(2, radius) : 12);
  return {
    w: Math.max(4, width),
    d: Math.max(4, depth),
    h: Math.max(2, height),
  };
}

export function builtinPartFiles(): Array<{ path: string; source: string }> {
  const map = new Map<string, string>();
  for (const part of [
    ...SIM_ACTUATOR_PARTS,
  ...ROBOT_PARTS,
    ...BUILTIN_SCAD_PARTS,
    ...EXPANDED_SCAD_PARTS,
    ...PRACTICAL_SCAD_PARTS,
    ...WORKSHOP_SCAD_PARTS,
    ...INSTRUMENT_SCAD_PARTS,
    ...ROBOT_TRANSMISSION_PARTS,
    ...MECHANICAL_SCAD_PARTS,
    ...BOSL_SCAD_PARTS,
  ]) {
    map.set(`parts/${part.file}`, part.source);
  }
  for (const lib of SCAD_MODULE_LIBRARIES) {
    map.set(lib.path, lib.source);
    // Allow `use <lib/...>` from inside `/work/parts/*.scad` modules as well as `/work/main.scad`
    map.set(`parts/${lib.path}`, lib.source);
  }
  return [...map].map(([path, source]) => ({ path, source }));
}
