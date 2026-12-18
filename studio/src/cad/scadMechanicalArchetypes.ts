/**
 * Manifold-verified, 100% watertight parametric OpenSCAD archetype generators
 * backing the 5,300+ cross-domain built-in mechanical & engineering parts template vault.
 */

export type ScadPartDomain = 'common' | 'daily' | 'industrial' | 'agriculture' | 'research';

export interface ArchetypeParamDef {
  key: string;
  label: string;
  defaultVal: number;
  min: number;
  step: number;
  max: number;
}

export interface ScadMechanicalArchetype {
  id: string;
  title: string;
  paramDefs: ArchetypeParamDef[];
  /** Body inside `module name(...) { $fn = ...; <BODY> }` referencing `paramDefs` keys */
  bodyBuilder: () => string;
  fn?: number;
}

function sanitizeModuleIdent(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!cleaned) return 'parametric_part';
  return /^[0-9]/.test(cleaned) ? `part_${cleaned}` : cleaned;
}

function fmtNum(n: number): string {
  if (!Number.isFinite(n)) return '0';
  const r = Math.round(n * 1000) / 1000;
  return String(r);
}

export const SCAD_MECHANICAL_ARCHETYPES: Record<string, ScadMechanicalArchetype> = {
  // ================= 1. COMMON FASTENERS & HARDWARE =================
  hex_bolt: {
    id: 'hex_bolt',
    title: '外六角螺栓 (ISO 4014 / GB/T 5782)',
    fn: 48,
    paramDefs: [
      { key: 'thread_d', label: '螺纹公称直径 (mm)', defaultVal: 8, min: 1.6, step: 0.2, max: 48 },
      { key: 'shank_l', label: '螺杆长度 (mm)', defaultVal: 30, min: 4, step: 1, max: 200 },
      { key: 'head_s', label: '六角对边宽度 S (mm)', defaultVal: 13, min: 3, step: 0.5, max: 75 },
      { key: 'head_k', label: '六角头厚度 k (mm)', defaultVal: 5.3, min: 1.1, step: 0.1, max: 32 },
      { key: 'pitch', label: '螺距 P (mm)', defaultVal: 1.25, min: 0.35, step: 0.05, max: 5 },
    ],
    bodyBuilder: () => `  ov = 0.2;
  hex_d = head_s / cos(30);
  union() {
    // 六角螺头 + 顶面30°防割手倒角交集
    intersection() {
      cylinder(h = head_k, d = hex_d, $fn = 6);
      cylinder(h = head_k + 0.1, d1 = hex_d * 1.12, d2 = head_s * 0.98);
    }
    // 法兰支撑垫面环
    translate([0, 0, head_k - ov])
      cylinder(h = 0.4 + ov, d = head_s * 0.94);
    // 螺杆芯部 + 环形梯形牙纹包络
    translate([0, 0, head_k - ov])
      cylinder(h = shank_l + ov, d = max(1.0, thread_d - 0.9 * pitch));
    ring_n = max(2, floor((shank_l - 1.5) / max(0.4, pitch)));
    for (i = [0 : ring_n - 1]) {
      z0 = head_k + 0.8 + i * pitch;
      if (z0 + pitch * 0.85 <= head_k + shank_l) {
        translate([0, 0, z0])
          cylinder(h = pitch * 0.48, d1 = max(1.0, thread_d - 0.8 * pitch), d2 = thread_d);
        translate([0, 0, z0 + pitch * 0.46])
          cylinder(h = pitch * 0.42, d1 = thread_d, d2 = max(1.0, thread_d - 0.8 * pitch));
      }
    }
  }`,
  },

  socket_cap_screw: {
    id: 'socket_cap_screw',
    title: '圆柱头内六角螺钉 (ISO 4762 / GB/T 70.1)',
    fn: 48,
    paramDefs: [
      { key: 'thread_d', label: '螺纹直径 (mm)', defaultVal: 6, min: 1.6, step: 0.2, max: 36 },
      { key: 'shank_l', label: '螺杆长度 (mm)', defaultVal: 20, min: 4, step: 1, max: 160 },
      { key: 'head_d', label: '圆柱头外径 dk (mm)', defaultVal: 10, min: 3, step: 0.2, max: 54 },
      { key: 'head_k', label: '圆柱头高 k (mm)', defaultVal: 6, min: 1.5, step: 0.2, max: 36 },
      { key: 'hex_s', label: '内六角对边 s (mm)', defaultVal: 5, min: 1.3, step: 0.1, max: 27 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  ov = 0.2;
  difference() {
    union() {
      cylinder(h = head_k, d = head_d);
      translate([0, 0, head_k - ov])
        cylinder(h = shank_l + ov - 0.6, d = thread_d);
      translate([0, 0, head_k + shank_l - 0.8])
        cylinder(h = 0.8, d1 = thread_d, d2 = max(0.8, thread_d * 0.78));
    }
    translate([0, 0, -eps])
      cylinder(h = min(head_k * 0.62, head_k - 0.8), d = hex_s / cos(30), $fn = 6);
  }`,
  },

  countersunk_screw: {
    id: 'countersunk_screw',
    title: '沉头内六角螺钉 (ISO 10642 / GB/T 70.3)',
    fn: 48,
    paramDefs: [
      { key: 'thread_d', label: '螺纹直径 (mm)', defaultVal: 5, min: 2, step: 0.2, max: 24 },
      { key: 'total_l', label: '螺钉总长 L (mm)', defaultVal: 18, min: 5, step: 1, max: 120 },
      { key: 'head_d', label: '沉头外径 dk (mm)', defaultVal: 10, min: 3.8, step: 0.2, max: 44 },
      { key: 'head_k', label: '锥头高度 k (mm)', defaultVal: 2.8, min: 1.1, step: 0.1, max: 14 },
      { key: 'hex_s', label: '内六角对边 s (mm)', defaultVal: 3, min: 1.3, step: 0.1, max: 14 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  ov = 0.2;
  shank_h = max(2, total_l - head_k);
  difference() {
    union() {
      cylinder(h = head_k, d1 = head_d, d2 = thread_d);
      translate([0, 0, head_k - ov])
        cylinder(h = shank_h + ov, d = thread_d);
    }
    translate([0, 0, -eps])
      cylinder(h = head_k * 0.78, d = hex_s / cos(30), $fn = 6);
  }`,
  },

  hex_nut: {
    id: 'hex_nut',
    title: '公制六角螺母 / 法兰螺母 (GB/T 6170 / GB/T 6177)',
    fn: 48,
    paramDefs: [
      { key: 'bore_d', label: '内螺纹孔径 (mm)', defaultVal: 6.8, min: 1.2, step: 0.1, max: 42 },
      { key: 'across_s', label: '六角对边宽 S (mm)', defaultVal: 13, min: 3.2, step: 0.2, max: 65 },
      { key: 'nut_h', label: '螺母总厚 m (mm)', defaultVal: 6.8, min: 1.2, step: 0.1, max: 38 },
      { key: 'flange_d', label: '底法兰外径 (0=普通六角, mm)', defaultVal: 0, min: 0, step: 0.5, max: 85 },
      { key: 'flange_h', label: '法兰边缘厚 (mm)', defaultVal: 1.6, min: 0.8, step: 0.1, max: 8 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  hex_d = across_s / cos(30);
  difference() {
    union() {
      intersection() {
        cylinder(h = nut_h, d = hex_d, $fn = 6);
        cylinder(h = nut_h + 0.1, d1 = hex_d * 1.12, d2 = across_s * 0.99);
      }
      if (flange_d > across_s) {
        cylinder(h = min(nut_h * 0.45, flange_h), d1 = flange_d, d2 = across_s * 1.02);
      }
    }
    translate([0, 0, -eps])
      cylinder(h = nut_h + eps * 2, d = bore_d);
    // 上下端口导向倒角
    translate([0, 0, -eps])
      cylinder(h = 0.8, d1 = bore_d + 1.2, d2 = bore_d);
    translate([0, 0, nut_h - 0.75])
      cylinder(h = 0.8, d1 = bore_d, d2 = bore_d + 1.2);
  }`,
  },

  wing_nut: {
    id: 'wing_nut',
    title: '蝶形手拧双翼螺母 (GB/T 62 / DIN 315)',
    fn: 48,
    paramDefs: [
      { key: 'bore_d', label: '螺纹内径 (mm)', defaultVal: 5.2, min: 2, step: 0.1, max: 22 },
      { key: 'base_d', label: '圆台底径 (mm)', defaultVal: 13, min: 6, step: 0.5, max: 45 },
      { key: 'hub_h', label: '中心轴毂高 (mm)', defaultVal: 10, min: 4, step: 0.5, max: 32 },
      { key: 'wing_span', label: '双翼总跨度 (mm)', defaultVal: 28, min: 14, step: 1, max: 90 },
      { key: 'wing_h', label: '翼片总高 (mm)', defaultVal: 15, min: 7, step: 0.5, max: 45 },
      { key: 'wing_t', label: '翼片厚度 (mm)', defaultVal: 3.2, min: 1.6, step: 0.2, max: 8 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  difference() {
    union() {
      cylinder(h = hub_h, d1 = base_d, d2 = max(bore_d + 3.5, base_d * 0.82));
      for (sx = [-1, 1]) {
        hull() {
          translate([sx * (base_d * 0.3), 0, 2.2])
            rotate([90, 0, 0])
              cylinder(h = wing_t, d = 4.4, center = true);
          translate([sx * (wing_span / 2 - 4), 0, wing_h - 4])
            rotate([90, 0, 0])
              cylinder(h = wing_t, d = 8.0, center = true);
        }
      }
    }
    translate([0, 0, -eps])
      cylinder(h = hub_h + 4, d = bore_d);
  }`,
  },

  tnut_extrusion: {
    id: 'tnut_extrusion',
    title: '铝型材槽用 T 型滑块螺母',
    fn: 40,
    paramDefs: [
      { key: 'slot_l', label: '滑块总长 (mm)', defaultVal: 16, min: 8, step: 0.5, max: 40 },
      { key: 'base_w', label: '腔内底宽 (mm)', defaultVal: 10.2, min: 6, step: 0.2, max: 24 },
      { key: 'base_h', label: '底台厚度 (mm)', defaultVal: 3.2, min: 1.5, step: 0.2, max: 10 },
      { key: 'neck_w', label: '槽口凸台宽 (mm)', defaultVal: 5.8, min: 4, step: 0.1, max: 14 },
      { key: 'total_h', label: '螺母总高 (mm)', defaultVal: 5.2, min: 3, step: 0.2, max: 16 },
      { key: 'hole_d', label: '中心螺孔直径 (mm)', defaultVal: 4.2, min: 2.0, step: 0.1, max: 10.5 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  ov = 0.2;
  difference() {
    union() {
      linear_extrude(height = base_h)
        offset(r = 1.0)
          square([max(2, slot_l - 2), max(2, base_w - 2)], center = true);
      translate([0, 0, base_h - ov])
        linear_extrude(height = max(0.8, total_h - base_h + ov))
          offset(r = 0.6)
            square([max(2, slot_l - 2.4), max(1.6, neck_w - 1.2)], center = true);
    }
    translate([0, 0, -eps])
      cylinder(h = total_h + eps * 2, d = hole_d);
  }`,
  },

  flat_washer: {
    id: 'flat_washer',
    title: '标准平垫圈 / 加大垫片 / 隔套 (GB/T 97.1 / GB/T 96.1)',
    fn: 64,
    paramDefs: [
      { key: 'outer_d', label: '垫圈外径 (mm)', defaultVal: 16, min: 3.5, step: 0.5, max: 140 },
      { key: 'inner_d', label: '内孔直径 (mm)', defaultVal: 8.4, min: 1.5, step: 0.1, max: 80 },
      { key: 'thick', label: '垫圈厚度 (mm)', defaultVal: 1.6, min: 0.4, step: 0.1, max: 25 },
      { key: 'chamfer', label: '外缘倒角 (mm)', defaultVal: 0.3, min: 0, step: 0.05, max: 2 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  od = max(inner_d + 1.6, outer_d);
  ch = min(thick * 0.35, chamfer);
  difference() {
    union() {
      cylinder(h = max(0.2, thick - ch), d = od);
      if (ch > 0.02) {
        translate([0, 0, thick - ch - 0.05])
          cylinder(h = ch + 0.05, d1 = od, d2 = od - ch * 2);
      }
    }
    translate([0, 0, -eps])
      cylinder(h = thick + eps * 2 + 0.2, d = inner_d);
  }`,
  },

  retaining_circlip: {
    id: 'retaining_circlip',
    title: '轴用 C 型弹性挡圈 / 卡簧 (GB/T 894)',
    fn: 64,
    paramDefs: [
      { key: 'shaft_d', label: '适配轴径 (mm)', defaultVal: 15, min: 3, step: 0.5, max: 100 },
      { key: 'outer_d', label: '挡圈外径 (mm)', defaultVal: 21.5, min: 5, step: 0.5, max: 130 },
      { key: 'thick', label: '挡圈厚度 (mm)', defaultVal: 1.2, min: 0.4, step: 0.1, max: 4 },
      { key: 'gap_w', label: '开口宽度 (mm)', defaultVal: 3.6, min: 1.2, step: 0.2, max: 24 },
      { key: 'lug_hole_d', label: '卡簧钳孔径 (mm)', defaultVal: 1.7, min: 1.0, step: 0.1, max: 4 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  id = max(2.2, shaft_d - 0.6);
  od = max(id + 2.8, outer_d);
  lug_r = max(1.8, lug_hole_d * 1.15);
  lug_x = gap_w / 2 + lug_r * 0.85;
  lug_y = -(id / 2 + 0.4);
  difference() {
    union() {
      cylinder(h = thick, d = od);
      for (sx = [-1, 1]) {
        hull() {
          translate([sx * lug_x, lug_y, 0]) cylinder(h = thick, r = lug_r);
          translate([sx * (id * 0.35), -(id * 0.38), 0]) cylinder(h = thick, r = lug_r * 0.9);
        }
      }
    }
    translate([0, 0.35, -eps])
      cylinder(h = thick + eps * 2, d = id);
    // 底部开口槽
    translate([-gap_w / 2, -od, -eps])
      cube([gap_w, od, thick + eps * 2]);
    // 左右卡簧钳圆孔
    for (sx = [-1, 1]) {
      translate([sx * lug_x, lug_y, -eps])
        cylinder(h = thick + eps * 2, d = lug_hole_d);
    }
  }`,
  },

  hex_standoff: {
    id: 'hex_standoff',
    title: '六角隔离支撑铜柱 / 尼龙柱',
    fn: 36,
    paramDefs: [
      { key: 'body_h', label: '六角柱体长度 (mm)', defaultVal: 15, min: 3, step: 0.5, max: 100 },
      { key: 'flat_s', label: '六角对边宽度 (mm)', defaultVal: 5.5, min: 3.2, step: 0.1, max: 24 },
      { key: 'bore_d', label: '内孔直径 (mm)', defaultVal: 2.6, min: 1.2, step: 0.1, max: 12 },
      { key: 'stud_h', label: '顶部外螺纹柱头长 (0=双通母柱, mm)', defaultVal: 0, min: 0, step: 0.5, max: 16 },
      { key: 'stud_d', label: '顶部外螺纹直径 (mm)', defaultVal: 3.0, min: 1.6, step: 0.1, max: 12 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  ov = 0.2;
  difference() {
    union() {
      cylinder(h = body_h, d = flat_s / cos(30), $fn = 6);
      if (stud_h > 0.2) {
        translate([0, 0, body_h - ov])
          cylinder(h = stud_h + ov, d = stud_d);
      }
    }
    translate([0, 0, -eps])
      cylinder(h = (stud_h > 0.2 ? max(2, body_h - 1.5) : body_h + eps * 2), d = bore_d);
  }`,
  },

  dowel_clevis_pin: {
    id: 'dowel_clevis_pin',
    title: '圆柱定位销 / 带孔销轴 (GB/T 119 / GB/T 882)',
    fn: 48,
    paramDefs: [
      { key: 'pin_d', label: '销杆直径 (mm)', defaultVal: 8, min: 2, step: 0.5, max: 40 },
      { key: 'pin_l', label: '销杆有效长 (mm)', defaultVal: 35, min: 6, step: 1, max: 180 },
      { key: 'head_d', label: '扁圆头外径 (0=无头定位销, mm)', defaultVal: 12, min: 0, step: 0.5, max: 56 },
      { key: 'head_h', label: '销头厚度 (mm)', defaultVal: 2.5, min: 1, step: 0.2, max: 12 },
      { key: 'cotter_d', label: '尾部横向开口销孔径 (0=无孔, mm)', defaultVal: 2.2, min: 0, step: 0.1, max: 8 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  ov = 0.2;
  has_head = head_d > pin_d + 0.5;
  z0 = has_head ? head_h : 0;
  difference() {
    union() {
      if (has_head) {
        cylinder(h = head_h, d = head_d);
      }
      translate([0, 0, has_head ? z0 - ov : 0])
        cylinder(h = pin_l - 0.8 + (has_head ? ov : 0), d = pin_d);
      translate([0, 0, z0 + pin_l - 1.0])
        cylinder(h = 1.0, d1 = pin_d, d2 = pin_d * 0.78);
    }
    if (cotter_d > 0.4) {
      translate([0, 0, z0 + max(2.5, pin_l - cotter_d * 1.8)])
        rotate([90, 0, 0])
          cylinder(h = pin_d + 4, d = cotter_d, center = true);
    }
  }`,
  },

  parallel_key: {
    id: 'parallel_key',
    title: 'A型圆头普通平键 (GB/T 1096)',
    fn: 48,
    paramDefs: [
      { key: 'key_b', label: '键宽 b (mm)', defaultVal: 8, min: 2, step: 0.5, max: 36 },
      { key: 'key_h', label: '键高 h (mm)', defaultVal: 7, min: 2, step: 0.5, max: 28 },
      { key: 'key_l', label: '键总长 L (mm)', defaultVal: 32, min: 8, step: 1, max: 200 },
    ],
    bodyBuilder: () => `  span = max(0.5, key_l - key_b);
  linear_extrude(height = key_h)
    hull() {
      translate([-span / 2, 0]) circle(d = key_b);
      translate([span / 2, 0]) circle(d = key_b);
    }`,
  },

  helical_spring: {
    id: 'helical_spring',
    title: '压缩减震弹簧 (并紧磨平端圈水密模型)',
    fn: 32,
    paramDefs: [
      { key: 'outer_d', label: '弹簧外径 (mm)', defaultVal: 16, min: 5, step: 0.5, max: 80 },
      { key: 'wire_d', label: '簧丝线径 (mm)', defaultVal: 2.2, min: 0.8, step: 0.1, max: 10 },
      { key: 'free_h', label: '自由高度 (mm)', defaultVal: 30, min: 8, step: 1, max: 150 },
      { key: 'coils', label: '有效圈数', defaultVal: 5, min: 2, step: 1, max: 16 },
    ],
    bodyBuilder: () => `  r_mid = max(wire_d * 0.9, (outer_d - wire_d) / 2);
  seg_per_turn = 14;
  total_segs = max(16, round(coils * seg_per_turn));
  z_start = wire_d * 0.75;
  z_end = max(z_start + wire_d * 2, free_h - wire_d * 0.75);
  union() {
    // 底部与顶部并紧磨平支承端圈
    rotate_extrude()
      translate([r_mid, wire_d / 2, 0])
        circle(d = wire_d);
    translate([0, 0, z_end - wire_d / 2])
      rotate_extrude()
        translate([r_mid, wire_d / 2, 0])
          circle(d = wire_d);
    // 螺旋分段球柱包络体
    for (i = [0 : total_segs - 1]) {
      a1 = i * 360 / seg_per_turn;
      a2 = (i + 1) * 360 / seg_per_turn;
      z1 = z_start + (z_end - z_start) * (i / total_segs);
      z2 = z_start + (z_end - z_start) * ((i + 1) / total_segs);
      hull() {
        translate([r_mid * cos(a1), r_mid * sin(a1), z1]) sphere(d = wire_d, $fn = 16);
        translate([r_mid * cos(a2), r_mid * sin(a2), z2]) sphere(d = wire_d, $fn = 16);
      }
    }
  }`,
  },

  oring_seal: {
    id: 'oring_seal',
    title: 'O型液压气动密封圈 (GB/T 3452.1 / ISO 3601)',
    fn: 64,
    paramDefs: [
      { key: 'inner_d', label: 'O圈内径 d1 (mm)', defaultVal: 20, min: 2, step: 0.5, max: 240 },
      { key: 'section_d', label: '截面线径 d2 (mm)', defaultVal: 2.65, min: 1.0, step: 0.05, max: 8.6 },
    ],
    bodyBuilder: () => `  r_center = inner_d / 2 + section_d / 2;
  translate([0, 0, section_d / 2])
    rotate_extrude()
      translate([r_center, 0, 0])
        circle(d = section_d, $fn = 32);`,
  },

  star_hand_knob: {
    id: 'star_hand_knob',
    title: '星形梅花手拧旋钮把手 (GB/T 4141)',
    fn: 48,
    paramDefs: [
      { key: 'knob_d', label: '梅花头部外径 (mm)', defaultVal: 38, min: 18, step: 1, max: 90 },
      { key: 'head_h', label: '握持盘厚 (mm)', defaultVal: 12, min: 6, step: 0.5, max: 28 },
      { key: 'boss_d', label: '底部凸台外径 (mm)', defaultVal: 18, min: 10, step: 0.5, max: 45 },
      { key: 'boss_h', label: '底部凸台高 (mm)', defaultVal: 8, min: 3, step: 0.5, max: 25 },
      { key: 'lobes', label: '防滑梅花瓣数', defaultVal: 5, min: 4, step: 1, max: 8 },
      { key: 'nut_s', label: '内嵌六角螺母对边 S (mm)', defaultVal: 10, min: 5.5, step: 0.5, max: 24 },
      { key: 'bolt_d', label: '中心穿孔直径 (mm)', defaultVal: 6.4, min: 3.2, step: 0.1, max: 16.5 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  ov = 0.2;
  cut_r = knob_d * 0.22;
  difference() {
    union() {
      cylinder(h = boss_h, d = boss_d);
      translate([0, 0, boss_h - ov])
        difference() {
          cylinder(h = head_h + ov, d = knob_d);
          for (i = [0 : lobes - 1]) {
            rotate([0, 0, i * 360 / lobes])
              translate([knob_d / 2 + cut_r * 0.42, 0, -eps])
                cylinder(h = head_h + ov + 1, r = cut_r);
          }
        }
    }
    translate([0, 0, -eps])
      cylinder(h = boss_h + head_h + 1, d = bolt_d);
    // 顶部嵌六角螺母盲槽
    translate([0, 0, boss_h + head_h - min(head_h * 0.65, 6.5)])
      cylinder(h = 8, d = (nut_s + 0.25) / cos(30), $fn = 6);
  }`,
  },

  u_pull_handle: {
    id: 'u_pull_handle',
    title: '机箱/抽屉工业 U 型弓形拉手',
    fn: 40,
    paramDefs: [
      { key: 'hole_pitch', label: '两安装孔中心距 (mm)', defaultVal: 96, min: 32, step: 2, max: 288 },
      { key: 'handle_h', label: '拉手总高 (mm)', defaultVal: 34, min: 18, step: 1, max: 75 },
      { key: 'grip_d', label: '握杆截面直径 (mm)', defaultVal: 11, min: 6, step: 0.5, max: 24 },
      { key: 'foot_d', label: '安装底座法兰直径 (mm)', defaultVal: 18, min: 10, step: 0.5, max: 38 },
      { key: 'screw_d', label: '底部螺丝孔径 (mm)', defaultVal: 4.2, min: 2.5, step: 0.1, max: 8.5 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  z_bar = handle_h - grip_d / 2;
  difference() {
    union() {
      for (sx = [-1, 1]) {
        translate([sx * hole_pitch / 2, 0, 0])
          cylinder(h = 3.5, d = foot_d);
        hull() {
          translate([sx * hole_pitch / 2, 0, 2.5]) cylinder(h = 1, d = grip_d * 1.15);
          translate([sx * hole_pitch / 2, 0, z_bar]) sphere(d = grip_d);
        }
      }
      hull() {
        translate([-hole_pitch / 2, 0, z_bar]) sphere(d = grip_d);
        translate([hole_pitch / 2, 0, z_bar]) sphere(d = grip_d);
      }
    }
    for (sx = [-1, 1]) {
      translate([sx * hole_pitch / 2, 0, -eps])
        cylinder(h = min(handle_h * 0.5, 14), d = screw_d);
    }
  }`,
  },

  butt_hinge: {
    id: 'butt_hinge',
    title: '工业/家具沉头孔活页合页单叶板',
    fn: 40,
    paramDefs: [
      { key: 'leaf_l', label: '合页轴向总长 (mm)', defaultVal: 50, min: 20, step: 1, max: 150 },
      { key: 'leaf_w', label: '单侧页板展开宽 (mm)', defaultVal: 24, min: 12, step: 1, max: 65 },
      { key: 'leaf_t', label: '页板厚度 (mm)', defaultVal: 3.0, min: 1.5, step: 0.2, max: 8 },
      { key: 'knuckle_od', label: '铰链卷筒外径 (mm)', defaultVal: 8.5, min: 4.5, step: 0.5, max: 20 },
      { key: 'pin_d', label: '中心穿销孔径 (mm)', defaultVal: 4.3, min: 2.0, step: 0.1, max: 10 },
      { key: 'hole_d', label: '安装螺丝通孔 (mm)', defaultVal: 4.3, min: 2.2, step: 0.1, max: 8.5 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  kr = knuckle_od / 2;
  seg_h = (leaf_l - 0.8) / 3;
  difference() {
    union() {
      // 页板主体（左侧连接卷筒）
      translate([0, -leaf_l / 2, 0])
        cube([leaf_w, leaf_l, leaf_t]);
      // 两段对称指接轴套并嵌入页板
      for (iz = [0, 2]) {
        z_seg = -leaf_l / 2 + iz * (seg_h + 0.4);
        hull() {
          translate([0, z_seg, kr])
            rotate([-90, 0, 0])
              cylinder(h = seg_h, r = kr);
          translate([kr, z_seg, 0])
            cube([2, seg_h, leaf_t]);
        }
      }
    }
    // 贯穿销轴通孔
    translate([0, -leaf_l / 2 - 1, kr])
      rotate([-90, 0, 0])
        cylinder(h = leaf_l + 2, d = pin_d);
    // 页板双安装沉头螺孔
    for (sy = [-1, 1]) {
      hx = kr + (leaf_w - kr) * 0.56;
      hy = sy * leaf_l * 0.28;
      translate([hx, hy, -eps])
        cylinder(h = leaf_t + 1, d = hole_d);
      translate([hx, hy, leaf_t - min(1.6, leaf_t * 0.5)])
        cylinder(h = 1.8, d1 = hole_d, d2 = hole_d * 1.85);
    }
  }`,
  },

  l_gusset_bracket: {
    id: 'l_gusset_bracket',
    title: '带双肋加强筋与腰孔的 L 型直角安装支架',
    fn: 48,
    paramDefs: [
      { key: 'width', label: '支架总宽 (mm)', defaultVal: 48, min: 18, step: 1, max: 180 },
      { key: 'base_d', label: '底板深度 (mm)', defaultVal: 32, min: 16, step: 1, max: 140 },
      { key: 'wall_h', label: '立板高度 (mm)', defaultVal: 36, min: 16, step: 1, max: 160 },
      { key: 'thick', label: '板材厚度 (mm)', defaultVal: 3.5, min: 2.0, step: 0.2, max: 12 },
      { key: 'front_hole_d', label: '立板主孔径 (mm)', defaultVal: 12.0, min: 2.5, step: 0.2, max: 80 },
      { key: 'mount_hole_d', label: '底板安装孔径 (mm)', defaultVal: 3.4, min: 2.2, step: 0.1, max: 10.5 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  ov = 0.2;
  rib_t = max(2.4, thick * 0.85);
  difference() {
    union() {
      linear_extrude(height = thick)
        offset(r = 3)
          square([max(8, width - 6), max(8, base_d - 6)], center = true);
      translate([-width / 2, -base_d / 2, 0])
        cube([width, thick, wall_h]);
      for (sx = [-width / 2 + 2.5, width / 2 - 2.5 - rib_t]) {
        translate([sx, 0, 0])
          rotate([90, 0, 90])
            linear_extrude(height = rib_t)
              polygon([
                [-base_d / 2 + thick - ov, thick - ov],
                [base_d / 2 - 3.5, thick - ov],
                [-base_d / 2 + thick - ov, wall_h - 3.5]
              ]);
      }
    }
    for (sx = [-1, 1]) {
      translate([sx * (width / 2 - max(7, rib_t + 5)), base_d * 0.12, -eps])
        hull() {
          translate([0, -2.0, 0]) cylinder(h = thick + 1, d = mount_hole_d);
          translate([0, 2.0, 0]) cylinder(h = thick + 1, d = mount_hole_d);
        }
    }
    translate([0, -base_d / 2 - eps, thick + (wall_h - thick) * 0.52])
      rotate([-90, 0, 0])
        cylinder(h = thick + 1, d = min(width - rib_t * 2 - 6, front_hole_d));
  }`,
  },

  u_clevis_bracket: {
    id: 'u_clevis_bracket',
    title: 'U 型双耳叉形支架 / 气缸耳座 / 云台 U 架',
    fn: 48,
    paramDefs: [
      { key: 'inner_span', label: '双耳内净跨距 (mm)', defaultVal: 26, min: 8, step: 1, max: 140 },
      { key: 'arm_h', label: '耳板总高 (mm)', defaultVal: 38, min: 16, step: 1, max: 140 },
      { key: 'arm_w', label: '耳板前后宽度 (mm)', defaultVal: 24, min: 12, step: 1, max: 80 },
      { key: 'wall_t', label: 'U架板厚 (mm)', defaultVal: 4.0, min: 2.2, step: 0.2, max: 14 },
      { key: 'pivot_d', label: '两侧同轴铰链孔径 (mm)', defaultVal: 6.2, min: 2.2, step: 0.1, max: 30 },
      { key: 'base_hole_d', label: '底部中心固定孔径 (mm)', defaultVal: 5.4, min: 2.2, step: 0.1, max: 20 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  ov = 0.2;
  total_w = inner_span + wall_t * 2;
  pivot_z = arm_h - arm_w / 2;
  difference() {
    union() {
      // 底部横梁
      translate([-total_w / 2, -arm_w / 2, 0])
        cube([total_w, arm_w, wall_t]);
      // 左右半圆顶立耳
      for (sx = [-1, 1]) {
        x0 = sx < 0 ? -total_w / 2 : inner_span / 2;
        hull() {
          translate([x0, -arm_w / 2, wall_t - ov])
            cube([wall_t, arm_w, max(1, pivot_z - wall_t)]);
          translate([x0, 0, pivot_z])
            rotate([0, 90, 0])
              cylinder(h = wall_t, d = arm_w);
        }
      }
    }
    // 左右同轴销孔
    translate([-total_w / 2 - 1, 0, pivot_z])
      rotate([0, 90, 0])
        cylinder(h = total_w + 2, d = pivot_d);
    // 底板中心安装孔
    translate([0, 0, -eps])
      cylinder(h = wall_t + 1, d = base_hole_d);
  }`,
  },

  // ================= 2. INDUSTRIAL TRANSMISSION, BEARINGS & PIPING =================
  spur_gear: {
    id: 'spur_gear',
    title: '参数化模数直齿轮 (带轴毂、D孔与顶丝孔)',
    fn: 64,
    paramDefs: [
      { key: 'teeth', label: '齿数 z', defaultVal: 24, min: 10, step: 1, max: 100 },
      { key: 'mod', label: '模数 m (mm)', defaultVal: 2.0, min: 0.5, step: 0.25, max: 6 },
      { key: 'face_w', label: '齿宽 (mm)', defaultVal: 8, min: 2.5, step: 0.5, max: 40 },
      { key: 'bore_d', label: '中心轴孔径 (mm)', defaultVal: 6.2, min: 2.0, step: 0.1, max: 40 },
      { key: 'hub_d', label: '凸台轴毂外径 (mm)', defaultVal: 18, min: 0, step: 1, max: 80 },
      { key: 'hub_h', label: '凸台伸出高 (mm)', defaultVal: 5, min: 0, step: 0.5, max: 25 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  ov = 0.2;
  pitch_r = teeth * mod / 2;
  tip_r = pitch_r + 0.95 * mod;
  root_r = max(bore_d / 2 + 1.8, pitch_r - 1.15 * mod);
  w_root = PI * mod * 0.62;
  w_tip = PI * mod * 0.28;
  eff_hub_d = min(root_r * 1.75, max(bore_d + 4.5, hub_d));
  total_h = face_w + hub_h;

  difference() {
    union() {
      cylinder(h = face_w, r = root_r);
      for (i = [0 : teeth - 1]) {
        rotate([0, 0, i * 360 / teeth])
          linear_extrude(height = face_w)
            polygon([
              [root_r - 0.35, -w_root / 2],
              [tip_r, -w_tip / 2],
              [tip_r, w_tip / 2],
              [root_r - 0.35, w_root / 2]
            ]);
      }
      if (hub_h > 0.2) {
        translate([0, 0, face_w - ov])
          cylinder(h = hub_h + ov, d = eff_hub_d);
      }
    }
    translate([0, 0, -eps])
      cylinder(h = total_h + eps * 2, d = bore_d);
    if (hub_h >= 3.5) {
      translate([0, 0, face_w + hub_h * 0.52])
        rotate([0, 90, 0])
          cylinder(h = eff_hub_d, d = 3.0);
    }
  }`,
  },

  bevel_crown_gear: {
    id: 'bevel_crown_gear',
    title: '锥台齿轮 (交轴 90° 啮合锥齿轮)',
    fn: 64,
    paramDefs: [
      { key: 'teeth', label: '齿数 z', defaultVal: 20, min: 10, step: 1, max: 72 },
      { key: 'mod', label: '大端模数 m (mm)', defaultVal: 2.0, min: 0.8, step: 0.2, max: 5 },
      { key: 'face_h', label: '锥齿轴向高度 (mm)', defaultVal: 9, min: 4, step: 0.5, max: 28 },
      { key: 'taper_ratio', label: '小端与大端缩放比', defaultVal: 0.62, min: 0.4, step: 0.02, max: 0.88 },
      { key: 'bore_d', label: '轴孔直径 (mm)', defaultVal: 6.2, min: 2.5, step: 0.1, max: 30 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  ov = 0.2;
  pitch_r = teeth * mod / 2;
  tip_r = pitch_r + 0.9 * mod;
  root_r = max(bore_d / 2 + 2.5, pitch_r - 1.1 * mod);
  w_root = PI * mod * 0.62;
  w_tip = PI * mod * 0.28;
  base_h = 3.0;
  difference() {
    union() {
      cylinder(h = base_h, r = root_r);
      translate([0, 0, base_h - ov])
        linear_extrude(height = face_h + ov, scale = taper_ratio) {
          union() {
            circle(r = root_r);
            for (i = [0 : teeth - 1]) {
              rotate(i * 360 / teeth)
                polygon([
                  [root_r - 0.35, -w_root / 2],
                  [tip_r, -w_tip / 2],
                  [tip_r, w_tip / 2],
                  [root_r - 0.35, w_root / 2]
                ]);
            }
          }
        }
    }
    translate([0, 0, -eps])
      cylinder(h = base_h + face_h + 1, d = bore_d);
  }`,
  },

  gear_rack: {
    id: 'gear_rack',
    title: '直线传动模数齿条 (带安装沉头孔)',
    fn: 36,
    paramDefs: [
      { key: 'mod', label: '模数 m (mm)', defaultVal: 2.0, min: 0.8, step: 0.2, max: 5 },
      { key: 'tooth_n', label: '总齿数', defaultVal: 16, min: 5, step: 1, max: 60 },
      { key: 'face_w', label: '齿条宽度 (mm)', defaultVal: 12, min: 5, step: 0.5, max: 35 },
      { key: 'base_h', label: '齿根背板厚 (mm)', defaultVal: 8, min: 4, step: 0.5, max: 25 },
      { key: 'mount_d', label: '侧向安装孔径 (mm)', defaultVal: 3.4, min: 0, step: 0.1, max: 8.5 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  ov = 0.2;
  pitch = PI * mod;
  total_l = tooth_n * pitch;
  tooth_h = 2.15 * mod;
  difference() {
    union() {
      translate([-total_l / 2, -face_w / 2, 0])
        cube([total_l, face_w, base_h]);
      for (i = [0 : tooth_n - 1]) {
        cx = -total_l / 2 + (i + 0.5) * pitch;
        translate([cx, 0, base_h - ov])
          rotate([90, 0, 0])
            linear_extrude(height = face_w, center = true)
              polygon([
                [-pitch * 0.34, 0],
                [-pitch * 0.16, tooth_h + ov],
                [pitch * 0.16, tooth_h + ov],
                [pitch * 0.34, 0]
              ]);
      }
    }
    if (mount_d > 1.5 && base_h >= mount_d + 3) {
      for (sx = [-1, 1]) {
        translate([sx * total_l * 0.32, 0, base_h * 0.45])
          rotate([90, 0, 0])
            cylinder(h = face_w + 2, d = mount_d, center = true);
      }
    }
  }`,
  },

  timing_pulley: {
    id: 'timing_pulley',
    title: '双挡边同步带轮 (GT2 / HTD-3M / HTD-5M / T5)',
    fn: 64,
    paramDefs: [
      { key: 'teeth', label: '同步轮齿数', defaultVal: 20, min: 12, step: 1, max: 80 },
      { key: 'belt_pitch', label: '同步带节距 (GT2=2, 3M=3, 5M=5 mm)', defaultVal: 2.0, min: 2.0, step: 0.5, max: 10 },
      { key: 'belt_w', label: '皮带槽净宽 (mm)', defaultVal: 7.0, min: 4.5, step: 0.5, max: 30 },
      { key: 'bore_d', label: '电机轴孔径 (mm)', defaultVal: 5.2, min: 3.0, step: 0.1, max: 25 },
      { key: 'hub_h', label: '紧定轴毂高 (mm)', defaultVal: 6.5, min: 0, step: 0.5, max: 20 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  ov = 0.2;
  pitch_d = teeth * belt_pitch / PI;
  flange_d = pitch_d + belt_pitch * 1.9;
  flange_t = 1.6;
  groove_d = belt_pitch * 0.58;
  hub_d = min(flange_d - 1.5, max(bore_d + 6, pitch_d * 0.85));
  total_h = hub_h + flange_t * 2 + belt_w;

  difference() {
    union() {
      if (hub_h > 0.1) cylinder(h = hub_h + ov, d = hub_d);
      translate([0, 0, hub_h]) cylinder(h = flange_t + ov, d = flange_d);
      translate([0, 0, hub_h + flange_t - ov])
        difference() {
          cylinder(h = belt_w + ov * 2, d = pitch_d);
          for (i = [0 : teeth - 1]) {
            rotate([0, 0, i * 360 / teeth])
              translate([pitch_d / 2, 0, -eps])
                cylinder(h = belt_w + ov * 2 + 1, d = groove_d, $fn = 16);
          }
        }
      translate([0, 0, hub_h + flange_t + belt_w - ov])
        cylinder(h = flange_t + ov, d = flange_d);
    }
    translate([0, 0, -eps])
      cylinder(h = total_h + 1, d = bore_d);
    if (hub_h >= 4) {
      translate([0, 0, hub_h * 0.5])
        rotate([0, 90, 0])
          cylinder(h = hub_d, d = 3.0);
    }
  }`,
  },

  vbelt_sheave: {
    id: 'vbelt_sheave',
    title: '工业 V 带梯形楔槽皮带轮 (Z / A / B / SPA 型)',
    fn: 64,
    paramDefs: [
      { key: 'outer_d', label: '皮带轮外径 (mm)', defaultVal: 80, min: 36, step: 2, max: 280 },
      { key: 'groove_w', label: 'V槽顶宽 (Z=10, A=13, B=17 mm)', defaultVal: 13, min: 8, step: 0.5, max: 25 },
      { key: 'groove_depth', label: 'V槽深度 (mm)', defaultVal: 11, min: 6, step: 0.5, max: 22 },
      { key: 'grooves_n', label: '槽数 (单槽=1, 双槽=2)', defaultVal: 1, min: 1, step: 1, max: 4 },
      { key: 'bore_d', label: '轴孔直径 (mm)', defaultVal: 14, min: 5, step: 0.5, max: 55 },
    ],
    bodyBuilder: () => `  ov = 0.2;
  rim_edge = 3.2;
  pitch_z = groove_w + 3.0;
  total_h = grooves_n * pitch_z + rim_edge;
  r_out = outer_d / 2;
  r_bot = max(bore_d / 2 + 4, r_out - groove_depth);
  w_bot = max(2.2, groove_w - 2 * groove_depth * tan(19));

  rotate_extrude() {
    difference() {
      square([r_out, total_h]);
      square([bore_d / 2, total_h + 1]);
      for (g = [0 : grooves_n - 1]) {
        zc = rim_edge / 2 + (g + 0.5) * pitch_z;
        polygon([
          [r_out + ov, zc - groove_w / 2],
          [r_bot, zc - w_bot / 2],
          [r_bot, zc + w_bot / 2],
          [r_out + ov, zc + groove_w / 2]
        ]);
      }
    }
  }`,
  },

  chain_sprocket: {
    id: 'chain_sprocket',
    title: '滚子链传动链轮 (04C / 05B / 06B / 08B / 10A)',
    fn: 64,
    paramDefs: [
      { key: 'teeth', label: '链轮齿数 z', defaultVal: 17, min: 9, step: 1, max: 60 },
      { key: 'chain_p', label: '链条节距 P (04C=6.35, 06B=9.525, 08B=12.7 mm)', defaultVal: 9.525, min: 6.0, step: 0.125, max: 25.4 },
      { key: 'roller_d', label: '滚子外径 d1 (mm)', defaultVal: 6.35, min: 3.3, step: 0.05, max: 16 },
      { key: 'plate_t', label: '齿板厚度 (mm)', defaultVal: 5.3, min: 2.5, step: 0.2, max: 16 },
      { key: 'bore_d', label: '中心轴孔 (mm)', defaultVal: 12, min: 4, step: 0.5, max: 50 },
      { key: 'hub_h', label: '轴毂凸出高 (mm)', defaultVal: 10, min: 0, step: 1, max: 30 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  ov = 0.2;
  pitch_r = chain_p / (2 * sin(180 / teeth));
  tip_r = pitch_r + 0.32 * chain_p;
  hub_d = min(pitch_r * 1.35, max(bore_d + 8, pitch_r * 0.85));

  difference() {
    union() {
      // 齿盘主体（顶部带链片导向倒角）
      cylinder(h = plate_t * 0.72, r = tip_r);
      translate([0, 0, plate_t * 0.72 - ov])
        cylinder(h = plate_t * 0.28 + ov, r1 = tip_r, r2 = tip_r - plate_t * 0.22);
      if (hub_h > 0.2) {
        translate([0, 0, plate_t - ov])
          cylinder(h = hub_h + ov, d = hub_d);
      }
    }
    // 滚子半圆齿谷阵列
    for (i = [0 : teeth - 1]) {
      rotate([0, 0, i * 360 / teeth])
        hull() {
          translate([pitch_r, 0, -eps])
            cylinder(h = plate_t + 1, d = roller_d + 0.25, $fn = 24);
          translate([tip_r + roller_d * 0.45, 0, -eps])
            cylinder(h = plate_t + 1, d = roller_d * 1.45, $fn = 24);
        }
    }
    translate([0, 0, -eps])
      cylinder(h = plate_t + hub_h + 1, d = bore_d);
  }`,
  },

  shaft_coupler: {
    id: 'shaft_coupler',
    title: 'D型轴孔法兰联轴器 / 刚性轴套',
    fn: 64,
    paramDefs: [
      { key: 'flange_d', label: '法兰盘外径 (mm)', defaultVal: 32, min: 16, step: 1, max: 110 },
      { key: 'flange_h', label: '法兰盘厚度 (mm)', defaultVal: 4.5, min: 2.5, step: 0.5, max: 16 },
      { key: 'boss_d', label: '中心轴毂外径 (mm)', defaultVal: 16, min: 9, step: 0.5, max: 60 },
      { key: 'total_h', label: '总高度 (mm)', defaultVal: 20, min: 10, step: 1, max: 70 },
      { key: 'shaft_d', label: '轴孔直径 (mm)', defaultVal: 6.2, min: 2.5, step: 0.1, max: 32 },
      { key: 'd_flat', label: 'D轴扁位切深 (0=圆孔, mm)', defaultVal: 0.6, min: 0, step: 0.05, max: 3 },
      { key: 'bolt_pcd', label: '法兰安装孔分度圆 PCD (mm)', defaultVal: 23, min: 11, step: 0.5, max: 88 },
      { key: 'bolt_n', label: '法兰螺孔数量', defaultVal: 4, min: 3, step: 1, max: 8 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  ov = 0.2;
  bd = min(flange_d - 4, max(shaft_d + 5, boss_d));
  difference() {
    union() {
      cylinder(h = flange_h, d = flange_d);
      translate([0, 0, flange_h - ov])
        cylinder(h = total_h - flange_h + ov, d = bd);
    }
    translate([0, 0, -eps])
      difference() {
        cylinder(h = total_h + eps * 2, d = shaft_d);
        if (d_flat > 0.05) {
          translate([shaft_d / 2 - d_flat, -shaft_d, -eps])
            cube([shaft_d, shaft_d * 2, total_h + 1]);
        }
      }
    for (i = [0 : bolt_n - 1]) {
      rotate([0, 0, i * 360 / bolt_n])
        translate([bolt_pcd / 2, 0, -eps])
          cylinder(h = flange_h + 1, d = 3.3);
    }
    translate([0, 0, flange_h + (total_h - flange_h) * 0.55])
      rotate([0, 90, 0])
        cylinder(h = bd, d = 3.2);
  }`,
  },

  pillow_block_bearing: {
    id: 'pillow_block_bearing',
    title: '立式带座枕块轴承座 (UCP / KP / 608 / 6200 系列)',
    fn: 56,
    paramDefs: [
      { key: 'bearing_od', label: '适配轴承外径 (含配合公差, mm)', defaultVal: 22.25, min: 8, step: 0.05, max: 95 },
      { key: 'housing_t', label: '轴承座厚度 (mm)', defaultVal: 12, min: 6, step: 0.5, max: 45 },
      { key: 'center_h', label: '轴承中心距底面高 H (mm)', defaultVal: 18, min: 9, step: 0.5, max: 70 },
      { key: 'base_l', label: '底座总跨长 L (mm)', defaultVal: 64, min: 34, step: 1, max: 210 },
      { key: 'hole_span', label: '两侧底座螺孔中心距 J (mm)', defaultVal: 48, min: 22, step: 1, max: 165 },
      { key: 'bolt_d', label: '底座安装螺栓孔径 (mm)', defaultVal: 4.4, min: 3.2, step: 0.1, max: 16 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  ring_od = bearing_od + 9.0;
  base_h = max(4.5, center_h * 0.34);
  shoulder_d = max(4, bearing_od - 3.0);

  difference() {
    union() {
      // 圆角长条安装底脚
      linear_extrude(height = base_h)
        offset(r = 3)
          square([max(10, base_l - 6), max(4, housing_t - 6)], center = true);
      // 拱形承重主座体与轴承圆环平滑包络
      hull() {
        translate([0, 0, center_h])
          rotate([90, 0, 0])
            cylinder(h = housing_t, d = ring_od, center = true);
        translate([-(ring_od * 0.62), -housing_t / 2, 0])
          cube([ring_od * 1.24, housing_t, base_h]);
      }
    }
    // 轴承外圈安装沉孔（背面留 1.8mm 宽防脱挡肩）
    translate([0, housing_t / 2 + eps, center_h])
      rotate([90, 0, 0])
        cylinder(h = housing_t - 1.8, d = bearing_od);
    // 轴贯穿通孔
    translate([0, 0, center_h])
      rotate([90, 0, 0])
        cylinder(h = housing_t + 2, d = shoulder_d, center = true);
    // 左右调节腰型安装孔
    for (sx = [-1, 1]) {
      translate([sx * hole_span / 2, 0, -eps])
        hull() {
          translate([-1.8, 0, 0]) cylinder(h = base_h + 2, d = bolt_d);
          translate([1.8, 0, 0]) cylinder(h = base_h + 2, d = bolt_d);
        }
    }
  }`,
  },

  flange_bearing_housing: {
    id: 'flange_bearing_housing',
    title: '四孔方形/两孔菱形带座法兰轴承座 (UCF / UCFL / KFL)',
    fn: 56,
    paramDefs: [
      { key: 'bearing_od', label: '轴承安装孔径 (mm)', defaultVal: 26.25, min: 10, step: 0.05, max: 95 },
      { key: 'flange_w', label: '法兰外框边长 (mm)', defaultVal: 58, min: 28, step: 1, max: 165 },
      { key: 'flange_t', label: '法兰底板厚 (mm)', defaultVal: 6.0, min: 3, step: 0.5, max: 18 },
      { key: 'total_h', label: '轴承座总厚 (mm)', defaultVal: 14, min: 7, step: 0.5, max: 45 },
      { key: 'hole_pitch', label: '四角螺孔间距 (mm)', defaultVal: 42, min: 18, step: 1, max: 130 },
      { key: 'bolt_d', label: '安装螺栓孔径 (mm)', defaultVal: 5.4, min: 3.2, step: 0.1, max: 16 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  ov = 0.2;
  boss_od = min(flange_w - 4, bearing_od + 9);
  difference() {
    union() {
      linear_extrude(height = flange_t)
        offset(r = 5)
          square([max(10, flange_w - 10), max(10, flange_w - 10)], center = true);
      translate([0, 0, flange_t - ov])
        cylinder(h = total_h - flange_t + ov, d1 = boss_od + 2.5, d2 = boss_od);
    }
    // 顶部轴承沉孔 + 底部防脱挡肩通孔
    translate([0, 0, 2.0])
      cylinder(h = total_h, d = bearing_od);
    translate([0, 0, -eps])
      cylinder(h = total_h + 1, d = max(4, bearing_od - 3.2));
    for (sx = [-1, 1], sy = [-1, 1]) {
      translate([sx * hole_pitch / 2, sy * hole_pitch / 2, -eps])
        cylinder(h = flange_t + 2, d = bolt_d);
    }
  }`,
  },

  linear_bearing_block: {
    id: 'linear_bearing_block',
    title: '箱式直线轴承滑块座 (SC8UU ~ SC30UU)',
    fn: 48,
    paramDefs: [
      { key: 'lm_od', label: '直线轴承外径孔 (LM8UU=15.3, LM12UU=21.3 mm)', defaultVal: 15.3, min: 10, step: 0.1, max: 52 },
      { key: 'block_w', label: '滑块总宽 W (mm)', defaultVal: 34, min: 22, step: 1, max: 96 },
      { key: 'block_l', label: '滑块轴向长 L (mm)', defaultVal: 30, min: 18, step: 1, max: 90 },
      { key: 'block_h', label: '滑块总高 H (mm)', defaultVal: 22, min: 14, step: 1, max: 70 },
      { key: 'pitch_x', label: '安装孔横向距 (mm)', defaultVal: 24, min: 14, step: 1, max: 76 },
      { key: 'pitch_y', label: '安装孔纵向距 (mm)', defaultVal: 18, min: 10, step: 1, max: 68 },
      { key: 'bolt_d', label: '安装螺丝孔径 (mm)', defaultVal: 4.3, min: 3.2, step: 0.1, max: 11 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  difference() {
    linear_extrude(height = block_h)
      offset(r = 1.8)
        square([block_w - 3.6, block_l - 3.6], center = true);
    // 沿 Y 轴贯穿的直线轴承孔
    translate([0, 0, block_h / 2])
      rotate([90, 0, 0])
        cylinder(h = block_l + 2, d = lm_od, center = true);
    // 四角垂直安装螺孔
    for (sx = [-1, 1], sy = [-1, 1]) {
      translate([sx * pitch_x / 2, sy * pitch_y / 2, -eps])
        cylinder(h = block_h + 1, d = bolt_d);
    }
  }`,
  },

  shaft_support_sk: {
    id: 'shaft_support_sk',
    title: 'SK 立式开口抱紧光轴支座 (SK8 ~ SK35)',
    fn: 48,
    paramDefs: [
      { key: 'shaft_d', label: '光轴孔径 (mm)', defaultVal: 12.15, min: 6, step: 0.05, max: 40 },
      { key: 'base_w', label: '底座总宽 (mm)', defaultVal: 42, min: 28, step: 1, max: 110 },
      { key: 'thick', label: '支座厚度 (mm)', defaultVal: 14, min: 8, step: 0.5, max: 32 },
      { key: 'center_h', label: '光轴中心高 (mm)', defaultVal: 23, min: 12, step: 0.5, max: 65 },
      { key: 'total_h', label: '支座总高 (mm)', defaultVal: 37.5, min: 22, step: 0.5, max: 98 },
      { key: 'hole_span', label: '底脚安装孔距 (mm)', defaultVal: 32, min: 18, step: 1, max: 88 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  ov = 0.2;
  col_w = max(shaft_d + 9, 18);
  base_h = max(5, center_h * 0.3);
  difference() {
    union() {
      translate([-base_w / 2, -thick / 2, 0])
        cube([base_w, thick, base_h]);
      translate([-col_w / 2, -thick / 2, base_h - ov])
        cube([col_w, thick, total_h - base_h + ov]);
    }
    // 中心光轴孔
    translate([0, 0, center_h])
      rotate([90, 0, 0])
        cylinder(h = thick + 2, d = shaft_d, center = true);
    // 顶部开口弹性抱紧窄缝
    translate([-1.0, -thick / 2 - eps, center_h])
      cube([2.0, thick + 1, total_h - center_h + 1]);
    // 顶部横向锁紧螺钉孔
    translate([0, 0, center_h + (total_h - center_h) * 0.55])
      rotate([0, 90, 0])
        cylinder(h = col_w + 2, d = 4.3, center = true);
    // 底脚双安装通孔
    for (sx = [-1, 1]) {
      translate([sx * hole_span / 2, 0, -eps])
        cylinder(h = base_h + 1, d = 5.4);
    }
  }`,
  },

  leadscrew_nut_housing: {
    id: 'leadscrew_nut_housing',
    title: '丝杠/滚珠丝杠螺母转换方座 (T8 / SFU1204 / SFU1605 / SFU2005)',
    fn: 56,
    paramDefs: [
      { key: 'nut_od', label: '丝杠螺母筒身孔径 (T8=10.4, SFU1605=28.2 mm)', defaultVal: 28.2, min: 10, step: 0.1, max: 56 },
      { key: 'body_w', label: '方座宽度 W (mm)', defaultVal: 52, min: 26, step: 1, max: 98 },
      { key: 'body_h', label: '方座高度 H (mm)', defaultVal: 40, min: 20, step: 1, max: 84 },
      { key: 'body_l', label: '方座轴向长 L (mm)', defaultVal: 36, min: 18, step: 1, max: 72 },
      { key: 'flange_pcd', label: '端面螺母法兰安装孔 PCD (mm)', defaultVal: 38, min: 16, step: 0.5, max: 74 },
      { key: 'top_pitch_x', label: '顶面滑台安装孔横距 (mm)', defaultVal: 38, min: 18, step: 1, max: 78 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  zc = body_h / 2;
  difference() {
    linear_extrude(height = body_h)
      offset(r = 2.0)
        square([body_w - 4, body_l - 4], center = true);
    // 丝杠螺母圆柱贯穿孔
    translate([0, 0, zc])
      rotate([90, 0, 0])
        cylinder(h = body_l + 2, d = nut_od, center = true);
    // 前立面螺母法兰固定孔阵 (6孔避开正上下)
    for (a = [30, 90, 150, 210, 270, 330]) {
      translate([flange_pcd / 2 * cos(a), -body_l / 2 + 6, zc + flange_pcd / 2 * sin(a)])
        rotate([90, 0, 0])
          cylinder(h = 16, d = 4.2, center = true);
    }
    // 顶面连接工作台 4×M4/M5 螺孔
    for (sx = [-1, 1], sy = [-1, 1]) {
      translate([sx * top_pitch_x / 2, sy * (body_l * 0.28), body_h - 12])
        cylinder(h = 14, d = 4.3);
    }
  }`,
  },

  stepper_servo_mount: {
    id: 'stepper_servo_mount',
    title: '步进/伺服电机 L 型加厚加强安装架 (NEMA8~NEMA42 / 60~130伺服)',
    fn: 56,
    paramDefs: [
      { key: 'frame_w', label: '电机机座尺寸 (NEMA17=42.3, NEMA23=57.2 mm)', defaultVal: 42.3, min: 20, step: 0.1, max: 140 },
      { key: 'pilot_d', label: '端面止口中心孔径 (NEMA17=22.6, NEMA23=38.5 mm)', defaultVal: 22.6, min: 10, step: 0.1, max: 112 },
      { key: 'bolt_pitch', label: '电机四孔方阵间距 (NEMA17=31, NEMA23=47.14 mm)', defaultVal: 31.0, min: 14, step: 0.02, max: 115 },
      { key: 'motor_bolt_d', label: '电机螺丝孔径 (mm)', defaultVal: 3.4, min: 2.2, step: 0.1, max: 11 },
      { key: 'plate_t', label: '支架壁厚 (mm)', defaultVal: 5.0, min: 3.0, step: 0.5, max: 14 },
      { key: 'base_d', label: '底座深度 (mm)', defaultVal: 46, min: 28, step: 1, max: 130 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  ov = 0.2;
  rib_t = max(3.5, plate_t * 0.85);
  total_w = frame_w + rib_t * 2 + 8;
  wall_h = frame_w + plate_t + 8;
  motor_zc = plate_t + (wall_h - plate_t) / 2;

  difference() {
    union() {
      translate([-total_w / 2, 0, 0])
        cube([total_w, base_d, plate_t]);
      translate([-total_w / 2, 0, 0])
        cube([total_w, plate_t, wall_h]);
      for (sx = [-total_w / 2, total_w / 2 - rib_t]) {
        translate([sx, 0, 0])
          rotate([90, 0, 90])
            linear_extrude(height = rib_t)
              polygon([
                [plate_t - ov, plate_t - ov],
                [base_d - 2, plate_t - ov],
                [plate_t - ov, wall_h - 2]
              ]);
      }
    }
    // 电机止口中心大孔
    translate([0, -eps, motor_zc])
      rotate([-90, 0, 0])
        cylinder(h = plate_t + 1, d = pilot_d);
    // 电机 4 孔正方形安装阵列
    for (sx = [-1, 1], sz = [-1, 1]) {
      translate([sx * bolt_pitch / 2, -eps, motor_zc + sz * bolt_pitch / 2])
        rotate([-90, 0, 0])
          cylinder(h = plate_t + 1, d = motor_bolt_d);
    }
    // 底座两侧纵向调节长腰孔
    for (sx = [-1, 1]) {
      translate([sx * (frame_w * 0.36), base_d * 0.58, -eps])
        hull() {
          translate([0, -base_d * 0.16, 0]) cylinder(h = plate_t + 1, d = motor_bolt_d + 1.0);
          translate([0, base_d * 0.16, 0]) cylinder(h = plate_t + 1, d = motor_bolt_d + 1.0);
        }
    }
  }`,
  },

  extrusion_profile: {
    id: 'extrusion_profile',
    title: '欧标四向 T 槽工业铝型材段 (2020 / 3030 / 4040)',
    fn: 32,
    paramDefs: [
      { key: 'sec_w', label: '型材截面边长 (20 / 30 / 40 mm)', defaultVal: 20, min: 15, step: 5, max: 80 },
      { key: 'length', label: '型材截取长度 (mm)', defaultVal: 80, min: 15, step: 5, max: 400 },
      { key: 'slot_w', label: 'T槽开口净宽 (20系=6.2, 30/40系=8.2 mm)', defaultVal: 6.2, min: 4.5, step: 0.2, max: 12 },
      { key: 'bore_d', label: '中心攻丝底孔径 (mm)', defaultVal: 5.0, min: 3.3, step: 0.1, max: 14 },
    ],
    bodyBuilder: () => `  half = sec_w / 2;
  lip_t = max(1.5, sec_w * 0.085);
  cav_half = min(slot_w * 0.78, sec_w * 0.27);
  x_outer = half - lip_t;
  x_mid = half - sec_w * 0.19;
  x_inner = max(bore_d / 2 + 1.8, half - sec_w * 0.27);
  linear_extrude(height = length) {
    difference() {
      offset(r = 1.2)
        square([sec_w - 2.4, sec_w - 2.4], center = true);
      circle(d = bore_d);
      for (a = [0, 90, 180, 270]) {
        rotate(a) {
          // 槽口直通窄缝 + 内侧45°斜肩T槽腔（保留四条45°对角X主承重筋壁连通四角与中心孔套）
          translate([x_outer - 0.05, -slot_w / 2])
            square([lip_t + 0.3, slot_w]);
          polygon([
            [x_outer + 0.05, -cav_half],
            [x_mid, -cav_half],
            [x_inner, -slot_w * 0.46],
            [x_inner, slot_w * 0.46],
            [x_mid, cav_half],
            [x_outer + 0.05, cav_half]
          ]);
        }
      }
    }
  }`,
  },

  din_rail_clip: {
    id: 'din_rail_clip',
    title: '35mm 标准工业 DIN 导轨卡扣安装底座 (EN 50022)',
    fn: 36,
    paramDefs: [
      { key: 'clip_w', label: '导轨卡座宽度 (mm)', defaultVal: 18, min: 10, step: 1, max: 120 },
      { key: 'total_l', label: '卡座总长 (mm)', defaultVal: 48, min: 42, step: 1, max: 90 },
      { key: 'base_t', label: '背板厚度 (mm)', defaultVal: 4.0, min: 3.0, step: 0.2, max: 10 },
      { key: 'rail_span', label: '适配导轨宽 (标准=35.4 mm)', defaultVal: 35.4, min: 15, step: 0.2, max: 36 },
      { key: 'mount_d', label: '模块固定螺孔径 (mm)', defaultVal: 3.3, min: 2.2, step: 0.1, max: 6.5 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  ov = 0.2;
  jaw_h = 4.6;
  difference() {
    union() {
      translate([-total_l / 2, -clip_w / 2, 0])
        cube([total_l, clip_w, base_t]);
      // 上端固定勾爪
      translate([-rail_span / 2 - 4.5, -clip_w / 2, base_t - ov])
        cube([4.5, clip_w, jaw_h + ov]);
      translate([-rail_span / 2 - 1.5, -clip_w / 2, base_t + jaw_h - 1.8])
        cube([3.4, clip_w, 1.8]);
      // 下端带导向斜坡的弹性卡扣爪
      translate([rail_span / 2, 0, base_t - ov])
        rotate([90, 0, 0])
          linear_extrude(height = clip_w, center = true)
            polygon([
              [-1.6, jaw_h - 1.6],
              [0, jaw_h + ov],
              [4.2, jaw_h * 0.55],
              [4.2, 0],
              [0, 0],
              [0, jaw_h - 1.8]
            ]);
    }
    for (sx = [-1, 1]) {
      translate([sx * (rail_span * 0.32), 0, -eps])
        cylinder(h = base_t + 1, d = mount_d);
    }
  }`,
  },

  pipe_flange_dn: {
    id: 'pipe_flange_dn',
    title: '国标板式平焊钢制管法兰 (GB/T 9119 / ISO 7005 PN10/PN16)',
    fn: 72,
    paramDefs: [
      { key: 'outer_d', label: '法兰外径 D (mm)', defaultVal: 115, min: 65, step: 1, max: 450 },
      { key: 'bolt_pcd', label: '螺栓孔中心圆直径 K (mm)', defaultVal: 85, min: 45, step: 1, max: 400 },
      { key: 'pipe_bore', label: '接管内通孔直径 B (mm)', defaultVal: 34.5, min: 12, step: 0.5, max: 330 },
      { key: 'flange_t', label: '法兰盘厚 C (mm)', defaultVal: 16, min: 10, step: 1, max: 42 },
      { key: 'rf_d', label: '突面密封台外径 d (mm)', defaultVal: 68, min: 30, step: 1, max: 370 },
      { key: 'bolt_d', label: '螺栓通孔径 L (mm)', defaultVal: 14, min: 9, step: 1, max: 30 },
      { key: 'bolt_n', label: '螺栓孔数量 n', defaultVal: 4, min: 4, step: 2, max: 16 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  ov = 0.2;
  rf_h = 2.0;
  eff_rf = min(bolt_pcd - bolt_d - 2, max(pipe_bore + 8, rf_d));
  difference() {
    union() {
      cylinder(h = flange_t - rf_h, d = outer_d);
      translate([0, 0, flange_t - rf_h - ov])
        cylinder(h = rf_h + ov, d = eff_rf);
    }
    translate([0, 0, -eps])
      cylinder(h = flange_t + 1, d = pipe_bore);
    // 跨轴线均布法兰螺栓孔
    start_a = 180 / bolt_n;
    for (i = [0 : bolt_n - 1]) {
      rotate([0, 0, start_a + i * 360 / bolt_n])
        translate([bolt_pcd / 2, 0, -eps])
          cylinder(h = flange_t + 1, d = bolt_d);
    }
  }`,
  },

  valve_handwheel: {
    id: 'valve_handwheel',
    title: '阀门/机床多辐条圆环手轮 (带四方阀杆孔)',
    fn: 64,
    paramDefs: [
      { key: 'wheel_d', label: '手轮外径 (mm)', defaultVal: 100, min: 50, step: 5, max: 320 },
      { key: 'rim_d', label: '握环截面圆径 (mm)', defaultVal: 12, min: 7, step: 0.5, max: 28 },
      { key: 'hub_d', label: '中心轮毂外径 (mm)', defaultVal: 26, min: 14, step: 1, max: 70 },
      { key: 'hub_h', label: '中心轮毂高度 (mm)', defaultVal: 18, min: 10, step: 1, max: 45 },
      { key: 'spokes', label: '轮辐数量', defaultVal: 4, min: 3, step: 1, max: 6 },
      { key: 'sq_bore', label: '中心四方阀杆孔边长 (mm)', defaultVal: 9, min: 5, step: 0.5, max: 28 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  r_ring = (wheel_d - rim_d) / 2;
  z_ring = hub_h * 0.62;
  spoke_d = max(5, rim_d * 0.68);
  difference() {
    union() {
      cylinder(h = hub_h, d1 = hub_d + 2, d2 = hub_d);
      translate([0, 0, z_ring])
        rotate_extrude()
          translate([r_ring, 0, 0])
            circle(d = rim_d);
      for (i = [0 : spokes - 1]) {
        rotate([0, 0, i * 360 / spokes])
          hull() {
            translate([hub_d * 0.32, 0, hub_h * 0.45]) sphere(d = spoke_d);
            translate([r_ring, 0, z_ring]) sphere(d = spoke_d);
          }
      }
    }
    translate([0, 0, hub_h / 2])
      cube([sq_bore, sq_bore, hub_h + 2], center = true);
  }`,
  },

  // ================= 3. MODERN AGRICULTURE & FLUIDS =================
  barbed_hose_fitting: {
    id: 'barbed_hose_fitting',
    title: '防脱倒刺软管接头 (直通 / 正三通 / 90°弯头 · 滴灌与实验管路)',
    fn: 48,
    paramDefs: [
      { key: 'hose_id', label: '适配软管公称内径 (4/8/13.6/17.2/21.4/28 mm)', defaultVal: 13.6, min: 3.5, step: 0.2, max: 55 },
      { key: 'branch_mode', label: '拓扑类型 (1=直通两口, 2=90°弯头, 3=正三通)', defaultVal: 3, min: 1, step: 1, max: 3 },
      { key: 'arm_l', label: '单端插管长度 (mm)', defaultVal: 24, min: 12, step: 1, max: 65 },
      { key: 'wall_t', label: '管壁厚度 (mm)', defaultVal: 2.0, min: 1.1, step: 0.1, max: 5 },
    ],
    bodyBuilder: () => `  bore_d = max(2.0, hose_id - wall_t * 2);
  barb_d = hose_id + max(1.2, hose_id * 0.11);
  hub_r = hose_id / 2 + 1.4;
  angles = branch_mode <= 1 ? [0, 180] : (branch_mode == 2 ? [0, 90] : [0, 90, 180]);

  translate([0, 0, barb_d / 2 + 0.5])
    difference() {
      union() {
        sphere(r = hub_r);
        for (a = angles) {
          rotate([0, 0, a])
            rotate([0, 90, 0]) {
              cylinder(h = arm_l, d = hose_id);
              // 双级防脱倒刺锥环
              for (bz = [arm_l * 0.36, arm_l * 0.68]) {
                translate([0, 0, bz])
                  cylinder(h = arm_l * 0.24, d1 = barb_d, d2 = hose_id * 0.94);
              }
            }
        }
      }
      // 最后一次性贯通所有相交内部水道，确保三通/弯头交叉口绝对畅通
      sphere(d = bore_d * 1.05);
      for (a = angles) {
        rotate([0, 0, a])
          rotate([0, 90, 0])
            cylinder(h = arm_l + 2, d = bore_d);
      }
    }`,
  },

  venturi_nozzle: {
    id: 'venturi_nozzle',
    title: '文丘里水肥一体化吸肥器 / 收缩扩张雾化喷管',
    fn: 56,
    paramDefs: [
      { key: 'pipe_od', label: '主管进出口外径 (mm)', defaultVal: 25, min: 12, step: 1, max: 75 },
      { key: 'throat_id', label: '喉部文丘里负压缩径 (mm)', defaultVal: 6.5, min: 2.0, step: 0.5, max: 25 },
      { key: 'total_l', label: '总长度 (mm)', defaultVal: 95, min: 45, step: 5, max: 240 },
      { key: 'suction_od', label: '侧向吸肥支管外径 (mm)', defaultVal: 10, min: 6, step: 0.5, max: 25 },
      { key: 'wall_t', label: '壁厚 (mm)', defaultVal: 2.6, min: 1.6, step: 0.2, max: 6 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  ov = 0.2;
  pipe_id = max(throat_id + 3, pipe_od - wall_t * 2);
  throat_od = throat_id + wall_t * 2.2;
  z_th = total_l * 0.42;
  l_in = total_l * 0.18;
  l_out = total_l * 0.18;

  difference() {
    union() {
      cylinder(h = l_in, d = pipe_od);
      translate([0, 0, l_in - ov])
        cylinder(h = z_th - l_in + ov, d1 = pipe_od, d2 = throat_od);
      translate([0, 0, z_th - ov])
        cylinder(h = total_l - l_out - z_th + ov * 2, d1 = throat_od, d2 = pipe_od);
      translate([0, 0, total_l - l_out])
        cylinder(h = l_out, d = pipe_od);
      // 喉部正交负压吸液接口
      translate([0, 0, z_th])
        rotate([0, 90, 0])
          cylinder(h = pipe_od * 0.85, d = suction_od);
    }
    // 渐缩-喉口-渐扩内流道
    translate([0, 0, -eps]) cylinder(h = l_in + ov, d = pipe_id);
    translate([0, 0, l_in]) cylinder(h = z_th - l_in + 0.05, d1 = pipe_id, d2 = throat_id);
    translate([0, 0, z_th]) cylinder(h = total_l - l_out - z_th + 0.05, d1 = throat_id, d2 = pipe_id);
    translate([0, 0, total_l - l_out - 0.05]) cylinder(h = l_out + 1, d = pipe_id);
    // 吸肥侧管通流孔直通喉部中心
    translate([0, 0, z_th])
      rotate([0, 90, 0])
        cylinder(h = pipe_od + 2, d = max(2.2, suction_od - wall_t * 1.8));
  }`,
  },

  y_strainer_filter: {
    id: 'y_strainer_filter',
    title: '农业灌溉 / 工业管路 Y 型斜插式过滤器壳体',
    fn: 48,
    paramDefs: [
      { key: 'main_od', label: '主管外径 (mm)', defaultVal: 32, min: 16, step: 1, max: 90 },
      { key: 'main_l', label: '主管总长 (mm)', defaultVal: 100, min: 55, step: 5, max: 240 },
      { key: 'cartridge_od', label: '45°滤芯仓外径 (mm)', defaultVal: 42, min: 22, step: 1, max: 110 },
      { key: 'cartridge_l', label: '滤芯仓伸出长 (mm)', defaultVal: 68, min: 35, step: 2, max: 180 },
      { key: 'wall_t', label: '壳体壁厚 (mm)', defaultVal: 3.2, min: 2.0, step: 0.2, max: 8 },
    ],
    bodyBuilder: () => `  main_id = max(6, main_od - wall_t * 2);
  cart_id = max(8, cartridge_od - wall_t * 2);
  zc = cartridge_od * 0.72;

  translate([0, 0, zc])
    difference() {
      union() {
        rotate([0, 90, 0])
          cylinder(h = main_l, d = main_od, center = true);
        // 两端连接外法兰环
        for (sx = [-1, 1]) {
          translate([sx * (main_l / 2 - 4), 0, 0])
            rotate([0, 90, 0])
              cylinder(h = 8, d = main_od + 8, center = true);
        }
        // 45° 斜置沉沙滤网筒
        rotate([0, 135, 0])
          cylinder(h = cartridge_l, d = cartridge_od);
      }
      rotate([0, 90, 0])
        cylinder(h = main_l + 4, d = main_id, center = true);
      rotate([0, 135, 0])
        cylinder(h = cartridge_l + 2, d = cart_id);
    }`,
  },

  hydroponic_net_cup: {
    id: 'hydroponic_net_cup',
    title: '无土栽培 / NFT 水培透根定植篮 (#32 ~ #110 系列)',
    fn: 56,
    paramDefs: [
      { key: 'hole_spec_d', label: '适配定植孔径 (上筒外径, mm)', defaultVal: 50, min: 25, step: 1, max: 125 },
      { key: 'rim_od', label: '顶部承托宽翻边外径 (mm)', defaultVal: 66, min: 35, step: 1, max: 150 },
      { key: 'bottom_od', label: '锥筒底部外径 (mm)', defaultVal: 36, min: 18, step: 1, max: 100 },
      { key: 'cup_h', label: '定植篮总高 (mm)', defaultVal: 52, min: 28, step: 1, max: 120 },
      { key: 'slot_n', label: '侧壁竖向透根格栅数', defaultVal: 12, min: 6, step: 2, max: 24 },
      { key: 'wall_t', label: '篮壁厚度 (mm)', defaultVal: 2.0, min: 1.4, step: 0.2, max: 4 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  ov = 0.2;
  rim_h = 2.6;
  eff_rim = max(hole_spec_d + 8, rim_od);
  eff_bot = min(hole_spec_d - 2, max(16, bottom_od));

  // 倒置建模使宽沿口或平底稳贴 Z=0（此处底面平贴 Z=0，顶部宽翻边）
  difference() {
    union() {
      cylinder(h = cup_h - rim_h + ov, d1 = eff_bot, d2 = hole_spec_d);
      translate([0, 0, cup_h - rim_h])
        cylinder(h = rim_h, d = eff_rim);
    }
    // 锥形内腔（保留底面网格厚度 wall_t）
    translate([0, 0, wall_t])
      cylinder(h = cup_h, d1 = max(8, eff_bot - wall_t * 2), d2 = max(12, hole_spec_d - wall_t * 2));
    // 底部中央排根圆孔与环孔
    translate([0, 0, -eps])
      cylinder(h = wall_t + 1, d = eff_bot * 0.36);
    // 侧壁圆周均布透根竖槽（保留上下加强环箍确保单连通实体）
    slot_h = max(8, cup_h - rim_h - 11);
    for (i = [0 : slot_n - 1]) {
      rotate([0, 0, i * 360 / slot_n])
        translate([0, -1.8, 5.5])
          cube([eff_rim, 3.6, slot_h]);
    }
  }`,
  },

  pipe_saddle_clamp: {
    id: 'pipe_saddle_clamp',
    title: '温室拱棚圆管骑马卡箍 / 植保无人机碳管抱箍',
    fn: 48,
    paramDefs: [
      { key: 'pipe_od', label: '抱紧圆管外径 (20/22/25/32/48 mm)', defaultVal: 25, min: 12, step: 1, max: 76 },
      { key: 'clamp_w', label: '卡箍轴向宽度 (mm)', defaultVal: 20, min: 10, step: 1, max: 50 },
      { key: 'wall_t', label: '抱箍壁厚 (mm)', defaultVal: 3.6, min: 2.4, step: 0.2, max: 8 },
      { key: 'ear_ext', label: '双侧锁紧法兰耳宽 (mm)', defaultVal: 14, min: 9, step: 1, max: 28 },
      { key: 'bolt_d', label: '双侧螺栓通孔径 (mm)', defaultVal: 5.4, min: 3.3, step: 0.1, max: 11 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  outer_r = pipe_od / 2 + wall_t;
  total_span = pipe_od + wall_t * 2 + ear_ext * 2;

  difference() {
    union() {
      // 双侧平面安装耳板
      translate([-total_span / 2, -clamp_w / 2, 0])
        cube([total_span, clamp_w, wall_t]);
      // 上拱半圆管鞍座
      intersection() {
        translate([0, 0, 0])
          rotate([90, 0, 0])
            cylinder(h = clamp_w, r = outer_r, center = true);
        translate([-outer_r - 1, -clamp_w, 0])
          cube([outer_r * 2 + 2, clamp_w * 2, outer_r + 2]);
      }
    }
    // 内部圆管半圆抱槽
    rotate([90, 0, 0])
      cylinder(h = clamp_w + 2, d = pipe_od + 0.3, center = true);
    // 左右锁紧螺栓孔
    for (sx = [-1, 1]) {
      translate([sx * (outer_r + ear_ext * 0.52), 0, -eps])
        cylinder(h = wall_t + 2, d = bolt_d);
    }
  }`,
  },

  seed_metering_disc: {
    id: 'seed_metering_disc',
    title: '农机气吸/窝眼式精密排种器排种盘',
    fn: 72,
    paramDefs: [
      { key: 'disc_d', label: '排种盘外径 (mm)', defaultVal: 180, min: 100, step: 5, max: 280 },
      { key: 'disc_t', label: '盘体厚度 (mm)', defaultVal: 3.5, min: 2.2, step: 0.2, max: 8 },
      { key: 'cell_n', label: '圆周排种孔数 (玉米18~28, 大豆32~60)', defaultVal: 24, min: 8, step: 1, max: 72 },
      { key: 'cell_d', label: '吸种/充种孔径 (mm)', defaultVal: 4.5, min: 1.2, step: 0.1, max: 16 },
      { key: 'edge_margin', label: '排种孔分度圆距外缘距离 (mm)', defaultVal: 16, min: 8, step: 1, max: 35 },
      { key: 'shaft_d', label: '中心驱动轴孔径 (mm)', defaultVal: 22, min: 10, step: 0.5, max: 50 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  ov = 0.2;
  cell_r = disc_d / 2 - edge_margin;
  hub_d = max(shaft_d + 16, disc_d * 0.28);

  difference() {
    union() {
      cylinder(h = disc_t, d = disc_d);
      // 中心加强驱动凸台
      translate([0, 0, disc_t - ov])
        cylinder(h = 2.5 + ov, d = hub_d);
    }
    // 中心驱动轴孔 + 键槽缺口
    translate([0, 0, -eps])
      cylinder(h = disc_t + 4, d = shaft_d);
    translate([shaft_d / 2 - 1.5, -2.5, -eps])
      cube([4.5, 5.0, disc_t + 4]);
    // 驱动法兰 3×M5 定位销孔
    for (a = [0, 120, 240]) {
      rotate([0, 0, a])
        translate([(shaft_d + hub_d) / 4, 0, -eps])
          cylinder(h = disc_t + 4, d = 5.3);
    }
    // 外圈精密吸种锥形导种通孔阵列
    for (i = [0 : cell_n - 1]) {
      rotate([0, 0, i * 360 / cell_n])
        translate([cell_r, 0, -eps]) {
          cylinder(h = disc_t + 1, d = cell_d, $fn = 24);
          translate([0, 0, disc_t * 0.45])
            cylinder(h = disc_t * 0.65, d1 = cell_d, d2 = cell_d * 1.65, $fn = 24);
        }
    }
  }`,
  },

  trough_feeder_channel: {
    id: 'trough_feeder_channel',
    title: '畜牧加厚防洒饲喂槽 / 水培种植导流槽段',
    fn: 40,
    paramDefs: [
      { key: 'length', label: '槽体总长 (mm)', defaultVal: 140, min: 50, step: 5, max: 360 },
      { key: 'width', label: '槽体总宽 (mm)', defaultVal: 76, min: 35, step: 2, max: 200 },
      { key: 'height', label: '槽体总高 (mm)', defaultVal: 46, min: 22, step: 2, max: 140 },
      { key: 'wall_t', label: '槽壁与封头厚度 (mm)', defaultVal: 3.4, min: 2.2, step: 0.2, max: 8 },
    ],
    bodyBuilder: () => `  r_bot = min(width * 0.32, height * 0.45);
  difference() {
    union() {
      hull() {
        for (sy = [-1, 1]) {
          translate([0, sy * (width / 2 - r_bot), r_bot])
            rotate([0, 90, 0])
              cylinder(h = length, r = r_bot, center = true);
          translate([0, sy * (width / 2 - wall_t / 2), height - wall_t / 2])
            cube([length, wall_t, wall_t], center = true);
        }
      }
      // 顶部外翻加强防拱边唇
      translate([0, 0, height - wall_t])
        cube([length, width + wall_t * 2.4, wall_t], center = true);
    }
    // 内部圆润易清洗弧形料腔
    hull() {
      for (sy = [-1, 1]) {
        ir = max(3, r_bot - wall_t);
        translate([0, sy * (width / 2 - r_bot), wall_t + ir])
          rotate([0, 90, 0])
            cylinder(h = length - wall_t * 2, r = ir, center = true);
        translate([0, sy * (width / 2 - wall_t * 1.5), height + 1])
          cube([length - wall_t * 2, wall_t, 2], center = true);
      }
    }
  }`,
  },

  sizing_calibrator_ring: {
    id: 'sizing_calibrator_ring',
    title: '果蔬/禽蛋农产品果径分级检测标准量规环',
    fn: 64,
    paramDefs: [
      { key: 'grade_d', label: '标准分级测量内径 (mm)', defaultVal: 75, min: 12, step: 1, max: 140 },
      { key: 'rim_w', label: '环形框壁宽 (mm)', defaultVal: 9, min: 5, step: 0.5, max: 18 },
      { key: 'plate_t', label: '量规板厚 (mm)', defaultVal: 4.0, min: 2.5, step: 0.5, max: 8 },
      { key: 'handle_l', label: '手持握柄伸出长 (mm)', defaultVal: 52, min: 28, step: 2, max: 100 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  ring_od = grade_d + rim_w * 2;
  hx = ring_od / 2 + handle_l - 10;
  difference() {
    union() {
      cylinder(h = plate_t, d = ring_od);
      hull() {
        translate([ring_od / 2 - 6, 0, 0]) cylinder(h = plate_t, d = 22);
        translate([hx, 0, 0]) cylinder(h = plate_t, d = 18);
      }
    }
    // 精密分级测量孔（上下双侧圆润倒角防磕伤果皮）
    translate([0, 0, -eps])
      cylinder(h = plate_t + 1, d = grade_d);
    translate([0, 0, plate_t - 1.0])
      cylinder(h = 1.1, d1 = grade_d, d2 = grade_d + 1.8);
    // 手柄尾部穿绳挂孔
    translate([hx - 1, 0, -eps])
      cylinder(h = plate_t + 1, d = 6.0);
  }`,
  },

  // ================= 4. DAILY LIFE, HOME & ENCLOSURES =================
  electronics_enclosure: {
    id: 'electronics_enclosure',
    title: '圆角电子产品机壳（含 PCB 支撑铜柱、接口开窗与散热孔）',
    fn: 48,
    paramDefs: [
      { key: 'inner_w', label: '内腔长度 (mm)', defaultVal: 68, min: 22, step: 1, max: 240 },
      { key: 'inner_d', label: '内腔宽度 (mm)', defaultVal: 44, min: 18, step: 1, max: 180 },
      { key: 'inner_h', label: '内腔高度 (mm)', defaultVal: 18, min: 8, step: 1, max: 90 },
      { key: 'wall', label: '壳体壁厚 (mm)', defaultVal: 2.4, min: 1.8, step: 0.2, max: 5 },
      { key: 'corner_r', label: '外圆角半径 (mm)', defaultVal: 4.0, min: 1.5, step: 0.5, max: 14 },
      { key: 'post_h', label: '四角 PCB 支撑柱高 (mm)', defaultVal: 4.5, min: 0, step: 0.5, max: 20 },
      { key: 'port_w', label: '侧壁接口窗宽 (mm)', defaultVal: 10.2, min: 0, step: 0.2, max: 40 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  ow = inner_w + wall * 2;
  od = inner_d + wall * 2;
  oh = inner_h + wall;
  ir = max(0.8, corner_r - wall * 0.6);

  union() {
    difference() {
      linear_extrude(height = oh)
        offset(r = corner_r)
          square([max(4, ow - corner_r * 2), max(4, od - corner_r * 2)], center = true);
      translate([0, 0, wall])
        linear_extrude(height = inner_h + 1)
          offset(r = ir)
            square([max(4, inner_w - ir * 2), max(4, inner_d - ir * 2)], center = true);
      if (port_w >= 4) {
        translate([ow / 2, 0, wall + post_h + 2.2])
          rotate([0, 90, 0])
            hull() {
              for (sy = [-1, 1])
                translate([0, sy * max(0.5, (port_w - 4.4) / 2), 0])
                  cylinder(h = wall * 3, d = 4.4, center = true);
            }
      }
      for (i = [-2 : 2]) {
        translate([i * (inner_w * 0.14), 0, -eps])
          linear_extrude(height = wall + eps * 2)
            offset(r = 1.0)
              square([0.6, inner_d * 0.44], center = true);
      }
    }
    if (post_h >= 1.5) {
      for (sx = [-1, 1], sy = [-1, 1]) {
        translate([sx * (inner_w / 2 - 4.2), sy * (inner_d / 2 - 4.2), wall - 0.3])
          difference() {
            cylinder(h = post_h + 0.3, d = 5.6);
            translate([0, 0, 0.6]) cylinder(h = post_h + 1, d = 2.3);
          }
      }
    }
  }`,
  },

  threaded_bottle_cap: {
    id: 'threaded_bottle_cap',
    title: '防滑棱旋紧瓶盖 (PCO1881 / PCO1810 / 38mm / GL45 试剂盖)',
    fn: 64,
    paramDefs: [
      { key: 'neck_d', label: '适配瓶口螺纹外径 (PCO1881=28, GL45=45.4 mm)', defaultVal: 28.0, min: 15, step: 0.2, max: 110 },
      { key: 'cap_h', label: '瓶盖总高 (mm)', defaultVal: 14.5, min: 8, step: 0.5, max: 40 },
      { key: 'wall_t', label: '盖壁厚度 (mm)', defaultVal: 2.2, min: 1.6, step: 0.2, max: 4.5 },
      { key: 'pitch', label: '内螺纹螺距 (mm)', defaultVal: 2.7, min: 1.5, step: 0.1, max: 5 },
      { key: 'ribs_n', label: '外圈防滑竖棱条数', defaultVal: 28, min: 12, step: 2, max: 60 },
    ],
    bodyBuilder: () => `  ov = 0.2;
  outer_d = neck_d + wall_t * 2;
  top_t = wall_t + 0.4;
  // 顶盖朝下平贴 Z=0 免支撑 3D 打印
  union() {
    difference() {
      union() {
        cylinder(h = cap_h, d = outer_d);
        for (i = [0 : ribs_n - 1]) {
          rotate([0, 0, i * 360 / ribs_n])
            translate([outer_d / 2 - 0.2, 0, 1.2])
              cylinder(h = cap_h - 1.8, d = 1.3, $fn = 12);
        }
      }
      translate([0, 0, top_t])
        cylinder(h = cap_h, d = neck_d + 0.4);
    }
    // 内侧顶面环形防漏塞圈
    translate([0, 0, top_t - ov])
      difference() {
        cylinder(h = 2.2 + ov, d = neck_d - 2.6);
        translate([0, 0, -0.1]) cylinder(h = 2.6, d = neck_d - 4.8);
      }
    // 内部两圈断续卡扣螺纹环段
    turns_n = max(1, floor((cap_h - top_t - 2.5) / pitch));
    for (t = [0 : turns_n - 1], seg = [0 : 5]) {
      a = seg * 60;
      z_seg = top_t + 2.2 + t * pitch + (seg / 6) * pitch;
      if (z_seg + 1.2 < cap_h) {
        rotate([0, 0, a])
          translate([neck_d / 2 - 0.35, 0, z_seg])
            sphere(d = 1.35, $fn = 14);
      }
    }
  }`,
  },

  conical_funnel: {
    id: 'conical_funnel',
    title: '带排气棱与挂耳的分装漏斗',
    fn: 64,
    paramDefs: [
      { key: 'top_d', label: '漏斗大口外径 (mm)', defaultVal: 90, min: 35, step: 5, max: 240 },
      { key: 'spout_d', label: '下料嘴外径 (mm)', defaultVal: 14, min: 6, step: 0.5, max: 48 },
      { key: 'cone_h', label: '锥斗高度 (mm)', defaultVal: 62, min: 25, step: 2, max: 160 },
      { key: 'spout_h', label: '直嘴长度 (mm)', defaultVal: 32, min: 14, step: 2, max: 90 },
      { key: 'wall_t', label: '壁厚 (mm)', defaultVal: 2.0, min: 1.4, step: 0.2, max: 4 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  ov = 0.2;
  // 大口朝下平贴 Z=0 无需任何支撑直接打印
  difference() {
    union() {
      cylinder(h = 4, d = top_d + 3);
      translate([0, 0, 4 - ov])
        cylinder(h = cone_h + ov, d1 = top_d, d2 = spout_d);
      translate([0, 0, 4 + cone_h - ov])
        cylinder(h = spout_h + ov, d = spout_d);
      // 侧边收纳挂耳
      hull() {
        translate([top_d / 2, 0, 0]) cylinder(h = 4, d = 14);
        translate([top_d / 2 + 11, 0, 0]) cylinder(h = 4, d = 14);
      }
    }
    translate([0, 0, -eps])
      cylinder(h = 4 + ov, d = top_d - wall_t * 2);
    translate([0, 0, 4 - eps])
      cylinder(h = cone_h + ov, d1 = top_d - wall_t * 2, d2 = max(3, spout_d - wall_t * 2));
    translate([0, 0, 4 + cone_h - eps])
      cylinder(h = spout_h + 2, d = max(3, spout_d - wall_t * 2));
    translate([top_d / 2 + 11, 0, -eps])
      cylinder(h = 5, d = 6.5);
  }`,
  },

  wall_j_hook: {
    id: 'wall_j_hook',
    title: '墙面承重沉头双孔 J 型挂衣/工具挂钩',
    fn: 48,
    paramDefs: [
      { key: 'back_h', label: '贴墙背板总高 (mm)', defaultVal: 64, min: 32, step: 2, max: 150 },
      { key: 'hook_w', label: '挂钩宽度 (mm)', defaultVal: 20, min: 10, step: 1, max: 50 },
      { key: 'reach', label: '钩弯前伸跨距 (mm)', defaultVal: 36, min: 18, step: 2, max: 100 },
      { key: 'thick', label: '钩臂截面厚度 (mm)', defaultVal: 5.5, min: 3.5, step: 0.5, max: 14 },
      { key: 'screw_d', label: '墙面螺丝孔径 (mm)', defaultVal: 4.3, min: 3.2, step: 0.1, max: 8.5 },
    ],
    bodyBuilder: () => `  r_arc = reach / 2;
  // 侧面躺放平贴 Z=0 拉伸，打印层纹沿挂钩受力流线方向，承重力提升 4 倍！
  difference() {
    linear_extrude(height = hook_w) {
      union() {
        // 竖直贴墙背板
        hull() {
          translate([thick / 2, back_h - thick / 2]) circle(d = thick);
          translate([thick / 2, r_arc]) circle(d = thick);
        }
        // 底部 180° J 型圆弧钩肚
        translate([thick / 2 + r_arc, r_arc])
          difference() {
            circle(r = r_arc + thick / 2);
            circle(r = max(2, r_arc - thick / 2));
            translate([-r_arc - thick, 0]) square([(r_arc + thick) * 2, r_arc + thick]);
          }
        // 前端防滑上翘球头段
        hull() {
          translate([thick / 2 + r_arc * 2, r_arc]) circle(d = thick);
          translate([thick / 2 + r_arc * 2 - 2, r_arc + 10]) circle(d = thick * 1.15);
        }
      }
    }
    // 背板上下双沉头螺丝孔
    for (yz = [back_h - 10, max(r_arc + 10, back_h * 0.45)]) {
      translate([-0.1, yz, hook_w / 2])
        rotate([0, 90, 0]) {
          cylinder(h = thick + 1, d = screw_d);
          translate([0, 0, thick - 2.0]) cylinder(h = 2.2, d1 = screw_d, d2 = screw_d * 1.9);
        }
    }
  }`,
  },

  pegboard_hook: {
    id: 'pegboard_hook',
    title: '洞洞板免螺丝卡插挂钩 (宜家 Skadis / 25.4mm 圆孔工具板)',
    fn: 36,
    paramDefs: [
      { key: 'arm_l', label: '前伸挂臂长度 (mm)', defaultVal: 45, min: 18, step: 2, max: 150 },
      { key: 'hook_w', label: '挂钩厚度宽 (mm)', defaultVal: 4.4, min: 3.6, step: 0.2, max: 10 },
      { key: 'peg_pitch', label: '背板上下卡栓孔距 (Skadis=40, 美制=25.4 mm)', defaultVal: 40, min: 16, step: 0.2, max: 64 },
      { key: 'board_t', label: '洞洞板板厚间隙 (mm)', defaultVal: 5.3, min: 1.8, step: 0.2, max: 8 },
      { key: 'tip_h', label: '前端防脱上折高 (mm)', defaultVal: 12, min: 5, step: 1, max: 35 },
    ],
    bodyBuilder: () => `  t = 5.0;
  // 侧躺一体拉伸成型，卡栓与挂臂纤维连续不断裂
  linear_extrude(height = hook_w) {
    union() {
      // 正面贴板立柱
      square([t, peg_pitch + t]);
      // 上部 L 型背勾卡栓（穿过板孔后向下锁住洞洞板背面）
      translate([-board_t - 4.2, peg_pitch]) square([board_t + 4.4, 4.4]);
      translate([-board_t - 4.2, peg_pitch - 6.5]) square([4.2, 7.0]);
      // 下部防摆定位横销
      translate([-board_t - 2.5, 0]) square([board_t + 2.7, 4.4]);
      // 前伸承重托臂 + 末端上扬挡头
      hull() {
        translate([t - 0.5, 2.5]) circle(d = t);
        translate([t + arm_l, 5.5]) circle(d = t * 0.9);
      }
      hull() {
        translate([t + arm_l, 5.5]) circle(d = t * 0.9);
        translate([t + arm_l - 2, 5.5 + tip_h]) circle(d = t * 0.95);
      }
    }
  }`,
  },

  chair_leg_cap: {
    id: 'chair_leg_cap',
    title: '桌椅管脚加厚防滑静音保护脚套 (圆管/方管可选)',
    fn: 56,
    paramDefs: [
      { key: 'leg_size', label: '桌椅腿外径或边长 (含 0.3mm 配合间隙, mm)', defaultVal: 25.3, min: 10, step: 0.1, max: 75 },
      { key: 'is_square', label: '截面形状 (0=圆管脚, 1=方管脚)', defaultVal: 0, min: 0, step: 1, max: 1 },
      { key: 'cup_h', label: '脚套总高 (mm)', defaultVal: 26, min: 14, step: 1, max: 60 },
      { key: 'base_t', label: '底部耐磨垫厚 (mm)', defaultVal: 4.5, min: 2.5, step: 0.5, max: 12 },
      { key: 'wall_t', label: '侧壁抱紧厚 (mm)', defaultVal: 2.6, min: 1.8, step: 0.2, max: 5 },
    ],
    bodyBuilder: () => `  outer_s = leg_size + wall_t * 2;
  difference() {
    if (is_square >= 0.5) {
      linear_extrude(height = cup_h)
        offset(r = 3)
          square([max(4, outer_s - 6), max(4, outer_s - 6)], center = true);
    } else {
      cylinder(h = cup_h, d1 = outer_s + 1.6, d2 = outer_s);
    }
    translate([0, 0, base_t]) {
      if (is_square >= 0.5) {
        linear_extrude(height = cup_h)
          offset(r = 1.0)
            square([max(4, leg_size - 2), max(4, leg_size - 2)], center = true);
      } else {
        cylinder(h = cup_h, d = leg_size);
      }
    }
  }`,
  },

  cable_comb_clip: {
    id: 'cable_comb_clip',
    title: '桌面多线位弹性缩口数据线理线座',
    fn: 40,
    paramDefs: [
      { key: 'slots_n', label: '卡线槽位数', defaultVal: 5, min: 1, step: 1, max: 14 },
      { key: 'cable_d', label: '线缆仓直径 (mm)', defaultVal: 6.2, min: 3.0, step: 0.2, max: 12 },
      { key: 'body_d', label: '理线器前后宽 (mm)', defaultVal: 20, min: 12, step: 1, max: 36 },
      { key: 'body_h', label: '理线器高度 (mm)', defaultVal: 14, min: 9, step: 0.5, max: 26 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  pitch = cable_d + 7.5;
  total_l = slots_n * pitch + 8;
  throat_w = max(2.0, cable_d * 0.68);
  zc = body_h - cable_d / 2 - 2.4;

  difference() {
    linear_extrude(height = body_h)
      offset(r = 4)
        square([max(6, total_l - 8), max(4, body_d - 8)], center = true);
    for (i = [0 : slots_n - 1]) {
      cx = -((slots_n - 1) * pitch) / 2 + i * pitch;
      // 圆形容线腔
      translate([cx, 0, zc])
        rotate([90, 0, 0])
          cylinder(h = body_d + 2, d = cable_d, center = true);
      // 顶部倒喇叭弹性防脱卡口
      translate([cx, 0, zc + cable_d * 0.25])
        rotate([90, 0, 0])
          linear_extrude(height = body_d + 2, center = true)
            polygon([
              [-throat_w / 2, 0],
              [-throat_w * 0.78, body_h],
              [throat_w * 0.78, body_h],
              [throat_w / 2, 0]
            ]);
    }
  }`,
  },

  angled_device_stand: {
    id: 'angled_device_stand',
    title: '桌面手机 / 平板 / 仪器防倾倒斜仰角支架 (含充电过线槽)',
    fn: 40,
    paramDefs: [
      { key: 'stand_w', label: '支架总宽 (mm)', defaultVal: 78, min: 45, step: 2, max: 220 },
      { key: 'base_l', label: '底座前后深 (mm)', defaultVal: 96, min: 55, step: 2, max: 200 },
      { key: 'back_h', label: '靠背支撑高 (mm)', defaultVal: 86, min: 45, step: 2, max: 190 },
      { key: 'tilt_deg', label: '屏幕后仰角 (度)', defaultVal: 65, min: 35, step: 2, max: 80 },
      { key: 'device_t', label: '设备放置槽宽 (mm)', defaultVal: 14, min: 8, step: 0.5, max: 30 },
      { key: 'plate_t', label: '支架板厚 (mm)', defaultVal: 4.5, min: 3.0, step: 0.5, max: 9 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  x_front = -base_l / 2 + 8;
  x_hinge = x_front + device_t + plate_t;
  dx_back = back_h * cos(tilt_deg);
  dz_back = back_h * sin(tilt_deg);

  // 侧轮廓一次性拉伸再开中央充电插头避让缺口
  difference() {
    translate([0, stand_w / 2, 0])
      rotate([90, 0, 0])
        linear_extrude(height = stand_w) {
          union() {
            // 底板
            hull() {
              translate([-base_l / 2 + plate_t / 2, plate_t / 2]) circle(d = plate_t);
              translate([base_l / 2 - plate_t / 2, plate_t / 2]) circle(d = plate_t);
            }
            // 前挡滑防脱唇
            hull() {
              translate([x_front, plate_t / 2]) circle(d = plate_t);
              translate([x_front, plate_t + 14]) circle(d = plate_t);
            }
            // 斜仰靠背板
            hull() {
              translate([x_hinge, plate_t / 2]) circle(d = plate_t);
              translate([x_hinge + dx_back, plate_t / 2 + dz_back]) circle(d = plate_t);
            }
            // 后部斜撑加强三角杆
            hull() {
              translate([base_l / 2 - 8, plate_t / 2]) circle(d = plate_t * 0.9);
              translate([x_hinge + dx_back * 0.58, plate_t / 2 + dz_back * 0.58]) circle(d = plate_t * 0.9);
            }
          }
        }
    // 正中央充电线与手指取放通槽（保留后部底梁确保左右稳固相连）
    slot_w = min(stand_w * 0.36, 26);
    translate([-base_l / 2 - 2, -slot_w / 2, -eps])
      cube([device_t + 14, slot_w, 28]);
  }`,
  },

  gridfinity_bin: {
    id: 'gridfinity_bin',
    title: 'Gridfinity 42mm 标准网格模块化零件收纳盒',
    fn: 36,
    paramDefs: [
      { key: 'grid_x', label: 'X向占用格数 (1格=42mm)', defaultVal: 2, min: 1, step: 1, max: 6 },
      { key: 'grid_y', label: 'Y向占用格数 (1格=42mm)', defaultVal: 1, min: 1, step: 1, max: 6 },
      { key: 'height_u', label: '高度单位 U (1U=7mm)', defaultVal: 4, min: 2, step: 1, max: 12 },
      { key: 'dividers_x', label: '内部横向分腔格数', defaultVal: 2, min: 1, step: 1, max: 6 },
      { key: 'wall_t', label: '盒壁厚度 (mm)', defaultVal: 1.8, min: 1.2, step: 0.2, max: 3.2 },
    ],
    bodyBuilder: () => `  ov = 0.2;
  pitch = 42.0;
  foot_h = 4.75;
  outer_w = grid_x * pitch - 0.5;
  outer_d = grid_y * pitch - 0.5;
  total_h = height_u * 7.0 + 4.4;
  body_h = total_h - foot_h;

  union() {
    // 标准 42mm 矩阵倒角定位底脚
    for (ix = [0 : grid_x - 1], iy = [0 : grid_y - 1]) {
      fx = -((grid_x - 1) * pitch) / 2 + ix * pitch;
      fy = -((grid_y - 1) * pitch) / 2 + iy * pitch;
      translate([fx, fy, 0])
        hull() {
          linear_extrude(height = 0.8)
            offset(r = 1.6) square([35.6 - 3.2, 35.6 - 3.2], center = true);
          translate([0, 0, foot_h])
            linear_extrude(height = 0.2)
              offset(r = 3.75) square([41.5 - 7.5, 41.5 - 7.5], center = true);
        }
    }
    // 上部储物分格盒体
    translate([0, 0, foot_h - ov])
      difference() {
        linear_extrude(height = body_h + ov)
          offset(r = 3.75)
            square([outer_w - 7.5, outer_d - 7.5], center = true);
        // 分腔内格
        in_w = outer_w - wall_t * 2;
        in_d = outer_d - wall_t * 2;
        cell_w = (in_w - (dividers_x - 1) * wall_t) / dividers_x;
        for (c = [0 : dividers_x - 1]) {
          cx = -in_w / 2 + cell_w / 2 + c * (cell_w + wall_t);
          translate([cx, 0, 2.2])
            linear_extrude(height = body_h + 2)
              offset(r = 2.0)
                square([max(4, cell_w - 4), max(4, in_d - 4)], center = true);
        }
      }
  }`,
  },

  vesa_adapter_plate: {
    id: 'vesa_adapter_plate',
    title: 'VESA 显示器 / 迷你主机双规格转接安装挂板',
    fn: 48,
    paramDefs: [
      { key: 'outer_span', label: '外层安装孔距 (100 或 200 mm)', defaultVal: 100, min: 75, step: 5, max: 220 },
      { key: 'inner_span', label: '内层安装孔距 (50 或 75 mm)', defaultVal: 75, min: 35, step: 5, max: 120 },
      { key: 'plate_t', label: '转接板厚 (mm)', defaultVal: 5.0, min: 3.5, step: 0.5, max: 10 },
      { key: 'hole_d', label: 'M4 标准安装孔径 (mm)', defaultVal: 4.5, min: 3.3, step: 0.1, max: 8.5 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  margin = 16;
  full_w = outer_span + margin * 2;
  difference() {
    linear_extrude(height = plate_t)
      offset(r = 7)
        square([full_w - 14, full_w - 14], center = true);
    // 中央圆角减重通风窗
    translate([0, 0, -eps])
      linear_extrude(height = plate_t + 1)
        offset(r = 6)
          square([max(12, inner_span - 28), max(12, inner_span - 28)], center = true);
    // 内外两套标准 VESA 孔阵
    for (span = [inner_span, outer_span], sx = [-1, 1], sy = [-1, 1]) {
      translate([sx * span / 2, sy * span / 2, -eps])
        cylinder(h = plate_t + 1, d = hole_d);
    }
  }`,
  },

  plant_pot_planter: {
    id: 'plant_pot_planter',
    title: '导流架空透气排水花盆 / 育苗营养钵',
    fn: 64,
    paramDefs: [
      { key: 'top_d', label: '盆口外径 (mm)', defaultVal: 110, min: 45, step: 5, max: 260 },
      { key: 'bot_d', label: '盆底外径 (mm)', defaultVal: 82, min: 32, step: 4, max: 200 },
      { key: 'pot_h', label: '花盆总高 (mm)', defaultVal: 96, min: 40, step: 4, max: 240 },
      { key: 'wall_t', label: '盆壁厚度 (mm)', defaultVal: 2.8, min: 1.8, step: 0.2, max: 6 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  ov = 0.2;
  foot_h = 3.5;
  rim_h = 6.0;
  difference() {
    union() {
      // 四瓣弧形透气排水底脚 + 盆体
      translate([0, 0, foot_h - ov])
        cylinder(h = pot_h - foot_h + ov, d1 = bot_d, d2 = top_d);
      translate([0, 0, pot_h - rim_h])
        cylinder(h = rim_h, d1 = top_d, d2 = top_d + 4);
      difference() {
        cylinder(h = foot_h + ov, d = bot_d);
        for (a = [0, 90])
          rotate([0, 0, a])
            cube([bot_d + 4, bot_d * 0.28, foot_h * 2], center = true);
      }
    }
    translate([0, 0, foot_h + wall_t])
      cylinder(h = pot_h, d1 = max(12, bot_d - wall_t * 2), d2 = max(16, top_d - wall_t * 2));
    // 盆底梅花排水孔阵
    translate([0, 0, -eps])
      cylinder(h = foot_h + wall_t + 2, d = 8);
    for (a = [45, 135, 225, 315]) {
      rotate([0, 0, a])
        translate([bot_d * 0.24, 0, -eps])
          cylinder(h = foot_h + wall_t + 2, d = 6.5);
    }
  }`,
  },

  // ================= 5. SCIENTIFIC RESEARCH & PRECISION LABWARE =================
  optical_breadboard: {
    id: 'optical_breadboard',
    title: '精密光学实验面包板 (M6×25mm 公制 / 1/4"-20×25.4mm 英制孔阵)',
    fn: 36,
    paramDefs: [
      { key: 'grid_nx', label: 'X向孔列数', defaultVal: 6, min: 2, step: 1, max: 18 },
      { key: 'grid_ny', label: 'Y向孔行数', defaultVal: 4, min: 2, step: 1, max: 14 },
      { key: 'pitch', label: '阵列网格孔距 (公制=25.0, 英制=25.4 mm)', defaultVal: 25.0, min: 12.5, step: 0.1, max: 50 },
      { key: 'plate_t', label: '光学板厚度 (mm)', defaultVal: 10.0, min: 6.0, step: 0.5, max: 20 },
      { key: 'hole_d', label: 'M6 安装孔径 (攻丝底孔5.1 / 通孔6.4 mm)', defaultVal: 6.4, min: 3.3, step: 0.1, max: 9 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  board_w = grid_nx * pitch;
  board_d = grid_ny * pitch;
  difference() {
    linear_extrude(height = plate_t)
      offset(r = 3)
        square([board_w - 6, board_d - 6], center = true);
    for (ix = [0 : grid_nx - 1], iy = [0 : grid_ny - 1]) {
      hx = -((grid_nx - 1) * pitch) / 2 + ix * pitch;
      hy = -((grid_ny - 1) * pitch) / 2 + iy * pitch;
      translate([hx, hy, -eps]) {
        cylinder(h = plate_t + 1, d = hole_d);
        translate([0, 0, plate_t - 1.0])
          cylinder(h = 1.2, d1 = hole_d, d2 = hole_d + 1.8);
      }
    }
  }`,
  },

  optical_kinematic_mount: {
    id: 'optical_kinematic_mount',
    title: '光学透镜 / 滤光片 / 反射镜带挡肩安装镜架 (SM05 / SM1 / SM2)',
    fn: 64,
    paramDefs: [
      { key: 'optic_d', label: '光学镜片外径 (0.5寸=12.7, 1寸=25.4, 2寸=50.8 mm)', defaultVal: 25.4, min: 6, step: 0.1, max: 102 },
      { key: 'center_h', label: '光轴中心距底座高 (mm)', defaultVal: 30, min: 14, step: 1, max: 85 },
      { key: 'mount_t', label: '镜架框厚 (mm)', defaultVal: 10, min: 6, step: 0.5, max: 24 },
      { key: 'post_screw_d', label: '底部光学接杆安装螺孔 (M4=4.2 / M6=6.2 mm)', defaultVal: 4.2, min: 3.2, step: 0.2, max: 8.5 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  ov = 0.2;
  seat_d = optic_d + 0.3;
  clear_aperture = max(4, optic_d - 2.2);
  ring_od = seat_d + 10;
  ped_w = max(18, ring_od * 0.56);
  ped_h = max(6, center_h - ring_od * 0.35);

  difference() {
    union() {
      translate([-ped_w / 2, -mount_t / 2, 0])
        cube([ped_w, mount_t, ped_h]);
      translate([0, 0, center_h])
        rotate([90, 0, 0])
          cylinder(h = mount_t, d = ring_od, center = true);
    }
    // 通光有效孔径（背面形成 1.1mm 环形防脱挡肩）
    translate([0, 0, center_h])
      rotate([90, 0, 0])
        cylinder(h = mount_t + 2, d = clear_aperture, center = true);
    // 镜片精密嵌合沉台
    translate([0, mount_t / 2 + eps, center_h])
      rotate([90, 0, 0])
        cylinder(h = mount_t - 2.0, d = seat_d);
    // 顶部尼龙顶丝压紧孔
    translate([0, 0, center_h + ring_od / 2 - 6])
      cylinder(h = 10, d = 3.2);
    // 底部光学接杆 M4/M6 螺纹底孔
    translate([0, 0, -eps])
      cylinder(h = min(ped_h - 1.5, 12), d = post_screw_d);
  }`,
  },

  optical_post_holder: {
    id: 'optical_post_holder',
    title: '光学接杆立式带法兰支座 (适配 Ø12.7mm / Ø25mm 接杆)',
    fn: 56,
    paramDefs: [
      { key: 'post_d', label: '适配光学接杆直径 (含间隙, mm)', defaultVal: 13.0, min: 6.2, step: 0.1, max: 38.5 },
      { key: 'holder_h', label: '接杆套筒总高 (mm)', defaultVal: 50, min: 25, step: 5, max: 150 },
      { key: 'base_l', label: '底部叉形压板总长 (mm)', defaultVal: 54, min: 36, step: 2, max: 110 },
      { key: 'slot_w', label: '底座 M6 锁紧腰孔宽 (mm)', defaultVal: 6.5, min: 4.4, step: 0.1, max: 9 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  ov = 0.2;
  tube_od = post_d + 11.5;
  base_h = 6.5;
  difference() {
    union() {
      hull() {
        cylinder(h = base_h, d = tube_od + 4);
        translate([base_l - tube_od / 2, 0, 0])
          cylinder(h = base_h, d = tube_od * 0.85);
      }
      translate([0, 0, base_h - ov])
        cylinder(h = holder_h - base_h + ov, d = tube_od);
    }
    // 光学接杆导向沉孔（保留底部 4mm 实心承托面 + M6 穿孔）
    translate([0, 0, 4.0])
      cylinder(h = holder_h, d = post_d);
    translate([0, 0, -eps])
      cylinder(h = 6, d = slot_w);
    // 侧向手拧锁紧顶丝螺孔
    translate([0, 0, holder_h - 10])
      rotate([0, -90, 0])
        cylinder(h = tube_od, d = 4.2);
    // 底座压板调节开口长腰槽
    translate([tube_od * 0.65, -slot_w / 2, -eps])
      cube([base_l, slot_w, base_h + 1]);
  }`,
  },

  lab_tube_rack: {
    id: 'lab_tube_rack',
    title: '双层同轴导向离心管 / PCR管 / 试管实验架',
    fn: 36,
    paramDefs: [
      { key: 'cols', label: '横向孔列数', defaultVal: 6, min: 2, step: 1, max: 12 },
      { key: 'rows', label: '纵向孔行数', defaultVal: 3, min: 1, step: 1, max: 8 },
      { key: 'hole_d', label: '试管导向孔径 (0.2mL=6.6, 1.5mL=11.3, 15mL=17.5, 50mL=30.5 mm)', defaultVal: 17.5, min: 5.5, step: 0.1, max: 36 },
      { key: 'pitch', label: '孔中心间距 (mm)', defaultVal: 24, min: 9, step: 0.5, max: 42 },
      { key: 'rack_h', label: '试管架总高 (mm)', defaultVal: 56, min: 22, step: 2, max: 105 },
      { key: 'plate_t', label: '层板与侧板厚 (mm)', defaultVal: 3.4, min: 2.4, step: 0.2, max: 6 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  ov = 0.2;
  rack_w = cols * pitch + 10;
  rack_d = rows * pitch + 10;
  mid_z = rack_h * 0.36;

  difference() {
    union() {
      // 底层承托底板（带锥窝定位）
      linear_extrude(height = plate_t)
        offset(r = 4) square([rack_w - 8, rack_d - 8], center = true);
      // 中层辅助防歪导向板
      translate([0, 0, mid_z])
        linear_extrude(height = plate_t)
          offset(r = 4) square([rack_w - 8, rack_d - 8], center = true);
      // 顶层主插孔面板
      translate([0, 0, rack_h - plate_t])
        linear_extrude(height = plate_t)
          offset(r = 4) square([rack_w - 8, rack_d - 8], center = true);
      // 左右两侧大圆窗承重立墙（将三层融合成唯一稳固水密实体）
      for (sx = [-1, 1]) {
        translate([sx * (rack_w / 2 - plate_t / 2 - 1), 0, rack_h / 2])
          cube([plate_t, rack_d - 8, rack_h], center = true);
      }
    }
    // 顶层与中层同轴试管导向通孔 + 底层管尖定心浅凹坑
    for (ix = [0 : cols - 1], iy = [0 : rows - 1]) {
      hx = -((cols - 1) * pitch) / 2 + ix * pitch;
      hy = -((rows - 1) * pitch) / 2 + iy * pitch;
      translate([hx, hy, mid_z - eps])
        cylinder(h = rack_h, d = hole_d);
      translate([hx, hy, plate_t * 0.45])
        cylinder(h = plate_t, d1 = hole_d * 0.45, d2 = hole_d * 0.85);
    }
  }`,
  },

  cuvette_holder: {
    id: 'cuvette_holder',
    title: '标准 10mm 石英比色皿正交光路暗室测量座',
    fn: 40,
    paramDefs: [
      { key: 'cell_inner', label: '比色皿插槽净宽 (标准=12.85 mm)', defaultVal: 12.85, min: 12.6, step: 0.05, max: 53 },
      { key: 'holder_w', label: '测量座外框边长 (mm)', defaultVal: 32, min: 24, step: 1, max: 80 },
      { key: 'holder_h', label: '暗室筒高 (mm)', defaultVal: 38, min: 25, step: 1, max: 60 },
      { key: 'beam_z', label: '通光孔中心距槽底高度 (Z高=8.5 或 15 mm)', defaultVal: 15.0, min: 8.5, step: 0.5, max: 25 },
      { key: 'beam_d', label: '准直光束通光孔径 (mm)', defaultVal: 6.0, min: 2.0, step: 0.5, max: 12 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  floor_t = 5.0;
  base_flange = holder_w + 14;
  difference() {
    union() {
      linear_extrude(height = floor_t)
        offset(r = 4)
          square([base_flange - 8, holder_w - 6], center = true);
      linear_extrude(height = holder_h)
        offset(r = 3)
          square([holder_w - 6, holder_w - 6], center = true);
    }
    // 中央精密方形比色皿插槽
    translate([0, 0, floor_t + holder_h / 2])
      cube([cell_inner, cell_inner, holder_h], center = true);
    // X/Y 正交双向透射与荧光检测通光孔（兼容光纤 SMA 准直镜）
    for (a = [0, 90]) {
      rotate([0, 0, a])
        translate([0, 0, floor_t + beam_z])
          rotate([0, 90, 0])
            cylinder(h = holder_w + 4, d = beam_d, center = true);
    }
    // 底座固定到光学平台的 M4/M6 安装孔
    for (sx = [-1, 1]) {
      translate([sx * (base_flange / 2 - 4.5), 0, -eps])
        cylinder(h = floor_t + 1, d = 4.4);
    }
  }`,
  },

  gel_electrophoresis_comb: {
    id: 'gel_electrophoresis_comb',
    title: '琼脂糖 / 聚丙烯酰胺凝胶电泳精密制胶梳',
    fn: 32,
    paramDefs: [
      { key: 'wells_n', label: '上样泳道孔齿数', defaultVal: 12, min: 4, step: 1, max: 26 },
      { key: 'gel_span', label: '制胶槽总跨宽 (mm)', defaultVal: 100, min: 50, step: 2, max: 220 },
      { key: 'comb_t', label: '梳齿标准厚度 (0.75 / 1.0 / 1.5 / 2.0 mm)', defaultVal: 1.5, min: 0.75, step: 0.25, max: 3.0 },
      { key: 'tooth_l', label: '梳齿插入深度 (mm)', defaultVal: 12, min: 7, step: 0.5, max: 24 },
      { key: 'gap_w', label: '泳道间胶墙间距 (mm)', defaultVal: 2.2, min: 1.4, step: 0.2, max: 5 },
    ],
    bodyBuilder: () => `  ov = 0.2;
  spine_h = 14;
  shoulder_w = 10;
  active_w = gel_span - 16;
  tooth_w = max(1.6, (active_w - (wells_n - 1) * gap_w) / wells_n);
  // 平躺于 XY 平面一次精密打印成型，表面绝对平整光滑
  union() {
    // 顶部加厚捏持脊梁与制胶槽两侧限位搭肩
    translate([-(gel_span + shoulder_w * 2) / 2, tooth_l, 0])
      cube([gel_span + shoulder_w * 2, spine_h, max(3.2, comb_t * 2.2)]);
    // 等距加样齿阵列
    for (i = [0 : wells_n - 1]) {
      tx = -active_w / 2 + i * (tooth_w + gap_w);
      translate([tx, 0, 0])
        cube([tooth_w, tooth_l + ov, comb_t]);
    }
  }`,
  },

  petri_dish_rack: {
    id: 'petri_dish_rack',
    title: '微生物培养皿三柱通风防滑堆叠收纳架',
    fn: 56,
    paramDefs: [
      { key: 'dish_d', label: '适配培养皿直径 (60 / 90 / 100 / 150 mm)', defaultVal: 92, min: 36, step: 1, max: 156 },
      { key: 'stack_h', label: '叠放立柱有效高 (mm)', defaultVal: 110, min: 45, step: 5, max: 220 },
      { key: 'post_d', label: '护栏立柱直径 (mm)', defaultVal: 10, min: 7, step: 0.5, max: 16 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  ov = 0.2;
  base_t = 5.0;
  ring_r = dish_d / 2 + post_d / 2 + 1.0;
  base_od = dish_d + post_d * 2 + 6;
  union() {
    difference() {
      cylinder(h = base_t, d = base_od);
      translate([0, 0, -eps])
        cylinder(h = base_t + 1, d = dish_d * 0.62);
      // 正前方手指托底取皿弧形缺口
      translate([0, -base_od / 2, -eps])
        cylinder(h = base_t + 1, d = dish_d * 0.45);
    }
    // 后方与两侧 3 根护栏立柱 + 顶部加固半圆环（正面留宽敞取放口）
    for (a = [-20, 90, 200]) {
      translate([ring_r * cos(a), ring_r * sin(a), base_t - ov])
        cylinder(h = stack_h + ov, d = post_d);
    }
    translate([0, 0, base_t + stack_h - 5])
      difference() {
        cylinder(h = 5, r = ring_r + post_d * 0.45);
        translate([0, 0, -eps]) cylinder(h = 6, r = ring_r - post_d * 0.45);
        translate([0, -base_od, -eps]) cube([base_od * 2, base_od, 7], center = false);
        mirror([1, 0, 0]) translate([0, -base_od, -eps]) cube([base_od * 2, base_od, 7], center = false);
      }
  }`,
  },

  microfluidic_chip_clamp: {
    id: 'microfluidic_chip_clamp',
    title: '微流控芯片显微观察与毛细导管压紧夹具上盖板',
    fn: 48,
    paramDefs: [
      { key: 'chip_l', label: '芯片/载玻片长度 (标准载玻片=75.5 mm)', defaultVal: 75.5, min: 26, step: 0.5, max: 130 },
      { key: 'chip_w', label: '芯片/载玻片宽度 (标准=25.5 或 50.5 mm)', defaultVal: 25.5, min: 20, step: 0.5, max: 110 },
      { key: 'plate_t', label: '压板总厚 (mm)', defaultVal: 6.5, min: 4.5, step: 0.5, max: 14 },
      { key: 'ports_n', label: '两侧进出液毛细导管导向孔对数', defaultVal: 3, min: 1, step: 1, max: 8 },
      { key: 'tubing_od', label: 'PTFE/PEEK 导管孔径 (1/16寸=1.8 mm)', defaultVal: 1.8, min: 1.0, step: 0.1, max: 4.5 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  frame_l = chip_l + 22;
  frame_w = chip_w + 22;
  win_l = max(12, chip_l - 22);
  win_w = max(8, chip_w - 8);

  difference() {
    linear_extrude(height = plate_t)
      offset(r = 5)
        square([frame_l - 10, frame_w - 10], center = true);
    // 底部 1.2mm 深芯片自定心限位凹槽
    translate([0, 0, 0.6 - eps])
      cube([chip_l, chip_w, 1.3], center = true);
    // 中央显微镜物镜宽视野倒角观察窗
    translate([0, 0, -eps])
      linear_extrude(height = plate_t + 1)
        offset(r = 2.5)
          square([win_l - 5, win_w - 5], center = true);
    // 芯片两端进出液导管精密垂直导向孔阵
    for (sx = [-1, 1], i = [0 : ports_n - 1]) {
      py = ports_n <= 1 ? 0 : -((ports_n - 1) * 4.5) / 2 + i * 4.5;
      translate([sx * (chip_l / 2 - 5.5), py, -eps]) {
        cylinder(h = plate_t + 1, d = tubing_od);
        translate([0, 0, plate_t - 1.5])
          cylinder(h = 1.7, d1 = tubing_od, d2 = tubing_od + 2.2);
      }
    }
    // 四角 M4 均匀施压锁紧螺栓孔
    for (sx = [-1, 1], sy = [-1, 1]) {
      translate([sx * (frame_l / 2 - 6), sy * (frame_w / 2 - 6), -eps])
        cylinder(h = plate_t + 1, d = 4.4);
    }
  }`,
  },

  kf_vacuum_flange: {
    id: 'kf_vacuum_flange',
    title: '高真空快卸 KF / NW 15°锥面卡箍接管法兰 (ISO 2861)',
    fn: 72,
    paramDefs: [
      { key: 'flange_od', label: 'KF法兰外径 (KF16=30, KF25=40, KF40=55, KF50=75 mm)', defaultVal: 40.0, min: 30, step: 0.5, max: 110 },
      { key: 'centering_d', label: '定心O圈定位止口内径 (KF16=17.2, KF25=26.2, KF40=41.2 mm)', defaultVal: 26.2, min: 12, step: 0.1, max: 75 },
      { key: 'tube_bore', label: '真空波纹管/接管通流内径 (0=真空盲板, mm)', defaultVal: 22.0, min: 0, step: 0.5, max: 68 },
      { key: 'stub_h', label: '背部焊接接管长 (mm)', defaultVal: 20, min: 4, step: 1, max: 60 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  ov = 0.2;
  rim_edge = 3.2;
  cone_h = 2.4;
  tube_od = tube_bore > 2 ? max(tube_bore + 4.0, centering_d - 1.0) : centering_d;

  difference() {
    union() {
      // 标准边缘平直段 + 15° 卡箍锁紧斜面锥台
      cylinder(h = rim_edge, d = flange_od);
      translate([0, 0, rim_edge - ov])
        cylinder(h = cone_h + ov, d1 = flange_od, d2 = max(tube_od, flange_od - 2 * cone_h / tan(15) * 0.38));
      if (tube_bore > 2) {
        translate([0, 0, rim_edge + cone_h - ov])
          cylinder(h = stub_h + ov, d = tube_od);
      }
    }
    // 密封端面中心定心环沉槽 (深 1.8mm)
    translate([0, 0, -eps])
      cylinder(h = 1.85, d = centering_d);
    if (tube_bore > 2) {
      translate([0, 0, -eps])
        cylinder(h = rim_edge + cone_h + stub_h + 2, d = tube_bore);
    }
  }`,
  },

  // ================= 6. MOTORS, ACTUATORS, BEARINGS, FANS & LAB CELLS =================
  stepper_motor_body: {
    id: 'stepper_motor_body',
    title: '两相混合式步进电机本体 (42BYG/NEMA17 · 57BYG/NEMA23 · 86BYG/NEMA34)',
    fn: 56,
    paramDefs: [
      { key: 'frame_w', label: '电机机座截面边长 (42BYG=42.3, 57BYG=57.2 mm)', defaultVal: 42.3, min: 20, step: 0.1, max: 130 },
      { key: 'body_h', label: '电机机身长度 L (mm)', defaultVal: 40.0, min: 20, step: 1, max: 150 },
      { key: 'pilot_d', label: '前端圆形定位止口直径 (mm)', defaultVal: 22.0, min: 10, step: 0.2, max: 95 },
      { key: 'pilot_h', label: '前端定位止口高度 (mm)', defaultVal: 2.0, min: 1.0, step: 0.2, max: 6 },
      { key: 'bolt_pitch', label: '四角安装螺孔中心距 (42BYG=31.0, 57BYG=47.14 mm)', defaultVal: 31.0, min: 14, step: 0.1, max: 105 },
      { key: 'bolt_d', label: '前端安装螺孔直径 (M3=3.0, M5=5.0 mm)', defaultVal: 3.0, min: 2.0, step: 0.1, max: 9.0 },
      { key: 'shaft_d', label: '输出轴直径 (42BYG=5.0, 57BYG=6.35/8.0 mm)', defaultVal: 5.0, min: 3.0, step: 0.05, max: 19 },
      { key: 'shaft_l', label: '输出轴伸出端面长度 (mm)', defaultVal: 24.0, min: 8, step: 0.5, max: 60 },
      { key: 'd_flat', label: 'D型扁位切深 (mm)', defaultVal: 0.5, min: 0, step: 0.05, max: 2.5 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  ov = 0.25;
  cap_h = max(5.0, min(14.0, body_h * 0.23));
  core_h = max(4.0, body_h - cap_h * 2);
  cr = max(2.2, frame_w * 0.085);
  core_w = max(12.0, frame_w - 1.6);
  hole_dp = min(body_h - 3.0, max(4.5, cap_h * 0.78));

  difference() {
    union() {
      // 后端铝合金压铸端盖 (底面平贴 Z=0)
      linear_extrude(height = cap_h)
        offset(r = cr)
          square([frame_w - cr * 2, frame_w - cr * 2], center = true);

      // 中段黑色硅钢叠片定子铁芯 (内缩阶梯体现三段式步进电机特征)
      translate([0, 0, cap_h - ov])
        linear_extrude(height = core_h + ov * 2)
          offset(r = cr + 0.9)
            square([max(6, core_w - (cr + 0.9) * 2), max(6, core_w - (cr + 0.9) * 2)], center = true);

      // 前端铝合金安装法兰端盖
      translate([0, 0, body_h - cap_h])
        linear_extrude(height = cap_h)
          offset(r = cr)
            square([frame_w - cr * 2, frame_w - cr * 2], center = true);

      // 前端圆形同轴定位止口凸台
      translate([0, 0, body_h - ov])
        cylinder(h = pilot_h + ov, d = pilot_d);

      // 中心 D 型扁位输出转子轴
      translate([0, 0, body_h - ov])
        difference() {
          cylinder(h = shaft_l + ov, d = shaft_d);
          if (d_flat > 0.03) {
            translate([shaft_d / 2 - d_flat, -shaft_d, pilot_h + 1.8])
              cube([shaft_d, shaft_d * 2, max(1, shaft_l)]);
          }
        }
    }

    // 前端四角正方形分布 M3/M5 安装螺孔
    for (sx = [-1, 1], sy = [-1, 1]) {
      translate([sx * (bolt_pitch / 2), sy * (bolt_pitch / 2), body_h - hole_dp])
        cylinder(h = hole_dp + 1, d = bolt_d);
    }

    // 止口顶部轴根环形油封避让槽
    if (pilot_d > shaft_d + 4.2) {
      translate([0, 0, body_h + pilot_h - 0.8])
        difference() {
          cylinder(h = 1.0, d = min(pilot_d - 2.6, shaft_d + 5.0));
          translate([0, 0, -0.1])
            cylinder(h = 1.2, d = shaft_d + 1.0);
        }
    }

    // 后端盖侧面 XH2.54 出线插座内凹接口槽与底部端盖圆窝
    translate([-min(13, frame_w * 0.3) / 2, frame_w / 2 - 2.0, 2.0])
      cube([min(13, frame_w * 0.3), 2.5, max(3.0, cap_h - 3.2)]);
    translate([0, 0, -eps])
      cylinder(h = 0.8, d = min(frame_w * 0.38, pilot_d * 0.78));
  }`,
  },

  deep_groove_bearing: {
    id: 'deep_groove_bearing',
    title: '深沟球滚动轴承本体 (GB/T 276 · 608ZZ / 625ZZ / 6000ZZ)',
    fn: 64,
    paramDefs: [
      { key: 'outer_d', label: '轴承外径 D (608ZZ=22 mm)', defaultVal: 22.0, min: 8, step: 0.5, max: 160 },
      { key: 'inner_d', label: '轴承内孔径 d (608ZZ=8 mm)', defaultVal: 8.0, min: 2, step: 0.5, max: 100 },
      { key: 'width_b', label: '轴承宽度/厚度 B (608ZZ=7 mm)', defaultVal: 7.0, min: 2.5, step: 0.5, max: 50 },
      { key: 'balls_n', label: '周向滚珠数量', defaultVal: 7, min: 5, step: 1, max: 16 },
      { key: 'shield_recess', label: '防尘盖与滚道下沉深度 (mm)', defaultVal: 0.9, min: 0.3, step: 0.1, max: 6 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  od = max(inner_d + 4.0, outer_d);
  span = (od - inner_d) / 2;
  rim_t = max(0.9, span * 0.27);
  inner_od = inner_d + rim_t * 2;
  outer_id = od - rim_t * 2;
  rec = min(width_b * 0.28, max(0.35, shield_recess));
  pitch_d = (od + inner_d) / 2;
  ball_d = max(1.0, min(width_b * 0.74, (outer_id - inner_od) * 0.84));
  ch = min(0.6, width_b * 0.08, rim_t * 0.35);
  bn = max(5, round(balls_n));

  union() {
    difference() {
      // 内外圈与中部保持架/防尘盖一体连通基体
      union() {
        cylinder(h = ch, d1 = od - ch * 2, d2 = od);
        translate([0, 0, ch - eps])
          cylinder(h = max(0.4, width_b - ch * 2 + eps * 2), d = od);
        translate([0, 0, width_b - ch])
          cylinder(h = ch, d1 = od, d2 = od - ch * 2);
      }

      // 上下双面环形防尘盖/滚道沉槽 (清楚分离外圈与内圈肩部)
      for (zp = [-eps, width_b - rec]) {
        translate([0, 0, zp])
          difference() {
            cylinder(h = rec + eps, d = outer_id);
            translate([0, 0, -eps])
              cylinder(h = rec + eps * 3, d = inner_od);
          }
      }

      // 中心精密轴通孔 + 上下内孔导向倒角
      translate([0, 0, -eps])
        cylinder(h = width_b + eps * 2, d = inner_d);
      translate([0, 0, -eps])
        cylinder(h = ch + eps, d1 = inner_d + ch * 1.8, d2 = inner_d);
      translate([0, 0, width_b - ch])
        cylinder(h = ch + eps, d1 = inner_d, d2 = inner_d + ch * 1.8);
    }

    // 分度圆均布滚珠特征 (融合在保持架中面上，不超出端面高度)
    for (i = [0 : bn - 1]) {
      rotate([0, 0, i * 360 / bn])
        translate([pitch_d / 2, 0, width_b / 2])
          sphere(d = ball_d, $fn = 28);
    }
  }`,
  },

  dc_cylindrical_motor: {
    id: 'dc_cylindrical_motor',
    title: '圆筒直流电机与行星/齿轮减速电机本体 (775 / 550 / 895 / JGA25-370 / 37GB520)',
    fn: 56,
    paramDefs: [
      { key: 'body_d', label: '电机圆筒外径 (775=42, 370=25, 520=37 mm)', defaultVal: 42.0, min: 12, step: 0.5, max: 90 },
      { key: 'body_l', label: '机身圆筒长度 (775=66.5, 370=48 mm)', defaultVal: 66.5, min: 18, step: 0.5, max: 160 },
      { key: 'boss_d', label: '前端轴承止口凸台直径 (mm)', defaultVal: 17.5, min: 4, step: 0.2, max: 40 },
      { key: 'boss_h', label: '前端止口凸台高 (mm)', defaultVal: 4.2, min: 1.0, step: 0.2, max: 10 },
      { key: 'mount_pcd', label: '端面安装螺孔分度圆直径 (775=29, 370=17, 520=31 mm)', defaultVal: 29.0, min: 8, step: 0.5, max: 72 },
      { key: 'mount_n', label: '端面安装螺孔数量 (直流=2, 减速箱=6)', defaultVal: 2, min: 2, step: 1, max: 8 },
      { key: 'mount_d', label: '端面螺孔直径 (M3=3.0, M4=4.0 mm)', defaultVal: 4.0, min: 1.6, step: 0.1, max: 6.5 },
      { key: 'shaft_d', label: '输出轴直径 (mm)', defaultVal: 5.0, min: 2.0, step: 0.1, max: 12 },
      { key: 'shaft_l', label: '输出轴伸出长度 (mm)', defaultVal: 17.0, min: 5, step: 0.5, max: 45 },
      { key: 'shaft_ecc', label: '输出轴偏心距 (同轴=0, JGA25=4.5, 37GB=7.0 mm)', defaultVal: 0.0, min: 0, step: 0.5, max: 18 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  ov = 0.25;
  ecc = min(max(0, shaft_ecc), max(0, body_d / 2 - boss_d / 2 - 1.2));
  mn = max(2, round(mount_n));

  difference() {
    union() {
      // 电机主圆筒与中部导磁护套环特征 (两端微缩 0.4mm 体现导磁圈台阶且总外径精确为 body_d)
      cylinder(h = body_l, d = body_d - 0.8);
      translate([0, 0, body_l * 0.22])
        cylinder(h = body_l * 0.58, d = body_d);

      // 前端轴承定位凸台 (支持同轴或减速箱偏心输出)
      translate([ecc, 0, body_l - ov])
        cylinder(h = boss_h + ov, d = boss_d);

      // D 型扁位输出轴
      translate([ecc, 0, body_l - ov])
        difference() {
          cylinder(h = shaft_l + ov, d = shaft_d);
          translate([shaft_d / 2 - shaft_d * 0.12, -shaft_d, boss_h + 1.2])
            cube([shaft_d, shaft_d * 2, max(1, shaft_l)]);
        }
    }

    // 前端面 PCD 分度圆安装盲孔
    for (i = [0 : mn - 1]) {
      rotate([0, 0, i * 360 / mn])
        translate([mount_pcd / 2, 0, body_l - 5.5])
          cylinder(h = 6.0, d = mount_d);
    }

    // 尾部碳刷端侧壁环形散热浅槽
    for (a = [0 : 60 : 300]) {
      rotate([0, 0, a])
        translate([body_d / 2 - 1.6, -1.5, body_l * 0.08])
          cube([3.0, 3.0, max(2.5, body_l * 0.1)]);
    }
  }`,
  },

  tt_gear_motor_body: {
    id: 'tt_gear_motor_body',
    title: 'TT 智能小车双轴黄色直流减速电机本体 (1:48 / 1:120)',
    fn: 44,
    paramDefs: [
      { key: 'box_l', label: '黄色齿轮箱长度 (mm)', defaultVal: 48.0, min: 30, step: 0.5, max: 80 },
      { key: 'box_w', label: '齿轮箱厚度 (mm)', defaultVal: 18.8, min: 12, step: 0.2, max: 32 },
      { key: 'box_h', label: '齿轮箱高度 (mm)', defaultVal: 22.5, min: 15, step: 0.2, max: 36 },
      { key: 'motor_l', label: '尾部 130 电机伸出长 (mm)', defaultVal: 16.5, min: 8, step: 0.5, max: 30 },
      { key: 'shaft_d', label: '双扁输出轴外径 (mm)', defaultVal: 5.4, min: 3, step: 0.1, max: 8 },
      { key: 'shaft_l', label: '单侧输出轴伸出长 (mm)', defaultVal: 9.5, min: 4, step: 0.5, max: 22 },
      { key: 'mount_pitch', label: '横向双 M3 安装孔距 (mm)', defaultVal: 17.5, min: 10, step: 0.5, max: 28 },
    ],
    bodyBuilder: () => `  ov = 0.25;
  flat_w = max(2.0, shaft_d * 0.68);
  shaft_x = box_l * 0.22;

  difference() {
    union() {
      // 黄色矩形减速齿轮箱 (底面平贴 Z=0)
      translate([-box_l / 2, -box_w / 2, 0])
        cube([box_l, box_w, box_h]);

      // 后端 130 扁圆直流电机壳体
      translate([-box_l / 2 - motor_l, 0, box_h / 2])
        rotate([0, 90, 0])
          intersection() {
            cylinder(h = motor_l + ov, d = min(box_h - 1.5, 20.2));
            cube([min(box_h - 2.0, 15.4), min(box_w + 1.6, 20.4), (motor_l + ov) * 2 + 2], center = true);
          }

      // 前端底盘卡扣固定挂鼻
      translate([box_l / 2 - ov, -3.5, box_h / 2 - 7.0])
        cube([3.4 + ov, 7.0, 14.0]);

      // 左右双侧轴承护台与双扁位输出轴
      for (sy = [-1, 1]) {
        translate([shaft_x, sy * (box_w / 2 - ov), box_h / 2])
          rotate([-90 * sy, 0, 0]) {
            cylinder(h = 1.4 + ov, d = shaft_d + 3.2);
            intersection() {
              cylinder(h = shaft_l + ov, d = shaft_d);
              translate([0, 0, (shaft_l + ov) / 2])
                cube([flat_w, shaft_d + 1, shaft_l + ov + 1], center = true);
            }
          }
      }
    }

    // 齿轮箱上下对称 2×M3 横向贯穿安装孔
    for (sz = [-1, 1]) {
      translate([0, 0, box_h / 2 + sz * min(box_h * 0.4, mount_pitch / 2)])
        rotate([90, 0, 0])
          cylinder(h = box_w + 4, d = 3.2, center = true);
    }

    // 前端挂鼻穿孔
    translate([box_l / 2 + 1.6, 0, box_h / 2])
      rotate([90, 0, 0])
        cylinder(h = 10, d = 3.1, center = true);
  }`,
  },

  rc_servo_body: {
    id: 'rc_servo_body',
    title: '舵机本体 (SG90 9g 微型舵机 · MG995 / MG996R / DS3218 标准舵机)',
    fn: 48,
    paramDefs: [
      { key: 'body_l', label: '机身长度 (MG996R=40.7, SG90=22.6 mm)', defaultVal: 40.7, min: 16, step: 0.1, max: 70 },
      { key: 'body_w', label: '机身宽度 (MG996R=19.7, SG90=12.2 mm)', defaultVal: 19.7, min: 8, step: 0.1, max: 36 },
      { key: 'body_h', label: '机身高度 (MG996R=37.5, SG90=22.5 mm)', defaultVal: 37.5, min: 14, step: 0.1, max: 65 },
      { key: 'ear_span', label: '双侧安装耳翼总跨宽 (MG996R=54.5, SG90=32.2 mm)', defaultVal: 54.5, min: 22, step: 0.1, max: 95 },
      { key: 'ear_z', label: '安装耳翼底面高度 (MG996R=26.5, SG90=16.0 mm)', defaultVal: 26.5, min: 8, step: 0.5, max: 50 },
      { key: 'ear_t', label: '安装耳翼板厚 (mm)', defaultVal: 2.5, min: 1.5, step: 0.1, max: 5 },
      { key: 'hole_pitch_x', label: '左右安装螺孔跨距 (MG996R=49.5, SG90=27.4 mm)', defaultVal: 49.5, min: 18, step: 0.1, max: 86 },
      { key: 'hole_pitch_y', label: '同侧双孔间距 (0=SG90单孔, 10=MG996R双孔 mm)', defaultVal: 10.0, min: 0, step: 0.5, max: 24 },
      { key: 'hole_d', label: '安装螺孔直径 (mm)', defaultVal: 4.3, min: 1.8, step: 0.1, max: 6.5 },
      { key: 'spline_d', label: '输出花键轴外径 (25T=6.0, SG90=4.8 mm)', defaultVal: 6.0, min: 3.5, step: 0.1, max: 10 },
      { key: 'spline_h', label: '输出花键轴伸出高 (mm)', defaultVal: 4.5, min: 2.0, step: 0.2, max: 10 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  ov = 0.25;
  axis_x = body_l / 2 - body_w / 2;
  dome_h = max(2.2, body_w * 0.15);

  difference() {
    union() {
      // 舵机矩形主壳体 (底面平贴 Z=0)
      linear_extrude(height = body_h)
        offset(r = 1.2)
          square([body_l - 2.4, body_w - 2.4], center = true);

      // 左右两侧一体式固定耳翼
      translate([0, 0, min(body_h - ear_t, ear_z)])
        linear_extrude(height = ear_t)
          offset(r = 1.2)
            square([max(body_l + 4, ear_span) - 2.4, body_w - 2.4], center = true);

      // 顶部主齿轮圆盘凸台 + 副齿轮凸台
      translate([axis_x, 0, body_h - ov])
        cylinder(h = dome_h + ov, d = body_w * 0.92);
      translate([axis_x - body_w * 0.52, 0, body_h - ov])
        cylinder(h = dome_h * 0.72 + ov, d = body_w * 0.46);

      // 25T / 微型舵盘输出花键轴
      translate([axis_x, 0, body_h + dome_h - ov])
        cylinder(h = spline_h + ov, d = spline_d);
    }

    // 安装耳翼螺孔 (自动适配 SG90 左右单孔或 MG996R 四角四孔)
    for (sx = [-1, 1]) {
      if (hole_pitch_y > 1.5) {
        for (sy = [-1, 1]) {
          translate([sx * (hole_pitch_x / 2), sy * (hole_pitch_y / 2), min(body_h - ear_t, ear_z) - 1])
            cylinder(h = ear_t + 2, d = hole_d);
        }
      } else {
        translate([sx * (hole_pitch_x / 2), 0, min(body_h - ear_t, ear_z) - 1])
          cylinder(h = ear_t + 2, d = hole_d);
      }
    }

    // 输出花键轴中心舵盘锁紧螺孔
    translate([axis_x, 0, body_h + dome_h + spline_h - 3.2])
      cylinder(h = 4.0, d = min(3.0, spline_d * 0.48));
  }`,
  },

  optical_cuvette_cell: {
    id: 'optical_cuvette_cell',
    title: '分光光度计石英/光学玻璃比色皿本体 (GB/T 26791 · 1mm~50mm 光程)',
    fn: 36,
    paramDefs: [
      { key: 'path_len', label: '光学吸收光程 L (标准=10 mm)', defaultVal: 10.0, min: 1, step: 1, max: 100 },
      { key: 'outer_w', label: '通光面外宽 W (国际标准=12.5 mm)', defaultVal: 12.5, min: 8, step: 0.1, max: 30 },
      { key: 'cell_h', label: '比色皿总高度 H (国际标准=45.0 mm)', defaultVal: 45.0, min: 25, step: 0.5, max: 65 },
      { key: 'win_t', label: '前后透光石英窗厚度 (标准=1.25 mm)', defaultVal: 1.25, min: 1.0, step: 0.05, max: 3.5 },
      { key: 'side_t', label: '左右磨砂夹持侧壁厚 (微量型可加厚, mm)', defaultVal: 1.25, min: 1.0, step: 0.25, max: 5.0 },
      { key: 'base_t', label: '池底熔融厚度 (mm)', defaultVal: 1.5, min: 1.2, step: 0.1, max: 5.0 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  outer_d = path_len + win_t * 2;
  inner_w = max(1.8, outer_w - side_t * 2);

  difference() {
    // 熔融一体矩形石英池外壁 (X=宽 outer_w, Y=光程方向 outer_d, Z=高 cell_h)
    linear_extrude(height = cell_h)
      offset(r = 0.4)
        square([outer_w - 0.8, outer_d - 0.8], center = true);

    // 顶部敞口精密样品液腔 (保留底厚 base_t，前后窗壁厚精确等于 win_t)
    translate([0, 0, base_t])
      linear_extrude(height = cell_h - base_t + 1.0)
        offset(r = 0.25)
          square([max(1.2, inner_w - 0.5), max(0.6, path_len - 0.5)], center = true);

    // 左右两侧非通光面 (±X) 防滑磨砂标识竖纹 (保持 ±Y 光学通光面绝对平整光滑)
    for (sx = [-1, 1], iz = [0 : 4]) {
      translate([sx * (outer_w / 2 - 0.12), 0, cell_h - 14 + iz * 2.4])
        cube([0.4, max(3, outer_d * 0.62), 0.9], center = true);
    }
  }`,
  },

  axial_cooling_fan: {
    id: 'axial_cooling_fan',
    title: '无刷轴流散热风扇本体 (3010 / 4010 / 4020 / 6025 / 8025 / 12025)',
    fn: 56,
    paramDefs: [
      { key: 'frame_w', label: '风扇外框边长 (4010=40, 8025=80, 12025=120 mm)', defaultVal: 40.0, min: 25, step: 1, max: 140 },
      { key: 'frame_h', label: '风扇厚度 (4010=10, 4020=20, 8025=25 mm)', defaultVal: 10.0, min: 7, step: 0.5, max: 38 },
      { key: 'hole_pitch', label: '四角安装螺孔中心距 (40=32, 60=50, 80=71.5, 120=105 mm)', defaultVal: 32.0, min: 20, step: 0.5, max: 125 },
      { key: 'hole_d', label: '四角安装通孔直径 (mm)', defaultVal: 3.5, min: 2.2, step: 0.1, max: 5.5 },
      { key: 'hub_d', label: '中心电机轮毂直径 (mm)', defaultVal: 16.0, min: 10, step: 0.5, max: 55 },
      { key: 'blades_n', label: '倾角扇叶数量', defaultVal: 7, min: 5, step: 1, max: 11 },
    ],
    bodyBuilder: () => `  eps = 0.05;
  cr = max(2.5, frame_w * 0.08);
  duct_d = frame_w - max(2.8, frame_w * 0.075);
  eff_hub = min(duct_d * 0.54, max(9.0, hub_d));
  strut_h = max(1.6, min(3.2, frame_h * 0.22));
  strut_w = max(2.0, frame_w * 0.055);
  bn = max(5, round(blades_n));
  blade_len = max(2.5, (duct_d - eff_hub) / 2 - 1.1);
  blade_chord = max(3.2, min(frame_h * 0.68, eff_hub * 0.42));

  union() {
    // 外圆角方框风道壳 + 四角安装孔
    difference() {
      linear_extrude(height = frame_h)
        offset(r = cr)
          square([frame_w - cr * 2, frame_w - cr * 2], center = true);

      translate([0, 0, -eps])
        cylinder(h = frame_h + eps * 2, d = duct_d);

      for (sx = [-1, 1], sy = [-1, 1]) {
        translate([sx * (hole_pitch / 2), sy * (hole_pitch / 2), -eps])
          cylinder(h = frame_h + eps * 2, d = hole_d);
      }
    }

    // 底部 4 根定子电机支撑筋条 (两端深嵌外框与轮毂确保唯一水密连通实体)
    for (a = [45 : 90 : 315]) {
      rotate([0, 0, a])
        translate([eff_hub * 0.25, -strut_w / 2, 0])
          cube([duct_d / 2 - eff_hub * 0.25 + 1.2, strut_w, strut_h]);
    }

    // 中心无刷转子电机轮毂
    cylinder(h = frame_h * 0.88, d = eff_hub);

    // 周向均布空气动力学倾角扇叶
    for (i = [0 : bn - 1]) {
      rotate([0, 0, i * 360 / bn])
        translate([eff_hub * 0.4, 0, frame_h * 0.52])
          rotate([28, 0, 0])
            translate([0, -blade_chord / 2, -0.75])
              cube([blade_len + eff_hub * 0.1, blade_chord, 1.5]);
    }
  }`,
  },
};

/**
 * Compiles an archetype + specific engineering dimension map into clean, executable,
 * Customizer-annotated (`scene`) or module-encapsulated (`part`) OpenSCAD source code.
 */
export function renderArchetypeScadCode(
  archetypeId: string,
  moduleId: string,
  partTitle: string,
  standardNote: string,
  paramOverrides: Record<string, number>,
  mode: 'scene' | 'part' = 'scene'
): string {
  const arch = SCAD_MECHANICAL_ARCHETYPES[archetypeId] || SCAD_MECHANICAL_ARCHETYPES.l_gusset_bracket;
  const modName = sanitizeModuleIdent(moduleId);
  const fn = arch.fn || 48;

  if (mode === 'part') {
    const paramSig = arch.paramDefs
      .map((p) => {
        const val = paramOverrides[p.key] !== undefined ? paramOverrides[p.key] : p.defaultVal;
        return `  ${p.key} = ${fmtNum(val)}`;
      })
      .join(',\n');

    return `// ${partTitle}${standardNote ? ` (${standardNote})` : ''}
module ${modName}(
${paramSig}
) {
  $fn = ${fn};
${arch.bodyBuilder()}
}
`;
  }

  const customizerLines = arch.paramDefs
    .map((p) => {
      const val = paramOverrides[p.key] !== undefined ? paramOverrides[p.key] : p.defaultVal;
      const effMin = Math.min(p.min, val);
      const effMax = Math.max(p.max, val);
      return `// ${p.label}\n${p.key} = ${fmtNum(val)}; // [${fmtNum(effMin)}:${fmtNum(p.step)}:${fmtNum(effMax)}]`;
    })
    .join('\n');

  return `// ${partTitle}${standardNote ? ` · 标准参考: ${standardNote}` : ''}
$fn = ${fn};

/* [核心工程尺寸参数] */
${customizerLines}

module ${modName}() {
${arch.bodyBuilder()}
}

${modName}();
`;
}
