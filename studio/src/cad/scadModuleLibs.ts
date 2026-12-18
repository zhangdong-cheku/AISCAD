/**
 * Standard reusable OpenSCAD module libraries (`/work/lib/*.scad`) and
 * ready-to-load 3D mechanical assembly templates for ESP32 & robotics makers.
 */

import { SIM_ACTUATOR_LIB_SOURCE } from './simActuatorParts';

export interface ScadExportedModuleDoc {
  name: string;
  signature: string;
  callExample: string;
  summary: string;
}

export interface ScadModuleLibraryFile {
  /** Virtual FS path under `/work/`, e.g. `lib/servos_motors.scad` */
  path: string;
  title: string;
  badge: string;
  summary: string;
  source: string;
  exports: ScadExportedModuleDoc[];
}

export const SCAD_MODULE_LIBRARIES: ScadModuleLibraryFile[] = [
  {
    path: 'lib/sim_actuators.scad',
    title: '物理仿真电机与舵机定转子库',
    badge: 'TT / 775 / 995 / 42BYG / 57BYG / MG995',
    summary: '支持 $sim_part 定转子双模态分离编译的电动机与舵机参数化物理驱动库。',
    exports: [
      {
        name: 'sim_electric_motor_impl',
        signature: 'sim_electric_motor_impl(motor_preset="TT", shaft_len=12, double_shaft=1)',
        callExample: 'sim_electric_motor_impl(motor_preset="TT", shaft_len=12);',
        summary: '参数化电动机定子机壳与 D 型转子输出轴（TT / N20 / 370 / 775 / 995 / NEMA17 / 42BYG / 57BYG）',
      },
      {
        name: 'sim_servo_actuator_impl',
        signature: 'sim_servo_actuator_impl(servo_preset="SG90", horn_style="cross", horn_radius=16)',
        callExample: 'sim_servo_actuator_impl(servo_preset="SG90", horn_style="cross");',
        summary: '参数化舵机定子机壳与花键转子舵盘（SG90 / MG995 / MG996R / DS3218，十字、单臂、圆盘或 U 型架）',
      },
    ],
    source: SIM_ACTUATOR_LIB_SOURCE,
  },
  {
    path: 'lib/servos_motors.scad',
    title: '舵机与电机标准库',
    badge: '40mm标准舵机 / SG90 / NEMA17',
    summary: '含 40.7×19.7mm 标准金属舵机 1:1 机身与面板开孔、SG90 9g 微型舵机、25T 舵盘孔阵及 NEMA17 42步进电机孔位。',
    exports: [
      {
        name: 'std_servo_body',
        signature: 'std_servo_body(horn_angle=0, show_horn=1)',
        callExample: 'std_servo_body(horn_angle=0, show_horn=1);',
        summary: '1:1 标准金属齿轮舵机 (40.7×19.7×37.5mm 机身 + 54.5mm 双耳法兰 + 25T 十字舵盘)',
      },
      {
        name: 'std_servo_cutout',
        signature: 'std_servo_cutout(panel_t=6, clearance=0.4)',
        callExample: 'std_servo_cutout(panel_t=6, clearance=0.4);',
        summary: '标准舵机穿板矩形槽 + 4×M4 安装螺丝孔差集挖孔模 (孔距 49.5×10mm)',
      },
      {
        name: 'sg90_body',
        signature: 'sg90_body(horn_angle=0)',
        callExample: 'sg90_body(horn_angle=0);',
        summary: '1:1 SG90 9g 微型舵机参考模型 (22.6×12.2×22.5mm + 双耳固定翼)',
      },
      {
        name: 'nema17_cutout',
        signature: 'nema17_cutout(panel_t=8, clearance=0.3)',
        callExample: 'nema17_cutout(panel_t=8, clearance=0.3);',
        summary: 'NEMA17 42步进电机 Ø22.6mm 止口中心孔 + 31×31mm 四角 M3 通孔',
      },
    ],
    source: `// OpenSCAD 标准库：舵机与电机 (lib/servos_motors.scad)
// 尺寸依据 40.7x19.7mm 标准舵机 / SG90 / NEMA17 机械安装图纸 (单位: mm)

module std_servo_body(horn_angle=0, show_horn=1) {
  sim_role = is_undef($sim_part) ? "all" : $sim_part;
  show_stator = (sim_role == "all" || sim_role == "stator");
  show_rotor  = (sim_role == "all" || sim_role == "rotor");
  body_w = 40.7;
  body_d = 19.7;
  body_h = 37.5;
  tab_w = 54.5;
  tab_t = 2.5;
  // 机身中心在原点，底面 z = -body_h/2
  union() {
    if (show_stator) {
      // 主壳体
      cube([body_w, body_d, body_h], center=true);
      // 双侧安装耳翼（距底面 27.5mm）
      difference() {
        translate([0, 0, -body_h / 2 + 27.5 + tab_t / 2])
          cube([tab_w, body_d, tab_t], center=true);
        for (sx = [-1, 1], sy = [-1, 1]) {
          translate([sx * 24.75, sy * 5.0, -body_h / 2 + 27.5 + tab_t / 2])
            cylinder(h=tab_t + 3, r=2.1, center=true, $fn=24);
        }
      }
      // 顶部轴承凸台
      translate([10.0, 0, body_h / 2 + 2.0])
        cylinder(h=4.0, r=6.5, center=true, $fn=32);
    }
    if (show_rotor) {
      // 25T 铜齿输出轴
      translate([10.0, 0, body_h / 2 + 5.2])
        cylinder(h=5.5, r=3.0, center=true, $fn=25);
      // 可选 25T 十字舵盘
      if (show_horn > 0) {
        translate([10.0, 0, body_h / 2 + 7.2])
          rotate([0, 0, horn_angle]) {
            cylinder(h=2.4, r=7.5, center=true, $fn=32);
            hull() {
              translate([-16, 0, 0]) cylinder(h=2.0, r=2.8, center=true, $fn=20);
              translate([16, 0, 0]) cylinder(h=2.0, r=2.8, center=true, $fn=20);
            }
            hull() {
              translate([0, -13, 0]) cylinder(h=2.0, r=2.6, center=true, $fn=20);
              translate([0, 13, 0]) cylinder(h=2.0, r=2.6, center=true, $fn=20);
            }
          }
      }
    }
  }
}

module std_servo_cutout(panel_t=6, clearance=0.4) {
  union() {
    cube([40.7 + clearance * 2, 19.7 + clearance * 2, panel_t + 2], center=true);
    for (sx = [-1, 1], sy = [-1, 1]) {
      translate([sx * 24.75, sy * 5.0, 0])
        cylinder(h=panel_t + 4, r=2.15, center=true, $fn=24);
    }
  }
}

module sg90_body(horn_angle=0) {
  sim_role = is_undef($sim_part) ? "all" : $sim_part;
  show_stator = (sim_role == "all" || sim_role == "stator");
  show_rotor  = (sim_role == "all" || sim_role == "rotor");
  w = 22.6;
  d = 12.2;
  h = 22.5;
  union() {
    if (show_stator) {
      cube([w, d, h], center=true);
      difference() {
        translate([0, 0, -h / 2 + 16.0])
          cube([32.2, d, 2.2], center=true);
        for (sx = [-1, 1]) {
          translate([sx * 13.7, 0, -h / 2 + 16.0])
            cylinder(h=6, r=1.1, center=true, $fn=20);
        }
      }
      translate([w / 2 - 5.8, 0, h / 2 + 2.2])
        cylinder(h=4.4, r=5.6, center=true, $fn=28);
    }
    if (show_rotor) {
      translate([w / 2 - 5.8, 0, h / 2 + 3.6])
        cylinder(h=3.6, r=2.3, center=true, $fn=20);
      translate([w / 2 - 5.8, 0, h / 2 + 5.2])
        rotate([0, 0, horn_angle])
          hull() {
            cylinder(h=1.8, r=3.5, center=true, $fn=20);
            translate([14, 0, 0]) cylinder(h=1.8, r=2.0, center=true, $fn=18);
          }
    }
  }
}

module nema17_cutout(panel_t=8, clearance=0.3) {
  union() {
    cylinder(h=panel_t + 2, r=11.0 + clearance, center=true, $fn=40);
    for (sx = [-1, 1], sy = [-1, 1]) {
      translate([sx * 15.5, sy * 15.5, 0])
        cylinder(h=panel_t + 4, r=1.7, center=true, $fn=24);
    }
  }
}
`,
  },
  {
    path: 'lib/esp32_footprints.scad',
    title: 'ESP32 与外设孔位库',
    badge: 'DevKit / USB-C / OLED',
    summary: '提供 ESP32 开发板四角 PCB 铜柱组、Type-C 胶囊接口挖孔、0.96寸 OLED 窗口及 HC-SR04 探头开孔模。',
    exports: [
      {
        name: 'esp32_devkit_pillars',
        signature: 'esp32_devkit_pillars(pitch_x=48, pitch_y=23.5, h=5, screw_d=2.2)',
        callExample: 'esp32_devkit_pillars(pitch_x=48, pitch_y=23.5, h=5, screw_d=2.2);',
        summary: 'ESP32 开发板四角空心支撑定位柱组',
      },
      {
        name: 'usbc_capsule_hole',
        signature: 'usbc_capsule_hole(depth=8, w=9.6, h=3.8)',
        callExample: 'usbc_capsule_hole(depth=8, w=9.6, h=3.8);',
        summary: 'USB Type-C 圆角胶囊型侧壁穿孔模（横向沿 X 穿透）',
      },
      {
        name: 'oled096_window_hole',
        signature: 'oled096_window_hole(depth=6, view_w=24.5, view_h=14.5, pitch_x=23.5, pitch_y=23.5)',
        callExample: 'oled096_window_hole(depth=6, view_w=24.5, view_h=14.5);',
        summary: '0.96寸 SSD1306 OLED 显示视窗 + 四角 M2 安装孔挖孔模',
      },
      {
        name: 'hcsr04_eyes_hole',
        signature: 'hcsr04_eyes_hole(depth=8, pitch=26, r=8.3)',
        callExample: 'hcsr04_eyes_hole(depth=8, pitch=26, r=8.3);',
        summary: 'HC-SR04 超声波传感器双圆筒探头挖孔模',
      },
    ],
    source: `// OpenSCAD 标准库：ESP32 与传感器安装孔位 (lib/esp32_footprints.scad)

module esp32_devkit_pillars(pitch_x=48, pitch_y=23.5, h=5, screw_d=2.2) {
  for (sx = [-1, 1], sy = [-1, 1]) {
    translate([sx * (pitch_x / 2), sy * (pitch_y / 2), 0])
      difference() {
        cylinder(h=h, r=2.7, center=true, $fn=24);
        cylinder(h=h + 2, r=screw_d / 2, center=true, $fn=18);
      }
  }
}

module usbc_capsule_hole(depth=8, w=9.6, h=3.8) {
  r = max(0.8, h / 2);
  span = max(0.2, w - h);
  rotate([0, 90, 0])
    hull() {
      translate([0, -span / 2, 0]) cylinder(h=depth, r=r, center=true, $fn=24);
      translate([0, span / 2, 0]) cylinder(h=depth, r=r, center=true, $fn=24);
    }
}

module oled096_window_hole(depth=6, view_w=24.5, view_h=14.5, pitch_x=23.5, pitch_y=23.5) {
  union() {
    cube([view_w, view_h, depth + 2], center=true);
    for (sx = [-1, 1], sy = [-1, 1]) {
      translate([sx * (pitch_x / 2), sy * (pitch_y / 2), 0])
        cylinder(h=depth + 4, r=1.1, center=true, $fn=20);
    }
  }
}

module hcsr04_eyes_hole(depth=8, pitch=26, r=8.3) {
  union() {
    for (sx = [-1, 1]) {
      translate([sx * (pitch / 2), 0, 0])
        cylinder(h=depth + 2, r=r, center=true, $fn=36);
    }
  }
}
`,
  },
  {
    path: 'lib/fasteners.scad',
    title: '紧固件与热熔嵌件库',
    badge: 'M2 / M3 / M4',
    summary: '3D 打印机壳高频使用的沉头螺丝孔、防转内六角螺母嵌槽与滚花铜螺母热熔注塑柱。',
    exports: [
      {
        name: 'm_countersunk_hole',
        signature: 'm_countersunk_hole(bolt_d=3.2, head_d=6.2, head_h=1.8, length=18)',
        callExample: 'm_countersunk_hole(bolt_d=3.2, head_d=6.2, head_h=1.8, length=18);',
        summary: 'M3 标准 90° 锥形沉头螺钉孔（差集挖孔用）',
      },
      {
        name: 'm_hex_nut_trap',
        signature: 'm_hex_nut_trap(flat=5.6, nut_h=2.6, bolt_d=3.2, length=18)',
        callExample: 'm_hex_nut_trap(flat=5.6, nut_h=2.6, bolt_d=3.2, length=18);',
        summary: 'M3 六角螺母防转沉槽 + 穿心螺杆孔（差集挖孔用）',
      },
      {
        name: 'heatset_insert_boss',
        signature: 'heatset_insert_boss(outer_d=7.2, insert_d=4.2, h=8)',
        callExample: 'heatset_insert_boss(outer_d=7.2, insert_d=4.2, h=8);',
        summary: 'M3 滚花热熔铜螺母立柱（含底部导角裙边）',
      },
    ],
    source: `// OpenSCAD 标准库：紧固件与热熔嵌件 (lib/fasteners.scad)

module m_countersunk_hole(bolt_d=3.2, head_d=6.2, head_h=1.8, length=18) {
  union() {
    cylinder(h=length, r=bolt_d / 2, center=true, $fn=28);
    translate([0, 0, length / 2 - head_h / 2])
      cylinder(h=head_h + 0.2, r1=bolt_d / 2, r2=head_d / 2, center=true, $fn=32);
  }
}

module m_hex_nut_trap(flat=5.6, nut_h=2.6, bolt_d=3.2, length=18) {
  hex_r = flat / sqrt(3);
  union() {
    cylinder(h=length, r=bolt_d / 2, center=true, $fn=28);
    translate([0, 0, -length / 2 + nut_h / 2])
      cylinder(h=nut_h + 0.4, r=hex_r, center=true, $fn=6);
  }
}

module heatset_insert_boss(outer_d=7.2, insert_d=4.2, h=8) {
  difference() {
    union() {
      cylinder(h=h, r=outer_d / 2, center=true, $fn=32);
      translate([0, 0, -h / 2 + 1.0])
        cylinder(h=2.0, r1=outer_d / 2 + 1.4, r2=outer_d / 2, center=true, $fn=32);
    }
    translate([0, 0, 0.8])
      cylinder(h=h, r=insert_d / 2, center=true, $fn=28);
    cylinder(h=h + 2, r=1.6, center=true, $fn=24);
  }
}
`,
  },
  {
    path: 'lib/enclosure_utils.scad',
    title: '机壳结构特征库',
    badge: '圆角壳 / 百叶 / 卡扣',
    summary: '快速构建电子设备外壳的圆角薄壁腔体、多排散热百叶窗与免螺丝弹性卡扣。',
    exports: [
      {
        name: 'rounded_hollow_box',
        signature: 'rounded_hollow_box(w=64, d=42, h=20, r=3.5, wall=2.2)',
        callExample: 'rounded_hollow_box(w=64, d=42, h=20, r=3.5, wall=2.2);',
        summary: '上开口四角圆角空心电子设备底壳',
      },
      {
        name: 'louver_vents',
        signature: 'louver_vents(rows=5, len=24, slot_w=2.0, pitch=4.2, depth=6)',
        callExample: 'louver_vents(rows=5, len=24, slot_w=2.0, pitch=4.2, depth=6);',
        summary: '多排圆角胶囊散热风道槽（差集挖孔用）',
      },
      {
        name: 'snap_fit_clip',
        signature: 'snap_fit_clip(w=8, h=9, hook=1.2, thick=1.8)',
        callExample: 'snap_fit_clip(w=8, h=9, hook=1.2, thick=1.8);',
        summary: '3D 打印机壳顶盖悬臂弹性卡扣爪',
      },
    ],
    source: `// OpenSCAD 标准库：机壳结构特征 (lib/enclosure_utils.scad)

module rounded_hollow_box(w=64, d=42, h=20, r=3.5, wall=2.2) {
  cr = min(r, min(w, d) / 2 - 0.5);
  ir = max(0.6, cr - wall);
  difference() {
    hull() {
      for (sx = [-1, 1], sy = [-1, 1]) {
        translate([sx * (w / 2 - cr), sy * (d / 2 - cr), 0])
          cylinder(h=h, r=cr, center=true, $fn=32);
      }
    }
    translate([0, 0, wall])
      hull() {
        for (sx = [-1, 1], sy = [-1, 1]) {
          translate([sx * max(0.5, w / 2 - wall - ir), sy * max(0.5, d / 2 - wall - ir), 0])
            cylinder(h=h, r=ir, center=true, $fn=28);
        }
      }
  }
}

module louver_vents(rows=5, len=24, slot_w=2.0, pitch=4.2, depth=6) {
  r = slot_w / 2;
  span = max(0.5, len - slot_w);
  union() {
    for (i = [0 : max(0, rows - 1)]) {
      y_off = (i - (rows - 1) / 2) * pitch;
      translate([0, y_off, 0])
        hull() {
          translate([-span / 2, 0, 0]) cylinder(h=depth + 2, r=r, center=true, $fn=20);
          translate([span / 2, 0, 0]) cylinder(h=depth + 2, r=r, center=true, $fn=20);
        }
    }
  }
}

module snap_fit_clip(w=8, h=9, hook=1.2, thick=1.8) {
  union() {
    cube([w, thick, h], center=true);
    translate([0, hook / 2, h / 2 - 1.2])
      hull() {
        cube([w, thick, 2.4], center=true);
        translate([0, hook, -0.4]) cube([w, 0.6, 1.0], center=true);
      }
  }
}
`,
  },
  {
    path: 'lib/transmission.scad',
    title: '机械传动与联轴库',
    badge: '正齿轮 / 法兰轴套',
    summary: '机器人减速机构常用的模数制直齿轮与电机圆盘法兰联轴器模块。',
    exports: [
      {
        name: 'spur_gear_2d_extrude',
        signature: 'spur_gear_2d_extrude(teeth=18, mod=1.5, h=6, bore_d=5)',
        callExample: 'spur_gear_2d_extrude(teeth=18, mod=1.5, h=6, bore_d=5);',
        summary: '参数化模数直齿轮（支持齿数、模数、厚度与中心轴孔调节）',
      },
      {
        name: 'motor_flange_hub',
        signature: 'motor_flange_hub(shaft_d=5, outer_d=22, flange_h=3, boss_d=12, total_h=12, hole_pcd=16)',
        callExample: 'motor_flange_hub(shaft_d=5, outer_d=22, flange_h=3, boss_d=12, total_h=12);',
        summary: '带均布 4×M3 安装孔与侧面顶丝孔的电机轴法兰联轴器',
      },
    ],
    source: `// OpenSCAD 标准库：机械传动与联轴器 (lib/transmission.scad)

module spur_gear_2d_extrude(teeth=18, mod=1.5, h=6, bore_d=5) {
  n = max(8, teeth);
  pitch_r = (n * mod) / 2;
  root_r = max(bore_d / 2 + 1.2, pitch_r - 1.25 * mod);
  outer_r = pitch_r + mod;
  tooth_w = (3.14159 * mod) * 0.48;
  difference() {
    union() {
      cylinder(h=h, r=root_r, center=true, $fn=48);
      for (i = [0 : n - 1]) {
        rotate([0, 0, i * (360 / n)])
          hull() {
            translate([root_r - 0.5, 0, 0])
              cube([1.0, tooth_w * 1.15, h], center=true);
            translate([outer_r - 0.4, 0, 0])
              cube([0.8, tooth_w * 0.62, h], center=true);
          }
      }
    }
    cylinder(h=h + 2, r=bore_d / 2, center=true, $fn=28);
  }
}

module motor_flange_hub(shaft_d=5, outer_d=22, flange_h=3, boss_d=12, total_h=12, hole_pcd=16) {
  difference() {
    union() {
      translate([0, 0, -total_h / 2 + flange_h / 2])
        cylinder(h=flange_h, r=outer_d / 2, center=true, $fn=40);
      cylinder(h=total_h, r=boss_d / 2, center=true, $fn=36);
    }
    cylinder(h=total_h + 2, r=shaft_d / 2, center=true, $fn=28);
    // 四均布法兰安装孔
    for (a = [0, 90, 180, 270]) {
      rotate([0, 0, a])
        translate([hole_pcd / 2, 0, -total_h / 2 + flange_h / 2])
          cylinder(h=flange_h + 3, r=1.6, center=true, $fn=20);
    }
    // 侧面 M3 锁紧顶丝孔
    translate([boss_d / 2, 0, total_h / 4])
      rotate([0, 90, 0])
        cylinder(h=boss_d + 2, r=1.45, center=true, $fn=20);
  }
}
`,
  },
  {
    path: 'lib/sand3d_primitives.scad',
    title: 'Sand3D 参数化几何算子库',
    badge: '超椭圆 / 闭合放样 / 渐开线 / 滚花螺纹',
    summary: '源自 Sandflow-ai/sand3d (Apache-2.0) 的 OpenSCAD 流形几何核：含超椭圆截面、多截面闭合放样、渐开线齿廓、菱形/直纹滚花、ISO 60° 螺纹与空间圆管扫掠。',
    exports: [
      {
        name: 's3d_dome',
        signature: 's3d_dome(d=38, h=14, segs=48)',
        callExample: 's3d_dome(d=38, h=14);',
        summary: '底面位于 Z=0 的闭合球冠实体，可作为罩壳布尔运算的外形',
      },
      {
        name: 's3d_wedge',
        signature: 's3d_wedge(w=42, d=28, h=18, top_w=18, top_d=14)',
        callExample: 's3d_wedge(w=42, d=28, h=18, top_w=18, top_d=14);',
        summary: '上下矩形截面闭合放样四棱楔台，Z 轴居中',
      },
      {
        name: 's3d_polyline_wire',
        signature: 's3d_polyline_wire(path, wire_d=3, segs=16)',
        callExample: 's3d_polyline_wire([[0,0,0], [20,0,0], [20,15,5]], wire_d=3);',
        summary: '沿三维折线逐段连接圆头线材，拐角使用球面圆角',
      },
      {
        name: 's3d_superellipse_2d',
        signature: 's3d_superellipse_2d(w=40, d=28, n_exp=3.5, segs=48)',
        callExample: 'linear_extrude(height=10, center=true) s3d_superellipse_2d(w=40, d=28, n_exp=3.8);',
        summary: '生成超椭圆 |x/a|^n + |y/b|^n = 1 平滑圆方 2D 截面（n=2 为椭圆，n>3 为圆方体）',
      },
      {
        name: 's3d_loft_rings',
        signature: 's3d_loft_rings(rings)',
        callExample: 's3d_loft_rings([s3d_ring_se(30,20,3,-10), s3d_ring_se(22,16,4,10)]);',
        summary: '将等点数 3D 截面环序列缝合为纯三角面闭合水密流形 polyhedron',
      },
      {
        name: 's3d_involute_gear_body',
        signature: 's3d_involute_gear_body(m=1.8, teeth=20, h=8, pressure_deg=20)',
        callExample: 's3d_involute_gear_body(m=1.8, teeth=20, h=8, pressure_deg=20);',
        summary: '按基圆极坐标采样生成真实渐开线齿廓直齿轮实体',
      },
      {
        name: 's3d_diamond_knurl_solid',
        signature: 's3d_diamond_knurl_solid(d=24, h=32, pitch=3.2, depth=0.75)',
        callExample: 's3d_diamond_knurl_solid(d=24, h=32, pitch=3.2, depth=0.75);',
        summary: '生成正反 30° 螺旋交叉菱形滚花闭合圆柱实体',
      },
      {
        name: 's3d_iso_thread_solid',
        signature: 's3d_iso_thread_solid(d=12, h=28, pitch=1.75, left_hand=0)',
        callExample: 's3d_iso_thread_solid(d=12, h=28, pitch=1.75, left_hand=0);',
        summary: '生成 ISO 60° 标准截顶外螺纹闭合流形杆体（支持右旋与左旋）',
      },
    ],
    source: `// Sandflow-ai/sand3d 1.6.3 (Apache-2.0) -> OpenSCAD Primitives Library
// Source: https://github.com/Sandflow-ai/sand3d/tree/84c980a523adcb0474420ed4e3990681d403dce3
// Modified: OpenSCAD reconstruction, centered solids, bounded tessellation and ISO flank truncation.
// License: https://www.apache.org/licenses/LICENSE-2.0
function s3d_sgn(v) = v < 0 ? -1 : (v > 0 ? 1 : 0);
function s3d_norm3(v) = let(l = norm(v)) l > 1e-9 ? v / l : [0, 0, 1];
function s3d_avg3(pts, idx=0, acc=[0,0,0]) =
  idx >= len(pts) ? acc / max(1, len(pts)) : s3d_avg3(pts, idx + 1, acc + pts[idx]);

function s3d_superellipse_pts(w=40, d=28, n_exp=3.5, segs=48) =
  let(
    n = max(12, round(segs)),
    p = 2 / max(0.6, n_exp),
    hw = max(0.5, w / 2),
    hd = max(0.5, d / 2)
  )
  [for (i = [0 : n - 1])
    let(a = 360 * i / n, ca = cos(a), sa = sin(a))
    [hw * s3d_sgn(ca) * pow(abs(ca), p), hd * s3d_sgn(sa) * pow(abs(sa), p)]
  ];

module s3d_superellipse_2d(w=40, d=28, n_exp=3.5, segs=48) {
  polygon(points=s3d_superellipse_pts(w, d, n_exp, segs));
}

module s3d_dome(d=38, h=14, segs=48) {
  a = max(0.5, d / 2);
  hh = min(a, max(0.1, h));
  sr = (a * a + hh * hh) / (2 * hh);
  intersection() {
    translate([0, 0, hh - sr]) sphere(r=sr, $fn=max(16, round(segs)));
    translate([-a-1, -a-1, 0]) cube([2*a+2, 2*a+2, hh+1]);
  }
}

module s3d_wedge(w=42, d=28, h=18, top_w=18, top_d=14) {
  bw = max(0.5, w); bd = max(0.5, d); hh = max(0.5, h);
  tw = max(0.5, top_w); td = max(0.5, top_d);
  s3d_loft_rings([
    [[-bw/2,-bd/2,-hh/2],[bw/2,-bd/2,-hh/2],[bw/2,bd/2,-hh/2],[-bw/2,bd/2,-hh/2]],
    [[-tw/2,-td/2,hh/2],[tw/2,-td/2,hh/2],[tw/2,td/2,hh/2],[-tw/2,td/2,hh/2]]
  ]);
}

module s3d_polyline_wire(path, wire_d=3, segs=16) {
  assert(len(path) >= 2, "s3d_polyline_wire requires at least two points");
  for (i = [0 : len(path)-2]) hull() {
    translate(path[i]) sphere(d=max(0.4, wire_d), $fn=max(8, round(segs)));
    translate(path[i+1]) sphere(d=max(0.4, wire_d), $fn=max(8, round(segs)));
  }
}

module s3d_rounded_rect_2d(w=40, d=28, r=4) {
  rw = max(1, w);
  rd = max(1, d);
  rc = min(max(0.05, r), min(rw, rd) / 2 - 0.05);
  hull() {
    for (sx = [-1, 1], sy = [-1, 1])
      translate([sx * (rw / 2 - rc), sy * (rd / 2 - rc)])
        circle(r=rc, $fn=24);
  }
}

function s3d_ring_se(w, d, n_exp, z, ox=0, oy=0, twist=0, segs=40) =
  let(pts2 = s3d_superellipse_pts(w, d, n_exp, segs), ct = cos(twist), st = sin(twist))
  [for (p = pts2) [ox + p[0] * ct - p[1] * st, oy + p[0] * st + p[1] * ct, z]];

function s3d_ring_circle(r, z, segs=36, ox=0, oy=0) =
  let(n = max(8, round(segs)), rad = max(0.2, r))
  [for (i = [0 : n - 1]) let(a = 360 * i / n) [ox + rad * cos(a), oy + rad * sin(a), z]];

// Pure-triangle closed 2-manifold loft across M rings of N vertices each
module s3d_loft_rings(rings) {
  M = len(rings);
  assert(M >= 2, "s3d_loft_rings requires at least two rings");
  N = len(rings[0]);
  assert(N >= 3, "s3d_loft_rings requires at least three vertices per ring");
  assert(min([for (ring = rings) len(ring)]) == N && max([for (ring = rings) len(ring)]) == N,
    "s3d_loft_rings requires equal ring vertex counts");
  bot_c = s3d_avg3(rings[0]);
  top_c = s3d_avg3(rings[M - 1]);
  bot_i = M * N;
  top_i = M * N + 1;
  pts = concat(
    [for (j = [0 : M - 1], k = [0 : N - 1]) rings[j][k]],
    [bot_c, top_c]
  );
  bot_faces = [for (k = [0 : N - 1]) [bot_i, k, (k + 1) % N]];
  top_faces = [for (k = [0 : N - 1]) [top_i, (M - 1) * N + (k + 1) % N, (M - 1) * N + k]];
  side_faces = [
    for (j = [0 : M - 2], k = [0 : N - 1], tri = [0, 1])
      let(
        kn = (k + 1) % N,
        b0 = j * N + k,
        b1 = j * N + kn,
        t0 = (j + 1) * N + k,
        t1 = (j + 1) * N + kn
      )
      tri == 0 ? [b0, t0, t1] : [b0, t1, b1]
  ];
  polyhedron(points=pts, faces=concat(bot_faces, top_faces, side_faces), convexity=8);
}

// Sweep a circular cross-section of radius rw along an open 3D polyline path
module s3d_tube_sweep(path, rw=2.0, segs=16) {
  M = len(path);
  N = max(8, round(segs));
  r = max(0.2, rw);
  rings = [
    for (j = [0 : M - 1])
      let(
        p_prev = path[max(0, j - 1)],
        p_next = path[min(M - 1, j + 1)],
        t = s3d_norm3(p_next - p_prev),
        up = abs(t[2]) < 0.88 ? [0, 0, 1] : [1, 0, 0],
        u = s3d_norm3(cross(up, t)),
        v = s3d_norm3(cross(t, u)),
        c = path[j]
      )
      [for (k = [0 : N - 1])
        let(a = 360 * k / N)
        c + r * (cos(a) * u + sin(a) * v)
      ]
  ];
  s3d_loft_rings(rings);
}

// True involute 2D gear tooth profile (ported from sand3d/parts/gear.py)
function s3d_inv_rad(rb, u_deg) = rb * sqrt(1 + pow(u_deg * PI / 180, 2));
function s3d_inv_ang(u_deg) = u_deg - atan(u_deg * PI / 180);

module s3d_involute_gear_2d(m=1.8, teeth=20, pressure_deg=20) {
  z_n = max(6, round(teeth));
  mod_v = max(0.5, m);
  alpha = min(30, max(12, pressure_deg));
  rp = mod_v * z_n / 2;
  rb = rp * cos(alpha);
  ra = rp + mod_v;
  rf = max(0.1 * rp, rp - 1.25 * mod_v);
  r_start = max(rb, rf);
  u_max = (sqrt(max(0.001, ra * ra - rb * rb)) / rb) * 180 / PI;
  u_min = (sqrt(max(0, r_start * r_start - rb * rb)) / rb) * 180 / PI;
  // Half-tooth angular thickness at pitch circle
  u_pitch = (sqrt(max(0, rp * rp - rb * rb)) / rb) * 180 / PI;
  inv_alpha = u_pitch - atan(u_pitch * PI / 180);
  half_thick_deg = 90 / z_n + inv_alpha;
  steps = 5;
  pts = [
    for (t_i = [0 : z_n - 1], p = concat(
      [[rf * cos(t_i * 360 / z_n - 180 / z_n * 0.78), rf * sin(t_i * 360 / z_n - 180 / z_n * 0.78)]],
      [for (s = [0 : steps])
        let(
          u = u_min + (u_max - u_min) * s / steps,
          rr = sqrt(rb * rb + pow(rb * u * PI / 180, 2)),
          phi = u - atan(u * PI / 180),
          ang = t_i * 360 / z_n - half_thick_deg + phi
        )
        [rr * cos(ang), rr * sin(ang)]
      ],
      [for (s = [steps : -1 : 0])
        let(
          u = u_min + (u_max - u_min) * s / steps,
          rr = sqrt(rb * rb + pow(rb * u * PI / 180, 2)),
          phi = u - atan(u * PI / 180),
          ang = t_i * 360 / z_n + half_thick_deg - phi
        )
        [rr * cos(ang), rr * sin(ang)]
      ],
      [[rf * cos(t_i * 360 / z_n + 180 / z_n * 0.78), rf * sin(t_i * 360 / z_n + 180 / z_n * 0.78)]]
    )) p
  ];
  polygon(points=pts);
}

module s3d_involute_gear_body(m=1.8, teeth=20, h=8, pressure_deg=20) {
  linear_extrude(height=max(1, h), center=true, convexity=8)
    s3d_involute_gear_2d(m=m, teeth=teeth, pressure_deg=pressure_deg);
}

// Diamond crossed-30-deg helix knurl solid (ported from sand3d/parts/turned.py)
module s3d_diamond_knurl_solid(d=24, h=32, pitch=3.2, depth=0.75, chamfer=1.2) {
  rad = max(3, d / 2);
  hh = max(4, h);
  dp = min(rad * 0.25, max(0.15, depth));
  teeth = max(6, min(32, round(2 * PI * rad / max(1.2, pitch))));
  lead = 2 * PI * rad / tan(30) / teeth;
  n_around = 4 * teeth;
  n_z = max(4, min(128, ceil(4 * hh / lead)));
  ch = min(hh * 0.2, max(0.3, chamfer));
  rings = [
    for (j = [0 : n_z])
      let(
        z = -hh / 2 + hh * j / n_z,
        dist_edge = min(z + hh / 2, hh / 2 - z),
        env = dist_edge < ch ? (dist_edge / ch) : 1.0,
        cham_r = dist_edge < ch ? rad - (ch - dist_edge) * 0.65 : rad
      )
      [for (k = [0 : n_around - 1])
        let(
          a = 360 * k / n_around,
          u = teeth * a / 360 + z / lead,
          v = teeth * a / 360 - z / lead,
          g1 = abs(2 * (u - floor(u)) - 1),
          g2 = abs(2 * (v - floor(v)) - 1),
          cut = dp * env * max(g1, g2),
          rk = max(1, cham_r - cut)
        )
        [rk * cos(a), rk * sin(a), z]
      ]
  ];
  s3d_loft_rings(rings);
}

// ISO 60-deg truncated V-thread solid (ported from sand3d/parts/turned.py)
module s3d_iso_thread_solid(d=12, h=28, pitch=1.75, left_hand=0) {
  rmaj = max(2, d / 2);
  hh = max(4, h);
  p = max(0.6, min(hh / 3, pitch));
  h_tri = p * sqrt(3) / 2;
  depth_th = h_tri * 5 / 8;
  hand_dir = left_hand > 0 ? -1 : 1;
  n_around = 32;
  n_z = max(18, min(320, ceil((hh / p) * 8)));
  taper_z = min(hh * 0.18, p * 1.2);
  rings = [
    for (j = [0 : n_z])
      let(
        z = -hh / 2 + hh * j / n_z,
        dist_end = min(z + hh / 2, hh / 2 - z),
        env = dist_end < taper_z ? dist_end / max(0.1, taper_z) : 1.0
      )
      [for (k = [0 : n_around - 1])
        let(
          a = 360 * k / n_around,
          phase = ((z / p) - hand_dir * (a / 360)) % 1,
          u = phase < 0 ? phase + 1 : phase,
          // 1/8-pitch crest and 1/4-pitch flat root; each flank spans 5/16 pitch.
          // depth / flank run = sqrt(3), giving a 60-degree included V profile.
          crest_distance = min(u, 1 - u),
          prof = 1 - min(1, max(0, (crest_distance - 1/16) / (5/16))),
          rr = rmaj - depth_th * env * (1 - prof)
        )
        [rr * cos(a), rr * sin(a), z]
      ]
  ];
  s3d_loft_rings(rings);
}
`,
  },
  {
    path: 'lib/ai_mech_helpers.scad',
    title: 'AI 机械特征高频组合标准库',
    badge: '圆角底板 / 沉头孔 / 六角螺母槽 / D轴孔 / 水滴孔',
    summary: '专为高可靠机械建模设计的高速水密特征算子：圆角板、三角加强筋、柱头沉孔、90°锥沉孔、六角防转螺母嵌槽、D型电机扁轴孔与免支撑水滴穿孔。',
    exports: [
      {
        name: 'mech_rounded_plate',
        signature: 'mech_rounded_plate(w=60, d=40, h=4, r=4)',
        callExample: 'mech_rounded_plate(w=60, d=40, h=4, r=4);',
        summary: '底面平贴 Z=0、水平中心在原点的高速圆角底板',
      },
      {
        name: 'mech_counterbore_cut',
        signature: 'mech_counterbore_cut(bolt_d=3.3, head_d=6.2, head_h=3.2, total_h=12)',
        callExample: 'mech_counterbore_cut(bolt_d=3.3, head_d=6.2, head_h=3.2, total_h=12);',
        summary: 'ISO 4762 内六角圆柱头沉孔减料模（自动含防共面余量）',
      },
      {
        name: 'mech_hex_nut_trap',
        signature: 'mech_hex_nut_trap(bolt_d=3.3, across_s=5.5, trap_h=3.0, total_h=12)',
        callExample: 'mech_hex_nut_trap(bolt_d=3.3, across_s=5.5, trap_h=3.0, total_h=12);',
        summary: '按对边宽 S 自动换算外接圆的六角螺母防转沉槽 + 螺栓通孔减料模',
      },
      {
        name: 'mech_d_shaft_cut',
        signature: 'mech_d_shaft_cut(shaft_d=6.2, flat_cut=0.6, h=20)',
        callExample: 'mech_d_shaft_cut(shaft_d=6.2, flat_cut=0.6, h=20);',
        summary: '带单侧防滑扁位平面的 D 型电机输出轴孔减料模',
      },
      {
        name: 'mech_teardrop_hole_y',
        signature: 'mech_teardrop_hole_y(d=10, length=20)',
        callExample: 'mech_teardrop_hole_y(d=10, length=20);',
        summary: '沿 Y 轴方向的 FDM 3D打印免支撑水滴形水平穿轴孔',
      },
    ],
    source: `// AI 高可靠机械特征辅助标准库 (lib/ai_mech_helpers.scad)

module mech_rounded_plate(w=60, d=40, h=4, r=4) {
  rc = min(max(0.1, r), min(w, d) / 2 - 0.1);
  linear_extrude(height=max(0.4, h))
    offset(r=rc, $fn=36)
      square([max(0.4, w - rc * 2), max(0.4, d - rc * 2)], center=true);
}

module mech_counterbore_cut(bolt_d=3.3, head_d=6.2, head_h=3.2, total_h=12) {
  eps = 0.08;
  translate([0, 0, -eps])
    cylinder(h=total_h + eps * 2, d=bolt_d, $fn=32);
  translate([0, 0, total_h - head_h])
    cylinder(h=head_h + eps * 2, d=head_d, $fn=36);
}

module mech_hex_nut_trap(bolt_d=3.3, across_s=5.5, trap_h=3.0, total_h=12, clearance=0.25) {
  eps = 0.08;
  translate([0, 0, -eps])
    cylinder(h=total_h + eps * 2, d=bolt_d, $fn=32);
  translate([0, 0, -eps])
    cylinder(h=trap_h + eps, d=(across_s + clearance) / cos(30), $fn=6);
}

module mech_d_shaft_cut(shaft_d=6.2, flat_cut=0.6, h=20) {
  eps = 0.08;
  translate([0, 0, -eps])
    difference() {
      cylinder(h=h + eps * 2, d=shaft_d, $fn=48);
      if (flat_cut > 0.02) {
        translate([shaft_d / 2 - flat_cut, -shaft_d, -eps])
          cube([shaft_d, shaft_d * 2, h + eps * 4]);
      }
    }
}

module mech_teardrop_hole_y(d=10, length=20) {
  r = max(0.5, d / 2);
  rotate([90, 0, 0])
    linear_extrude(height=length, center=true)
      hull() {
        circle(r=r, $fn=36);
        polygon([[0, r * 1.414], [-r * 0.707, r * 0.707], [r * 0.707, r * 0.707]]);
      }
}
`,
  },
];

export interface CadAssemblyTemplate {
  id: string;
  title: string;
  badge: string;
  summary: string;
  items: Array<{
    file: string;
    x: number;
    y: number;
    z: number;
    rx?: number;
    ry?: number;
    rz?: number;
    color?: string;
    hole?: boolean;
    callOverride?: string;
  }>;
}

export const CAD_ASSEMBLY_TEMPLATES: CadAssemblyTemplate[] = [
  {
    id: 'servo-pan-tilt-joint',
    title: '标准金属舵机云台关节总成',
    badge: '40mm舵机套件',
    summary: '含卧式舵机底座 + 标准金属齿轮舵机本体 + U 型云台支架 + 25T 金属舵盘，可直接校核装配间隙。',
    items: [
      { file: 'std_servo_mount.scad', x: 0, y: 0, z: 11, color: '#1c7ed6' },
      { file: 'std_servo.scad', x: 0, y: 0, z: 22, color: '#343a40' },
      { file: 'servo_u_bracket.scad', x: 10, y: 0, z: 48, rz: 0, color: '#fab005' },
      { file: 'servo_horn_25t.scad', x: 10, y: 0, z: 45, color: '#f03e3e' },
    ],
  },
  {
    id: 'esp32-ultrasonic-radar',
    title: 'ESP32 超声波扫描云台雷达',
    badge: '云台结构总成',
    summary: 'ESP32 开发板防护底壳 + 标准舵机旋转云台座 + HC-SR04 超声波双孔支架一体化桌面雷达布局。',
    items: [
      { file: 'plate.scad', x: 0, y: 0, z: 1.5, color: '#495057', callOverride: 'plate(w=136, d=76, h=3, hole=3.2);' },
      { file: 'esp32_case.scad', x: -30, y: 0, z: 11, color: '#1c7ed6' },
      { file: 'esp32_devkit_board.scad', x: -30, y: 0, z: 14, color: '#12b886' },
      { file: 'std_servo_mount.scad', x: 36, y: 0, z: 14, rz: 90, color: '#f76707' },
      { file: 'sensor_bracket.scad', x: 36, y: -6, z: 38, color: '#fab005' },
    ],
  },
  {
    id: 'esp32-oled-iot-enclosure',
    title: 'ESP32 + OLED 物联网终端机壳',
    badge: '布尔挖孔示范',
    summary: '含 ESP32 底壳、卡扣顶盖、0.96寸 OLED 斜向面板座与散热百叶挖孔模，点击「布尔合并」即可生成可打印壳体。',
    items: [
      { file: 'esp32_case.scad', x: -24, y: 0, z: 8, color: '#1c7ed6' },
      { file: 'vent_grille_hole.scad', x: -24, y: 0, z: 2, color: '#e64980', hole: true },
      { file: 'esp32_snap_lid.scad', x: -24, y: 44, z: 3, color: '#12b886' },
      { file: 'oled096_mount.scad', x: 32, y: 0, z: 13, color: '#7048e8' },
    ],
  },
  {
    id: 'esp32-rover-chassis',
    title: 'ESP32 智能小车底盘动力组',
    badge: 'TT电机 + 65mm轮 + 18650',
    summary: '底盘安装大板 + 双侧 TT 减速电机夹座 + 65mm 橡胶轮毂 + 18650 双节锂电池仓 + 前万向轮支撑座。',
    items: [
      { file: 'plate.scad', x: 0, y: 0, z: 2, color: '#37b24d', callOverride: 'plate(w=140, d=92, h=4, hole=3.2);' },
      { file: 'tt_motor_mount.scad', x: -28, y: -34, z: 15, color: '#fab005' },
      { file: 'tt_motor_mount.scad', x: -28, y: 34, z: 15, color: '#fab005' },
      { file: 'robot_wheel_65.scad', x: -28, y: -54, z: 22, rx: 90, color: '#343a40' },
      { file: 'robot_wheel_65.scad', x: -28, y: 54, z: 22, rx: 90, color: '#343a40' },
      { file: 'battery_18650_box.scad', x: 18, y: 0, z: 12, color: '#1c7ed6' },
      { file: 'caster_riser.scad', x: 52, y: 0, z: 11, color: '#7048e8' },
    ],
  },
  {
    id: 'sand3d-bevel-gear-train',
    title: 'Sand3D 锥齿-直齿立座换向台',
    badge: 'Sand3D 传动组',
    summary: '源自 Sandflow-ai/sand3d A12 机构：底板 + 双立式轴承座 + 交轴锥齿轮副 + 渐开线直齿轮输出组。',
    items: [
      { file: 's3d_fillet_bracket.scad', x: 0, y: 0, z: 3, color: '#495057', callOverride: 's3d_fillet_bracket(w=116, d=84, thickness=6, corner_r=8, hole_d=4.2, span_x=94, span_y=64);' },
      { file: 's3d_pillow_block.scad', x: -34, y: 0, z: 22, rz: 90, color: '#1c7ed6' },
      { file: 's3d_pillow_block.scad', x: 0, y: -32, z: 22, color: '#1c7ed6' },
      { file: 's3d_bevel_gear.scad', x: -16, y: 0, z: 26, ry: 90, color: '#f59f00' },
      { file: 's3d_bevel_gear.scad', x: 0, y: -16, z: 26, rx: -90, color: '#f76707' },
      { file: 's3d_involute_gear.scad', x: 32, y: 0, z: 12, color: '#12b886' },
    ],
  },
  {
    id: 'sand3d-xyz-linear-stage',
    title: 'Sand3D 精密丝杠导轨滑台组',
    badge: 'Sand3D 滑台组',
    summary: '含圆角四孔底板、XYZ 十字滑台滑块座、ISO 60° 丝杠螺杆与菱形滚花微调旋钮，展示车削与滑台配合。',
    items: [
      { file: 's3d_fillet_bracket.scad', x: 0, y: 0, z: 3, color: '#343a40', callOverride: 's3d_fillet_bracket(w=110, d=74, thickness=6, corner_r=7, hole_d=4, span_x=90, span_y=56);' },
      { file: 's3d_xyz_carriage_plate.scad', x: 0, y: 0, z: 15, color: '#0ca678' },
      { file: 's3d_iso_thread_rod.scad', x: 0, y: 0, z: 16, ry: 90, color: '#adb5bd', callOverride: 's3d_iso_thread_rod(d=8, h=86, pitch=1.5, bore=0, left_hand=0, head_h=0);' },
      { file: 's3d_diamond_knurl.scad', x: 52, y: 0, z: 16, ry: 90, color: '#e8590c', callOverride: 's3d_diamond_knurl(d=22, h=18, bore=5, pitch=3.0, knurl_depth=0.7, chamfer=1.2);' },
    ],
  },
  {
    id: 'sand3d-trunnion-optics-rig',
    title: 'Sand3D 耳轴云台与双筒镜架',
    badge: 'Sand3D 机构组',
    summary: '锥杯滚花底座法兰 + U 型耳轴云台叉架 + 放样双联望远镜筒，复刻 Sand3D 云台夹持造型。',
    items: [
      { file: 's3d_knurled_wall_flange.scad', x: 0, y: 0, z: 9, color: '#495057' },
      { file: 's3d_trunnion_yoke.scad', x: 0, y: 0, z: 36, color: '#1971c2' },
      { file: 's3d_binocular_barrel.scad', x: 0, y: 0, z: 48, rx: 90, color: '#2b8a3e' },
    ],
  },
  {
    id: 'sand3d-everyday-design-set',
    title: 'Sand3D 工业与日用曲面造型集',
    badge: 'Sand3D 放样曲面',
    summary: '回转台灯罩 + 超椭圆放样汤匙 + 弧面四齿餐叉 + 回转阶梯薄壁杯，展示非正交自由放样能力。',
    items: [
      { file: 's3d_table_lamp_shade.scad', x: -34, y: 12, z: 32, color: '#f08c00' },
      { file: 's3d_revolved_cup.scad', x: 26, y: 20, z: 18, color: '#1098ad' },
      { file: 's3d_ergonomic_spoon.scad', x: -6, y: -26, z: 5, color: '#868e96' },
      { file: 's3d_curved_fork.scad', x: 24, y: -26, z: 5, color: '#adb5bd' },
    ],
  },
  {
    id: '2020-lidar-mecanum-frame',
    title: '2020 铝型材激光雷达麦轮车架',
    badge: '创客结构拓展组',
    summary: '2020 铝型材纵梁 + 直角三角连接件 + 麦克纳姆轮毂 + 激光雷达云台座 + ESP32-CAM 防护壳组合总成。',
    items: [
      { file: 'aluminium_2020_extrusion.scad', x: -38, y: 0, z: 10, rx: 90, color: '#868e96', callOverride: 'aluminium_2020_extrusion(size=20, len=110, slot_w=6.2, bore_d=5.0);' },
      { file: 'aluminium_2020_extrusion.scad', x: 38, y: 0, z: 10, rx: 90, color: '#868e96', callOverride: 'aluminium_2020_extrusion(size=20, len=110, slot_w=6.2, bore_d=5.0);' },
      { file: 'corner_gusset_2020.scad', x: -24, y: -32, z: 12, color: '#1c7ed6' },
      { file: 'corner_gusset_2020.scad', x: 24, y: -32, z: 12, rz: 90, color: '#1c7ed6' },
      { file: 'mecanum_wheel_hub.scad', x: -58, y: 0, z: 24, ry: 90, color: '#f59f00' },
      { file: 'mecanum_wheel_hub.scad', x: 58, y: 0, z: 24, ry: 90, color: '#f59f00' },
      { file: 'lidar_turret_mount.scad', x: 0, y: 10, z: 26, color: '#12b886' },
      { file: 'esp32_cam_housing.scad', x: 0, y: -42, z: 22, rx: 75, color: '#7048e8' },
    ],
  },
  {
    id: 'bosl2-worm-leadscrew-drive',
    title: 'BOSL2 蜗杆冠齿与梯形丝杠传动台',
    badge: 'MCAD / BOSL2 组',
    summary: '含 UCP 立式轴承座 + BOSL2 多头蜗杆 + 端面冠齿轮 + Tr8 梯形丝杠与法兰螺母标准件传动总成。',
    items: [
      { file: 'pillow_bearing_ucp.scad', x: -34, y: -18, z: 18, color: '#1971c2' },
      { file: 'bosl_worm.scad', x: 0, y: -18, z: 18, ry: 90, color: '#f08c00' },
      { file: 'bosl_crown_gear.scad', x: 0, y: 12, z: 10, color: '#2b8a3e' },
      { file: 'bosl_trapezoidal_rod.scad', x: 38, y: 12, z: 24, color: '#adb5bd' },
      { file: 'bosl_trapezoidal_nut.scad', x: 38, y: 12, z: 18, color: '#e8590c' },
    ],
  },
];
