import * as THREE from 'three';
import type { ScadPlacement } from './model';
import type { ScadPartFile } from './scadLibrary';
import { workplaneRotation } from './faceMate';
import {
  createDefaultMotorConfig,
  createDefaultServoConfig,
  type SimActuatorConfig,
} from './simCase';

/**
 * Dual-role parametric Electric Motor & Servo Actuator OpenSCAD modules + analytical
 * 3D geometry anchor extraction for zero-config shaft/horn/stator auto-connection.
 *
 * Dual-role build mechanism:
 * - Normal CAD / Boolean CSG / 3D Print export (`$sim_part` undefined or `"all"`):
 *   renders complete unified actuator geometry.
 * - Physics Simulation Mode:
 *   compiled twice with `$sim_part = "stator"` and `$sim_part = "rotor"`, cached in
 *   `stlCache`, and linked by a motorized Rapier `RevoluteImpulseJoint` with torque limits.
 */

export interface SimShaftSegmentWorld {
  start: THREE.Vector3;
  end: THREE.Vector3;
  axis: THREE.Vector3;
  radiusMm: number;
  lengthMm: number;
}

export interface SimHornPinWorld {
  position: THREE.Vector3;
  axis: THREE.Vector3;
  holeRadiusMm: number;
}

export interface SimActuatorAnchors {
  placementId: string;
  actuatorKind: 'motor' | 'servo';
  presetLabel: string;
  /** World-space pivot point (mm, Three.js workplane coordinates) of the internal stator-rotor joint. */
  pivotWorld: THREE.Vector3;
  /** World-space unit rotation axis (Three.js right-handed coordinates). */
  axisWorld: THREE.Vector3;
  /** Active rotor shaft segments in world space for coaxial bore/wheel/gear auto-welding. */
  shaftSegments: SimShaftSegmentWorld[];
  /** Servo horn pin-hole anchors & top mounting pad center in world space. */
  hornPins: SimHornPinWorld[];
  hornTopCenter?: THREE.Vector3;
  hornTopNormal?: THREE.Vector3;
  hornRadiusMm?: number;
  /** Approximate stator housing OBB half-extents in OpenSCAD local space (mm) & center offset. */
  statorCenterWorld: THREE.Vector3;
  statorHalfSizeMm: THREE.Vector3;
  /** Recommended default dynamic config based on detected preset (TT / N20 / SG90 / MG996R / etc.). */
  defaultConfig: SimActuatorConfig;
}

// Shared by the OpenSCAD body, the insertion previews and the physics anchors.
// Dims in mm. Speed/torque are editable teaching defaults for the simulator.
const axialMotors = [
  { preset: '995', label: '995 直流电机', width: 62.3, length: 119, shaftD: 8, shaftLen: 25, rpm: 240, torque: 1.8 },
  { preset: '775', label: '775 大功率直流电机', width: 42, length: 66.5, shaftD: 5, shaftLen: 17, rpm: 360, torque: 1.2 },
  { preset: '42BYG', label: '42BYG 两相步进电机', width: 42, length: 40, shaftD: 5, shaftLen: 24, rpm: 90, torque: 0.4 },
  { preset: '57BYG', label: '57BYG 两相步进电机', width: 57, length: 76, shaftD: 6.35, shaftLen: 21, rpm: 60, torque: 1.27 },
  { preset: 'NEMA17', label: 'NEMA17 42步进电机', width: 42.3, length: 38, shaftD: 5, shaftLen: 12, rpm: 90, torque: 0.45 },
];
const mg995 = { width: 40.7, depth: 19.7, bodyHeight: 36.4 };
const axialMotorDimensions = axialMotors.map(m =>
  `motor_preset == "${m.preset}" ? [${m.width}, ${m.length}, ${m.shaftD}] :`
).join('\n    ');

export const SIM_ACTUATOR_LIB_SOURCE = `// OpenSCAD 物理仿真驱动模组标准库 (lib/sim_actuators.scad)
// 支持双模态编译：$sim_part = "all" (建模与打印一体) | "stator" (定子机壳) | "rotor" (转子输出轴/舵盘)

module sim_d_shaft_y(d=5.4, len=12, flat_cut=0.7, double_flat=0) {
  r = max(0.8, d / 2);
  rotate([-90, 0, 0])
    difference() {
      cylinder(h=len, r=r, center=false, $fn=32);
      if (flat_cut > 0.05) {
        translate([-r - 1, r - flat_cut, -0.5])
          cube([d + 2, flat_cut + 1, len + 1], center=false);
        if (double_flat > 0) {
          translate([-r - 1, -r - 1, -0.5])
            cube([d + 2, flat_cut + 1, len + 1], center=false);
        }
      }
    }
}

module sim_electric_motor_impl(
  motor_preset="TT",
  body_d=24,
  body_len=46,
  shaft_d=5.4,
  shaft_len=12,
  d_flat=0.7,
  shaft_offset_y=0,
  double_shaft=1,
  mount_pitch=17.5,
  role="all"
) {
  show_stator = (role == "all" || role == "stator");
  show_rotor  = (role == "all" || role == "rotor");

  // 同轴电机的机身宽度（直径）、机身长度、轴径
  dims =
    ${axialMotorDimensions}
    undef;
  if (motor_preset == "TT") {
    // 1:1 TT 黄色减速电机：总长 64.2(X) × 厚 18.8(Y) × 高 22.5(Z)，输出轴位于 x = +11.5，沿 ±Y 伸出
    if (show_stator) {
      difference() {
        union() {
          // 黄色减速齿轮箱主体
          translate([8.1, 0, 0])
            cube([48.0, 18.8, 22.5], center=true);
          // 后端 130 电机圆筒扁壳
          translate([-21.0, 0, 0])
            rotate([0, 90, 0])
              intersection() {
                cylinder(h=22.4, d=20.2, center=true, $fn=36);
                cube([15.4, 21.0, 24.0], center=true);
              }
          // 前端固定挂鼻
          translate([33.2, 0, 0])
            cube([3.2, 7.0, 14.0], center=true);
          // 轴根轴承护圈
          for (sy = (double_shaft > 0 ? [-1, 1] : [1])) {
            translate([11.5, sy * 9.8, 0])
              rotate([-90 * sy, 0, 0])
                cylinder(h=1.2, d=8.5, center=true, $fn=28);
          }
        }
        // 2×M3 横向贯穿安装孔 (x = +1.5, z = ±8.75)
        for (sz = [-1, 1]) {
          translate([1.5, 0, sz * (mount_pitch / 2)])
            rotate([90, 0, 0])
              cylinder(h=24, d=3.2, center=true, $fn=24);
        }
        // 前端绑带/螺丝孔
        translate([33.2, 0, 0])
          rotate([90, 0, 0])
            cylinder(h=10, d=3.1, center=true, $fn=20);
      }
    }
    if (show_rotor) {
      eff_len = max(4, shaft_len);
      // 主输出轴 (+Y)
      translate([11.5, 9.4, 0]) {
        sim_d_shaft_y(d=5.4, len=eff_len, flat_cut=0.8, double_flat=1);
        // 轴向旋转指示凸键法兰（直观观察转速与相位）
        translate([0, 1.4, 0])
          rotate([-90, 0, 0])
            hull() {
              cylinder(h=1.4, d=7.4, center=true, $fn=24);
              translate([4.4, 0, 0]) cylinder(h=1.4, d=2.2, center=true, $fn=16);
            }
      }
      // 可选副输出轴 (-Y，双轴 TT 电机标准)
      if (double_shaft > 0) {
        translate([11.5, -9.4, 0])
          rotate([0, 0, 180])
            sim_d_shaft_y(d=5.4, len=eff_len, flat_cut=0.8, double_flat=1);
      }
    }
  } else if (motor_preset == "N20") {
    // N20 微型金属齿轮减速电机：总长 25(Y: -13..+12)，截面 12(X)×10(Z)，Ø3 D型轴沿 +Y 伸出
    if (show_stator) {
      union() {
        // 前端金属减速箱 (y = +3 .. +12)
        difference() {
          translate([0, 7.5, 0])
            cube([12.0, 9.0, 10.0], center=true);
          for (sx = [-1, 1]) {
            translate([sx * 4.5, 11.2, 0])
              rotate([90, 0, 0])
                cylinder(h=3.0, d=1.6, center=true, $fn=16);
          }
        }
        // 后端微型直流电机扁筒 (y = -13 .. +3)
        translate([0, -5.0, 0])
          rotate([-90, 0, 0])
            intersection() {
              cylinder(h=16.0, d=12.0, center=true, $fn=32);
              cube([12.2, 10.0, 17.0], center=true);
            }
        // 前端轴承台阶
        translate([0, 12.5, 0])
          rotate([-90, 0, 0])
            cylinder(h=1.0, d=4.5, center=true, $fn=24);
      }
    }
    if (show_rotor) {
      eff_len = max(4, shaft_len);
      translate([0, 12.0, 0]) {
        sim_d_shaft_y(d=3.0, len=eff_len, flat_cut=0.5, double_flat=0);
        translate([0, 1.2, 0])
          rotate([-90, 0, 0])
            hull() {
              cylinder(h=1.2, d=4.8, center=true, $fn=20);
              translate([2.8, 0, 0]) cylinder(h=1.2, d=1.6, center=true, $fn=14);
            }
      }
    }
  } else if (motor_preset == "370") {
    // JGA25-370 圆柱金属编码减速电机：Ø25×48(Y: -24..+24)，偏心轴 z = +7.0，Ø4 D型轴沿 +Y 伸出
    if (show_stator) {
      difference() {
        union() {
          rotate([-90, 0, 0])
            cylinder(h=48.0, d=25.0, center=true, $fn=44);
          // 偏心轴承凸台
          translate([0, 24.8, 7.0])
            rotate([-90, 0, 0])
              cylinder(h=1.6, d=7.2, center=true, $fn=28);
          // 尾部霍尔编码器黑罩
          translate([0, -26.5, 0])
            rotate([-90, 0, 0])
              cylinder(h=5.0, d=21.5, center=true, $fn=36);
        }
        // 端面 6×M3 安装螺孔 (PCD 19.5mm)
        for (a = [0 : 60 : 300]) {
          rotate([0, a, 0])
            translate([19.5 / 2, 22.0, 0])
              rotate([-90, 0, 0])
                cylinder(h=6.0, d=3.1, center=true, $fn=20);
        }
      }
    }
    if (show_rotor) {
      eff_len = max(5, shaft_len);
      translate([0, 24.0, 7.0]) {
        sim_d_shaft_y(d=4.0, len=eff_len, flat_cut=0.6, double_flat=0);
        translate([0, 1.6, 0])
          rotate([-90, 0, 0])
            hull() {
              cylinder(h=1.2, d=6.2, center=true, $fn=24);
              translate([3.8, 0, 0]) cylinder(h=1.2, d=1.8, center=true, $fn=16);
            }
      }
    }
  } else if (!is_undef(dims)) {
    // 同轴步进 / 直流系列。输出轴从机身前端面沿 +Y 伸出，法兰凸键指示相位。
    w = dims[0];
    bl = dims[1];
    sd = dims[2];
    face = bl / 2;
    is_dc = motor_preset == "775" || motor_preset == "995";
    is_57 = motor_preset == "57BYG";
    is_995 = motor_preset == "995";
    pitch = is_dc ? (is_995 ? 42 : 29) : (is_57 ? 47.14 : 31);
    bore = is_dc ? (is_995 ? 5.2 : 4.2) : (is_57 ? 5 : 3.1);
    boss_d = is_dc ? (is_995 ? 22 : 17.5) : (is_57 ? 38.1 : 22);
    boss_h = is_dc ? 4 : (is_57 ? 1.6 : 2);
    if (show_stator) {
      difference() {
        union() {
          rotate([-90, 0, 0])
            if (is_dc)
              cylinder(h=bl, d=w, center=true, $fn=48);
            else
              linear_extrude(height=bl, center=true)
                offset(r=3.2, $fn=24)
                  square([w - 6.4, w - 6.4], center=true);
          translate([0, face + boss_h / 2, 0])
            rotate([-90, 0, 0])
              cylinder(h=boss_h, d=boss_d, center=true, $fn=40);
        }
        // 直流电机端部双孔，步进电机四角方阵安装孔
        for (sx = [-1, 1], sz = (is_dc ? [0] : [-1, 1]))
          translate([sx * pitch / 2, face - 2.5, sz * pitch / 2])
            rotate([-90, 0, 0])
              cylinder(h=7, d=bore, center=true, $fn=20);
        if (is_dc) {
          // 电刷端散热槽
          for (a = [0:45:315])
            rotate([0, a, 0])
              translate([0, -bl * 0.32, w / 2 - 1])
                cube([w * 0.12, bl * 0.15, 4], center=true);
        } else if (motor_preset != "NEMA17") {
          // 电机端盖与叠片的接缝
          for (sy = [-1, 1], a = [0:90:270])
            rotate([0, a, 0])
              translate([0, sy * (face - 8), w / 2])
                cube([w + 2, 0.8, 1.2], center=true);
        }
      }
    }
    if (show_rotor) {
      translate([0, face, 0]) {
        sim_d_shaft_y(d=sd, len=max(8, shaft_len), flat_cut=sd * 0.1, double_flat=0);
        translate([0, boss_h + 0.6, 0])
          rotate([-90, 0, 0])
            hull() {
              cylinder(h=1.4, d=sd + 2.6, center=true, $fn=24);
              translate([sd / 2 + 2.1, 0, 0]) cylinder(h=1.4, d=2.0, center=true, $fn=16);
            }
      }
    }
  } else {
    // CUSTOM 自定义参数化电动机
    bd = max(10, body_d);
    bl = max(12, body_len);
    sd = max(1.5, shaft_d);
    sl = max(4, shaft_len);
    off_z = shaft_offset_y;
    if (show_stator) {
      difference() {
        union() {
          rotate([-90, 0, 0])
            cylinder(h=bl, d=bd, center=true, $fn=44);
          translate([0, bl / 2 + 0.8, off_z])
            rotate([-90, 0, 0])
              cylinder(h=1.6, d=min(bd * 0.65, sd + 4), center=true, $fn=28);
        }
        for (sx = [-1, 1]) {
          translate([sx * (mount_pitch / 2), bl / 2 - 2.5, 0])
            rotate([-90, 0, 0])
              cylinder(h=6.0, d=3.2, center=true, $fn=20);
        }
      }
    }
    if (show_rotor) {
      translate([0, bl / 2, off_z]) {
        sim_d_shaft_y(d=sd, len=sl, flat_cut=d_flat, double_flat=0);
        translate([0, 2.0, 0])
          rotate([-90, 0, 0])
            hull() {
              cylinder(h=1.4, d=sd + 2.4, center=true, $fn=24);
              translate([sd / 2 + 2.4, 0, 0]) cylinder(h=1.4, d=2.0, center=true, $fn=16);
            }
      }
      if (double_shaft > 0) {
        translate([0, -bl / 2, off_z])
          rotate([0, 0, 180])
            sim_d_shaft_y(d=sd, len=sl, flat_cut=d_flat, double_flat=0);
      }
    }
  }
}

module sim_servo_horn_geom(
  horn_style="cross",
  horn_radius=16,
  horn_holes=4,
  horn_hole_d=1.8,
  hub_r=3.8,
  body_h=22.5
) {
  hr = max(8, horn_radius);
  hd = max(1.0, horn_hole_d);
  nh = max(1, min(6, floor(horn_holes)));
  if (horn_style == "u_bracket") {
    // 双轴云台 U 型联动支架（可直接在其顶板安装下一级舵机或传感器架）
    span_z = max(24, body_h * 0.72);
    arm_w = 12;
    t = 2.6;
    difference() {
      union() {
        // 底部驱动圆盘座
        cylinder(h=t, r=hub_r + 3.0, center=true, $fn=28);
        cube([arm_w, hr * 1.44 + t, t], center=true);
        // 左右双立臂 + 顶部安装平桥
        for (sy = [-1, 1]) {
          hull() {
            translate([0, sy * (hr * 0.72), 0]) cube([arm_w, t, t], center=true);
            translate([0, sy * (hr * 0.72), span_z]) cube([arm_w, t, t], center=true);
          }
        }
        translate([0, 0, span_z])
          cube([max(22, hr * 1.4), hr * 1.44 + t, t], center=true);
      }
      // 顶桥中心孔与对称安装螺孔
      translate([0, 0, span_z])
        cylinder(h=t + 3, d=3.2, center=true, $fn=20);
      for (sx = [-1, 1]) {
        translate([sx * max(7, hr * 0.45), 0, span_z])
          cylinder(h=t + 3, d=3.1, center=true, $fn=20);
      }
    }
  } else if (horn_style == "disc") {
    // 25T 圆盘法兰舵盘
    difference() {
      union() {
        cylinder(h=2.4, r=hr, center=true, $fn=44);
        translate([0, 0, -1.5]) cylinder(h=2.2, r=hub_r + 1.4, center=true, $fn=28);
      }
      cylinder(h=8, d=2.6, center=true, $fn=20);
      for (a = [0 : 90 : 270], k = [1 : min(2, nh)]) {
        rotate([0, 0, a])
          translate([hub_r + k * ((hr - hub_r - 2.2) / max(1, min(2, nh))), 0, 0])
            cylinder(h=6, d=hd, center=true, $fn=18);
      }
      for (a = [45 : 90 : 315]) {
        rotate([0, 0, a])
          translate([hr - 3.2, 0, 0])
            cylinder(h=6, d=hd, center=true, $fn=18);
      }
    }
  } else if (horn_style == "single") {
    // 单摆臂连杆舵盘
    difference() {
      union() {
        cylinder(h=2.4, r=hub_r + 1.2, center=true, $fn=28);
        hull() {
          cylinder(h=2.2, r=hub_r + 0.6, center=true, $fn=24);
          translate([hr, 0, 0]) cylinder(h=2.2, r=2.6, center=true, $fn=20);
        }
      }
      cylinder(h=8, d=2.5, center=true, $fn=18);
      step = max(2.2, (hr - hub_r - 2.0) / nh);
      for (k = [1 : nh]) {
        translate([hub_r + 0.8 + k * step, 0, 0])
          cylinder(h=6, d=hd, center=true, $fn=16);
      }
    }
  } else {
    // 默认十字四臂舵盘 ("cross")
    difference() {
      union() {
        cylinder(h=2.4, r=hub_r + 1.4, center=true, $fn=28);
        hull() {
          translate([-hr, 0, 0]) cylinder(h=2.2, r=2.5, center=true, $fn=20);
          translate([hr, 0, 0]) cylinder(h=2.2, r=2.5, center=true, $fn=20);
        }
        hull() {
          translate([0, -hr * 0.82, 0]) cylinder(h=2.2, r=2.4, center=true, $fn=20);
          translate([0, hr * 0.82, 0]) cylinder(h=2.2, r=2.4, center=true, $fn=20);
        }
      }
      cylinder(h=8, d=2.5, center=true, $fn=18);
      step = max(2.2, (hr - hub_r - 2.0) / nh);
      for (a = [0, 180], k = [1 : nh]) {
        rotate([0, 0, a])
          translate([hub_r + 0.8 + k * step, 0, 0])
            cylinder(h=6, d=hd, center=true, $fn=16);
      }
      for (a = [90, 270], k = [1 : max(1, nh - 1)]) {
        rotate([0, 0, a])
          translate([hub_r + 0.8 + k * step * 0.82, 0, 0])
            cylinder(h=6, d=hd, center=true, $fn=16);
      }
    }
  }
}

module sim_servo_actuator_impl(
  servo_preset="SG90",
  horn_style="cross",
  horn_radius=16,
  horn_holes=3,
  horn_hole_d=1.8,
  initial_deg=0,
  role="all"
) {
  show_stator = (role == "all" || role == "stator");
  show_rotor  = (role == "all" || role == "rotor");

  if (servo_preset == "CYC70" || servo_preset == "CYC52") {
    // Coaxial Zero-Offset Industrial Double-Cycloidal / 5010 FOC Joint Drum (sx_off = 0!)
    od = (servo_preset == "CYC70") ? 70.0 : 52.0;
    bh_c = (servo_preset == "CYC70") ? 32.0 : 23.0;
    bolts_n = (servo_preset == "CYC70") ? 12 : 8;
    flange_r = (servo_preset == "CYC70") ? 24.0 : 18.0;
    bell_h = (servo_preset == "CYC70") ? 12.0 : 8.5;
    rc = od / 2;
    if (show_stator) {
      difference() {
        union() {
          cylinder(h=bh_c, d=od - 2.6, center=true, $fn=64);
          for (sz = [-1, 1])
            translate([0, 0, sz * (bh_c / 2 - 2.8)])
              cylinder(h=5.6, d=od + 3.2, center=true, $fn=64);
          for (a = [0 : 30 : 330])
            rotate([0, 0, a])
              translate([rc - 0.7, 0, 0])
                cube([2.4, 2.6, bh_c - 7], center=true);
          translate([0, 0, -bh_c / 2 - bell_h / 2])
            cylinder(h=bell_h, d=od * 0.72, center=true, $fn=52);
          translate([0, 0, -bh_c / 2 - bell_h - 1.6])
            cube([od * 0.36, od * 0.36, 3.2], center=true);
        }
        for (i = [0 : bolts_n - 1])
          rotate([0, 0, i * 360 / bolts_n])
            translate([rc - 1.0, 0, 0])
              cylinder(h=bh_c + 4, d=2.9, center=true, $fn=16);
        for (a = [0 : 60 : 300])
          rotate([0, 0, a])
            translate([od * 0.22, 0, -bh_c / 2 - bell_h + 1])
              cylinder(h=5, d=4.8, center=true, $fn=16);
      }
    }
    if (show_rotor) {
      translate([0, 0, bh_c / 2 + 2.2])
        rotate([0, 0, initial_deg])
          difference() {
            union() {
              cylinder(h=3.6, r=flange_r, center=true, $fn=56);
              translate([flange_r * 0.55, 0, 1.2])
                cube([flange_r * 0.55, 3.6, 2.0], center=true);
            }
            for (i = [0 : 5])
              rotate([0, 0, i * 60])
                translate([flange_r * 0.68, 0, 0])
                  cylinder(h=6, d=3.0, center=true, $fn=18);
            cylinder(h=6, d=8.0, center=true, $fn=24);
          }
    }
  } else if (servo_preset == "STS3215") {
    // Feetech STS3215 12V 30kg.cm Serial Bus Servo (45.2 x 24.7 x 35.0mm, sx_off = 10.3)
    bw_s = 45.2; bd_s = 24.7; bh_s = 35.0; sx_s = 10.3;
    if (show_stator) {
      difference() {
        union() {
          hull() {
            cube([bw_s - 3, bd_s, bh_s], center=true);
            cube([bw_s, bd_s - 3, bh_s], center=true);
          }
          translate([sx_s, 0, bh_s / 2 + 1.6])
            cylinder(h=3.2, d=14.0, center=true, $fn=36);
          translate([sx_s, 0, -bh_s / 2 - 1.2])
            cylinder(h=2.4, d=10.0, center=true, $fn=28);
        }
        for (sx = [-1, 1], sy = [-1, 1])
          translate([sx * (bw_s / 2 - 3.6), sy * (bd_s / 2 - 3.6), 0])
            cylinder(h=bh_s + 2, d=2.6, center=true, $fn=18);
        for (sy = [-1, 1])
          translate([-bw_s / 2 + 6, sy * 6.5, -bh_s / 2 + 4.5])
            cube([8.5, 4.2, 5.5], center=true);
      }
    }
    if (show_rotor) {
      translate([sx_s, 0, bh_s / 2 + 4.0])
        cylinder(h=4.4, r=3.0, center=true, $fn=24);
      translate([sx_s, 0, bh_s / 2 + 6.4])
        rotate([0, 0, initial_deg])
          sim_servo_horn_geom(
            horn_style=horn_style,
            horn_radius=horn_radius,
            horn_holes=horn_holes,
            horn_hole_d=horn_hole_d,
            hub_r=4.2,
            body_h=bh_s
          );
    }
  } else {
  bw = servo_preset == "SG90" ? 22.6 : servo_preset == "MG995" ? ${mg995.width} : 40.6;
  bd = servo_preset == "SG90" ? 12.2 : servo_preset == "MG995" ? ${mg995.depth} : 19.8;
  bh = servo_preset == "SG90" ? 22.5 : servo_preset == "MG995" ? ${mg995.bodyHeight} : servo_preset == "DS3218" ? 40.5 : 37.5;
  tab_w = (servo_preset == "SG90") ? 32.2 : 54.4;
  tab_t = (servo_preset == "SG90") ? 2.2 : 2.5;
  tab_z = (servo_preset == "SG90") ? (-bh / 2 + 16.0) : (-bh / 2 + 28.5);
  sx_off = (servo_preset == "SG90") ? 5.5 : 10.0;
  spline_r = (servo_preset == "SG90") ? 2.4 : 3.0;
  boss_r = (servo_preset == "SG90") ? 5.6 : 6.6;
  horn_z = bh / 2 + ((servo_preset == "SG90") ? 5.2 : 7.0);

  if (show_stator) {
    union() {
      // 舵机主壳体
      cube([bw, bd, bh], center=true);
      // 双侧安装固定耳翼
      difference() {
        translate([0, 0, tab_z])
          cube([tab_w, bd, tab_t], center=true);
        if (servo_preset == "SG90") {
          for (sx = [-1, 1]) {
            translate([sx * 13.7, 0, tab_z])
              cylinder(h=tab_t + 3, d=2.2, center=true, $fn=20);
          }
        } else {
          for (sx = [-1, 1], sy = [-1, 1]) {
            translate([sx * 24.75, sy * 5.0, tab_z])
              cylinder(h=tab_t + 3, d=4.2, center=true, $fn=22);
          }
        }
      }
      // 顶部减速齿轮轴承圆台
      translate([sx_off, 0, bh / 2 + 1.8])
        cylinder(h=3.6, r=boss_r, center=true, $fn=32);
      // DS3218 双轴舵机底部同轴副轴承台
      if (servo_preset == "DS3218") {
        translate([sx_off, 0, -bh / 2 - 1.2])
          cylinder(h=2.4, r=4.5, center=true, $fn=24);
      }
      // 侧面出线护套
      translate([-bw / 2 - 1.2, 0, -bh / 2 + 4.5])
        cube([2.6, 4.6, 5.0], center=true);
    }
  }

  if (show_rotor) {
    // 花键输出轴 + 可选舵盘
    translate([sx_off, 0, bh / 2 + 4.2])
      cylinder(h=4.6, r=spline_r, center=true, $fn=24);
    translate([sx_off, 0, horn_z])
      rotate([0, 0, initial_deg])
        sim_servo_horn_geom(
          horn_style=horn_style,
          horn_radius=horn_radius,
          horn_holes=horn_holes,
          horn_hole_d=horn_hole_d,
          hub_r=spline_r + 1.2,
          body_h=bh
        );
  }
  }
}
`;

// Fixed-model inserts keep the shaft settings editable, with no irrelevant
// body dimensions that would be ignored by the selected motor preset.
const motorInserts = [
  ...axialMotors.filter(m => m.preset !== 'NEMA17').map(m => ({
    preset: m.preset, label: m.label, shaftLen: m.shaftLen, defaultZ: m.width / 2,
    dimsHint: `${m.preset.endsWith('BYG') ? '' : 'Ø'}${m.width}×${m.length} · 轴 Ø${m.shaftD}×${m.shaftLen}`,
    summary: m.preset.endsWith('BYG')
      ? '两相步进马达，默认每 0.1 秒分度 1.8°。可配同步轮、丝杆或转台。'
      : '直流马达，输出端带 D 形轴和相位指示凸键。可配齿轮、带轮或桨叶。',
  })),
  {
    preset: 'TT', label: 'TT马达 · 双轴减速电机', shaftLen: 12, defaultZ: 11.25,
    dimsHint: '64.2×18.8×22.5 · 轴 Ø5.4×12',
    summary: 'TT电机，适用于小车轮组。可调轴长、双轴开关和安装孔距。',
  },
].map(m => ({ ...m, moduleName: `sim_motor_${m.preset.toLowerCase()}` }));

function motorInsertPart(m: typeof motorInserts[number]): ScadPartFile {
  const tt = m.preset === 'TT';
  return {
    file: `${m.moduleName}.scad`, label: m.label, icon: 'servo', category: 'simulation',
    dimsHint: m.dimsHint, defaultZ: m.defaultZ,
    summary: m.summary + ' 尺寸和动力参数为教学预设，仿真时可调节驱动。',
    source: `use <lib/sim_actuators.scad>

module ${m.moduleName}(shaft_len=${m.shaftLen}${tt ? ', double_shaft=1, mount_pitch=17.5' : ''}) {
  sim_electric_motor_impl(
    motor_preset="${m.preset}",
    shaft_len=shaft_len,${tt ? '\n    double_shaft=double_shaft, mount_pitch=mount_pitch,' : ''}
    role=is_undef($sim_part) ? "all" : $sim_part
  );
}
`,
  };
}

export const SIM_ACTUATOR_PARTS: ScadPartFile[] = [
  ...motorInserts.map(motorInsertPart),
  {
    file: 'sim_servo_mg995.scad', label: 'MG995 金属齿轮舵机', icon: 'servo', category: 'simulation',
    dimsHint: '40.7×19.7 · 单臂舵盘', defaultZ: mg995.bodyHeight / 2,
    summary: '995舵机，默认单臂舵盘。可切换十字、圆盘或 U 形支架，编辑初始角度、孔数及孔径。尺寸和动力参数为教学预设。',
    source: `use <lib/sim_actuators.scad>

module sim_servo_mg995(horn_style="single", horn_radius=16, horn_holes=3, horn_hole_d=1.8, initial_deg=0) {
  sim_servo_actuator_impl(
    servo_preset="MG995", horn_style=horn_style, horn_radius=horn_radius,
    horn_holes=horn_holes, horn_hole_d=horn_hole_d, initial_deg=initial_deg,
    role=is_undef($sim_part) ? "all" : $sim_part
  );
}
`,
  },
  {
    file: 'sim_electric_motor.scad',
    label: '⚡ 仿真电动机模组',
    icon: 'servo',
    category: 'actuator',
    dimsHint: 'TT/N20/370/775/995/42及57步进',
    defaultZ: 11.25,
    summary:
      '可切换 TT 双轴减速、N20、JGA25-370、NEMA17、42BYG、57BYG、775、995 或自定义电机。安装车轮、齿轮或桨叶后进入物理仿真调整驱动。',
    source: `// 物理仿真双模态参数化电动机模组
// motor_preset 可选: "TT" | "N20" | "370" | "NEMA17" | "42BYG" | "57BYG" | "775" | "995" | "CUSTOM"
use <lib/sim_actuators.scad>

module sim_electric_motor(
  motor_preset="TT",
  body_d=24,
  body_len=46,
  shaft_d=5.4,
  shaft_len=12,
  d_flat=0.7,
  shaft_offset_y=0,
  double_shaft=1,
  mount_pitch=17.5
) {
  role = is_undef($sim_part) ? "all" : $sim_part;
  sim_electric_motor_impl(
    motor_preset=motor_preset,
    body_d=body_d,
    body_len=body_len,
    shaft_d=shaft_d,
    shaft_len=shaft_len,
    d_flat=d_flat,
    shaft_offset_y=shaft_offset_y,
    double_shaft=double_shaft,
    mount_pitch=mount_pitch,
    role=role
  );
}
`,
  },
  {
    file: 'sim_joint_cyc70.scad', label: '⚡ 工业同轴双摆线关节鼓 (Ø70 FOC)', icon: 'servo', category: 'actuator',
    dimsHint: 'Ø70×34 同轴零偏置 225:1', defaultZ: 28,
    summary: '工业机械臂肩/底座同轴零偏置双摆线 FOC 关节模组（12×M3 法兰+5010 无刷罩+6809 同轴输出法兰，旋转轴严格位于中心 0,0）。',
    source: `use <lib/sim_actuators.scad>

module sim_joint_cyc70(initial_deg=0) {
  sim_servo_actuator_impl(
    servo_preset="CYC70", horn_style="disc", horn_radius=24,
    initial_deg=initial_deg,
    role=is_undef($sim_part) ? "all" : $sim_part
  );
}
`,
  },
  {
    file: 'sim_joint_cyc52.scad', label: '⚡ 紧凑型同轴摆线关节鼓 (Ø52 FOC)', icon: 'servo', category: 'actuator',
    dimsHint: 'Ø52×23 同轴零偏置 150:1', defaultZ: 20,
    summary: '机械臂肘/腕部紧凑型同轴零偏置摆线关节模组（8×M3 法兰+同轴 6×M3 输出盘，旋转轴严格位于中心 0,0）。',
    source: `use <lib/sim_actuators.scad>

module sim_joint_cyc52(initial_deg=0) {
  sim_servo_actuator_impl(
    servo_preset="CYC52", horn_style="disc", horn_radius=18,
    initial_deg=initial_deg,
    role=is_undef($sim_part) ? "all" : $sim_part
  );
}
`,
  },
  {
    file: 'sim_servo_sts3215.scad', label: '⚡ 飞特 STS3215 串口总线舵机', icon: 'servo', category: 'actuator',
    dimsHint: '45.2×24.7×35 · 12V 30kg·cm', defaultZ: 17.5,
    summary: '飞特 STS3215 12V 30kg·cm 12-bit 磁编码串行总线舵机（带双端同轴支撑轴承台与双 3Pin 总线接口）。',
    source: `use <lib/sim_actuators.scad>

module sim_servo_sts3215(horn_style="disc", horn_radius=14, horn_holes=2, horn_hole_d=2.2, initial_deg=0) {
  sim_servo_actuator_impl(
    servo_preset="STS3215", horn_style=horn_style, horn_radius=horn_radius,
    horn_holes=horn_holes, horn_hole_d=horn_hole_d, initial_deg=initial_deg,
    role=is_undef($sim_part) ? "all" : $sim_part
  );
}
`,
  },
  {
    file: 'sim_servo_actuator.scad',
    label: '⚡ 仿真舵机模组',
    icon: 'servo',
    category: 'actuator',
    dimsHint: 'SG90 / MG996R / DS3218 / STS3215 / CYC70 / CYC52',
    defaultZ: 11.25,
    summary:
      '可切换 SG90、MG995、MG996R、DS3218、STS3215 总线舵机及 CYC70/CYC52 工业同轴零偏置摆线关节模组。仿真时可调目标角度、转动速度和堵转力矩。',
    source: `// 物理仿真双模态参数化舵机与工业关节模组
// servo_preset 可选: "SG90" | "MG995" | "MG996R" | "DS3218" | "STS3215" | "CYC70" | "CYC52"
// horn_style 可选: "cross" | "single" | "disc" | "u_bracket"
use <lib/sim_actuators.scad>

module sim_servo_actuator(
  servo_preset="SG90",
  horn_style="cross",
  horn_radius=16,
  horn_holes=3,
  horn_hole_d=1.8,
  initial_deg=0
) {
  role = is_undef($sim_part) ? "all" : $sim_part;
  sim_servo_actuator_impl(
    servo_preset=servo_preset,
    horn_style=horn_style,
    horn_radius=horn_radius,
    horn_holes=horn_holes,
    horn_hole_d=horn_hole_d,
    initial_deg=initial_deg,
    role=role
  );
}
`,
  },
  {
    file: 'sim_robot_wheel.scad',
    label: '仿真防滑机器人车轮',
    icon: 'gear',
    category: 'actuator',
    dimsHint: 'Ø65×22 轴孔5.4',
    defaultZ: 32.5,
    summary:
      '适配 TT / N20 / 370 电动机输出轴的防滑胎纹驱动轮（轴向默认沿 Y 轴水平放置，移到电机轴上即可自动同轴吸附焊接并落地行驶）。',
    source: `// 适配仿真电动机水平输出轴 (+Y) 的机器人驱动车轮
module sim_robot_wheel(wheel_d=65, width=20, bore_d=5.4, hub_ext=4, tread_n=18) {
  r = max(12, wheel_d / 2);
  w = max(6, width);
  rotate([-90, 0, 0])
    difference() {
      union() {
        // 轮胎主体
        cylinder(h=w, r=r - 1.0, center=true, $fn=48);
        // 外圈防滑横向胎纹
        for (i = [0 : max(6, tread_n) - 1]) {
          rotate([0, 0, i * 360 / max(6, tread_n)])
            translate([r - 0.9, 0, 0])
              cube([2.0, 2.8, w - 1.2], center=true);
        }
        // 内侧延伸轴套凸毂
        translate([0, 0, -w / 2 - hub_ext / 2 + 0.2])
          cylinder(h=hub_ext + 0.4, d=max(bore_d + 6.5, 13), center=true, $fn=32);
      }
      // 双侧轮毂减重凹腔
      for (sz = [-1, 1]) {
        translate([0, 0, sz * (w / 2 - 1.6)])
          difference() {
            cylinder(h=3.6, r=r - 5.5, center=true, $fn=40);
            cylinder(h=4.0, d=max(bore_d + 7.5, 15), center=true, $fn=32);
          }
      }
      // 轮辐镂空孔
      for (a = [0 : 60 : 300]) {
        rotate([0, 0, a])
          translate([(r + bore_d / 2 + 4) * 0.46, 0, 0])
            cylinder(h=w + 4, r=max(2.0, r * 0.14), center=true, $fn=20);
      }
      // 中心通轴孔
      cylinder(h=w + hub_ext * 2 + 6, d=bore_d, center=true, $fn=28);
    }
}
`,
  },
  {
    file: 'sim_propeller_rotor.scad',
    label: '仿真三叶螺旋桨',
    icon: 'gear',
    category: 'actuator',
    dimsHint: 'Ø84 轴孔5.0',
    defaultZ: 6,
    summary:
      '带倾角桨叶与中心轴套的三叶螺旋桨叶轮，套在垂直或水平电动机输出轴上启动仿真即可高速旋转。',
    source: `// 参数化三叶螺旋桨 / 风扇叶轮（中心通轴孔沿 Z 轴，可直接套在竖直电机轴或舵机盘上）
module sim_propeller_rotor(diameter=84, blades=3, pitch_deg=22, bore_d=5.0, hub_h=10) {
  rad = max(16, diameter / 2);
  nb = max(2, min(8, floor(blades)));
  hub_r = max(bore_d / 2 + 3.5, 6.5);
  difference() {
    union() {
      cylinder(h=hub_h, r=hub_r, center=true, $fn=32);
      for (i = [0 : nb - 1]) {
        rotate([0, 0, i * 360 / nb])
          translate([hub_r - 1.0, 0, 0])
            rotate([pitch_deg, 0, 0])
              hull() {
                cube([2.0, hub_r * 0.85, 2.2], center=true);
                translate([rad - hub_r, 0, 0])
                  cylinder(h=1.6, r=hub_r * 0.65, center=true, $fn=20);
              }
      }
    }
    cylinder(h=hub_h + 4, d=bore_d, center=true, $fn=28);
  }
}
`,
  },
];

function parseCallParams(call: string): Map<string, string> {
  const map = new Map<string, string>();
  const open = call.indexOf('(');
  const close = call.lastIndexOf(')');
  if (open < 0 || close <= open) return map;
  const body = call.slice(open + 1, close);
  for (const m of body.matchAll(/([A-Za-z_]\w*)\s*=\s*("[^"]*"|-?\d+(?:\.\d+)?|true|false)/g)) {
    map.set(m[1], m[2]);
  }
  return map;
}

function getStrParam(params: Map<string, string>, key: string, fallback: string): string {
  const raw = params.get(key);
  if (!raw) return fallback;
  return raw.replace(/^"|"$/g, '');
}

function getNumParam(params: Map<string, string>, key: string, fallback: number): number {
  const raw = params.get(key);
  if (raw === undefined) return fallback;
  if (raw === 'true') return 1;
  if (raw === 'false') return 0;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Converts an OpenSCAD local point `(x, y, z)` on a `ScadPlacement` to Three.js workplane
 * world coordinates `(X, Y_up, Z)` in millimetres, matching `parseStlGeometryToWorkplane` + `setWorkplanePose`.
 */
export function scadLocalPointToThreeWorld(
  scadPt: [number, number, number],
  pose: ScadPlacement
): THREE.Vector3 {
  const q = new THREE.Quaternion().setFromEuler(workplaneRotation(pose));
  const localThree = new THREE.Vector3(scadPt[0], scadPt[2], scadPt[1]);
  return localThree.applyQuaternion(q).add(new THREE.Vector3(pose.x, pose.z, pose.y));
}

/**
 * Converts an OpenSCAD local geometric direction `(dx, dy, dz)` to a unit vector in Three.js world space.
 */
export function scadLocalDirToThreeWorld(
  scadDir: [number, number, number],
  pose: ScadPlacement
): THREE.Vector3 {
  const q = new THREE.Quaternion().setFromEuler(workplaneRotation(pose));
  return new THREE.Vector3(scadDir[0], scadDir[2], scadDir[1]).applyQuaternion(q).normalize();
}

function motorInsertFor(part: Pick<ScadPlacement, 'file' | 'call'>) {
  const moduleName = part.call.match(/^\s*(\w+)\s*\(/)?.[1];
  return motorInserts.find(m => part.file === `${m.moduleName}.scad` || moduleName === m.moduleName);
}

function isMg995Insert(part: Pick<ScadPlacement, 'file' | 'call'>) {
  return part.file === 'sim_servo_mg995.scad' || /\bsim_servo_mg995\s*\(/.test(part.call);
}

function industrialJointPresetFor(part: Pick<ScadPlacement, 'file' | 'call'>): 'CYC70' | 'CYC52' | 'STS3215' | null {
  if (part.file === 'sim_joint_cyc70.scad' || /\bsim_joint_cyc70\s*\(/.test(part.call)) return 'CYC70';
  if (part.file === 'sim_joint_cyc52.scad' || /\bsim_joint_cyc52\s*\(/.test(part.call)) return 'CYC52';
  if (part.file === 'sim_servo_sts3215.scad' || /\bsim_servo_sts3215\s*\(/.test(part.call)) return 'STS3215';
  return null;
}

/** Checks if a placement is a dual-role actuator (new sim modules OR upgraded built-in servos!). */
export function isDualRoleActuatorPlacement(part: Pick<ScadPlacement, 'file' | 'call' | 'source' | 'hole'>): boolean {
  if (part.hole) return false;
  if (
    motorInsertFor(part) ||
    isMg995Insert(part) ||
    industrialJointPresetFor(part) !== null ||
    part.file === 'kit_gearmotor.scad' ||
    part.file === 'sim_electric_motor.scad' ||
    part.file === 'sim_servo_actuator.scad' ||
    part.file === 'std_servo.scad' ||
    part.file === 'sg90_servo.scad'
  ) {
    return true;
  }
  return (
    /\bsim_electric_motor\s*\(/.test(part.call) ||
    /\bsim_servo_actuator\s*\(/.test(part.call) ||
    /\b\$sim_part\b/.test(part.source)
  );
}

/**
 * Extracts exact world-space stator/rotor joint pivots, rotation axes, shaft segments,
 * and servo horn pin anchors for any actuator placement.
 */
export function extractActuatorAnchors(part: ScadPlacement): SimActuatorAnchors | null {
  if (!isDualRoleActuatorPlacement(part)) return null;
  const params = parseCallParams(part.call);

  if (part.file === 'kit_gearmotor.scad' || /\bkit_gearmotor\s*\(/.test(part.call)) {
    const lengthMm = Math.min(32, Math.max(4, getNumParam(params, 'shaft_len', 10)));
    const start = scadLocalPointToThreeWorld([0, 0, 16], part);
    const axis = scadLocalDirToThreeWorld([0, 0, 1], part);
    return {
      placementId: part.id, actuatorKind: 'motor', presetLabel: '带壳减速电机 3∶1',
      pivotWorld: start, axisWorld: axis,
      shaftSegments: [{ start, end: start.clone().addScaledVector(axis, lengthMm), axis, lengthMm, radiusMm: 2.5 }],
      hornPins: [], statorCenterWorld: scadLocalPointToThreeWorld([6, 0, -2], part),
      statorHalfSizeMm: new THREE.Vector3(22, 18, 16),
      defaultConfig: createDefaultMotorConfig({targetRpm: 100, stallTorqueNm: 0.25}),
    };
  }

  // 1. Fixed-model inserts and the parametric electric motor
  const insert = motorInsertFor(part);
  if (insert || part.file === 'sim_electric_motor.scad' || /\bsim_electric_motor\s*\(/.test(part.call)) {
    const preset = insert?.preset ?? getStrParam(params, 'motor_preset', 'TT').toUpperCase();
    const axial = axialMotors.find(m => m.preset === preset);
    const shaftLenParam = getNumParam(params, 'shaft_len', insert?.shaftLen ?? 12);
    const doubleShaft = getNumParam(params, 'double_shaft', preset === 'TT' ? 1 : 0);

    let pivotScad: [number, number, number] = [11.5, 9.4, 0];
    let shaftRadius = 2.7;
    let shaftLen = Math.max(4, shaftLenParam);
    let secondaryPivotScad: [number, number, number] | null = null;
    let statorCenterScad: [number, number, number] = [0, 0, 0];
    let statorHalfScad = new THREE.Vector3(32.1, 11.25, 9.4); // (halfX, halfZ_up, halfY)
    let presetLabel = 'TT 减速电机';
    let defaultRpm = 140;
    let defaultTorqueNm = 0.35;

    if (preset === 'TT') {
      pivotScad = [11.5, 9.4, 0];
      shaftRadius = 5.4 / 2;
      if (doubleShaft > 0) secondaryPivotScad = [11.5, -9.4, 0];
      statorCenterScad = [2.0, 0, 0];
      statorHalfScad = new THREE.Vector3(32.1, 11.25, 9.4);
      presetLabel = 'TT 减速电机';
      defaultRpm = 140;
      defaultTorqueNm = 0.35;
    } else if (preset === 'N20') {
      pivotScad = [0, 12.0, 0];
      shaftRadius = 3.0 / 2;
      statorCenterScad = [0, -0.5, 0];
      statorHalfScad = new THREE.Vector3(6.0, 5.0, 12.5);
      presetLabel = 'N20 微型减速电机';
      defaultRpm = 180;
      defaultTorqueNm = 0.15;
    } else if (preset === '370') {
      pivotScad = [0, 24.0, 7.0];
      shaftRadius = 4.0 / 2;
      shaftLen = Math.max(5, shaftLenParam);
      statorCenterScad = [0, 0, 0];
      statorHalfScad = new THREE.Vector3(12.5, 12.5, 24.0);
      presetLabel = 'JGA25-370 编码减速电机';
      defaultRpm = 160;
      defaultTorqueNm = 0.65;
    } else if (axial) {
      pivotScad = [0, axial.length / 2, 0];
      shaftRadius = axial.shaftD / 2;
      shaftLen = Math.max(8, shaftLenParam);
      statorHalfScad = new THREE.Vector3(axial.width / 2, axial.width / 2, axial.length / 2);
      presetLabel = axial.label;
      defaultRpm = axial.rpm;
      defaultTorqueNm = axial.torque;
    } else {
      const bd = Math.max(10, getNumParam(params, 'body_d', 24));
      const bl = Math.max(12, getNumParam(params, 'body_len', 46));
      const sd = Math.max(1.5, getNumParam(params, 'shaft_d', 5.4));
      const offZ = getNumParam(params, 'shaft_offset_y', 0);
      pivotScad = [0, bl / 2, offZ];
      if (doubleShaft > 0) secondaryPivotScad = [0, -bl / 2, offZ];
      shaftRadius = sd / 2;
      statorCenterScad = [0, 0, 0];
      statorHalfScad = new THREE.Vector3(bd / 2, bd / 2, bl / 2);
      presetLabel = '自定义电动机';
      defaultRpm = 120;
      defaultTorqueNm = 0.4;
    }

    const pivotWorld = scadLocalPointToThreeWorld(pivotScad, part);
    const axisWorld = scadLocalDirToThreeWorld([0, 1, 0], part);
    const tipWorld = scadLocalPointToThreeWorld(
      [pivotScad[0], pivotScad[1] + shaftLen, pivotScad[2]],
      part
    );
    const shaftSegments: SimShaftSegmentWorld[] = [
      {
        start: pivotWorld,
        end: tipWorld,
        axis: axisWorld,
        radiusMm: shaftRadius,
        lengthMm: shaftLen,
      },
    ];
    if (secondaryPivotScad) {
      const secStart = scadLocalPointToThreeWorld(secondaryPivotScad, part);
      const secEnd = scadLocalPointToThreeWorld(
        [secondaryPivotScad[0], secondaryPivotScad[1] - shaftLen, secondaryPivotScad[2]],
        part
      );
      shaftSegments.push({
        start: secStart,
        end: secEnd,
        axis: axisWorld.clone().negate(),
        radiusMm: shaftRadius,
        lengthMm: shaftLen,
      });
    }

    return {
      placementId: part.id,
      actuatorKind: 'motor',
      presetLabel,
      pivotWorld,
      axisWorld,
      shaftSegments,
      hornPins: [],
      statorCenterWorld: scadLocalPointToThreeWorld(statorCenterScad, part),
      statorHalfSizeMm: statorHalfScad,
      defaultConfig: createDefaultMotorConfig({
        targetRpm: defaultRpm,
        stallTorqueNm: defaultTorqueNm,
        ...(axial?.preset.endsWith('BYG')
          ? { controlMode: 'step_angle' as const, stepDeg: 1.8, stepPeriodSec: 0.1 }
          : {}),
      }),
    };
  }

  // 2. Parametric Servo Actuator (`sim_servo_actuator.scad`) OR legacy `std_servo.scad` / `sg90_servo.scad`
  const isLegacyStd = part.file === 'std_servo.scad' || /\bstd_servo\s*\(/.test(part.call);
  const isLegacySg90 = part.file === 'sg90_servo.scad' || /\bsg90_servo\s*\(/.test(part.call);

  const fixedMg995 = isMg995Insert(part);
  const indPreset = industrialJointPresetFor(part);
  const preset = indPreset
    ? indPreset
    : fixedMg995
      ? 'MG995'
      : isLegacyStd
        ? 'MG996R'
        : isLegacySg90
          ? 'SG90'
          : getStrParam(params, 'servo_preset', 'SG90').toUpperCase();
  const isCyc70 = preset === 'CYC70';
  const isCyc52 = preset === 'CYC52';
  const isCyc = isCyc70 || isCyc52;
  const isSts3215 = preset === 'STS3215';
  const hornStyle = isCyc
    ? 'disc'
    : isLegacyStd
      ? 'cross'
      : isLegacySg90
        ? 'single'
        : getStrParam(params, 'horn_style', fixedMg995 ? 'single' : isSts3215 ? 'disc' : 'cross').toLowerCase();
  const hornRadius = isCyc70
    ? 24
    : isCyc52
      ? 18
      : isLegacyStd
        ? 16
        : isLegacySg90
          ? 14
          : Math.max(6, getNumParam(params, 'horn_radius', isSts3215 ? 14 : 16));
  const hornHoles = Math.max(1, Math.min(6, Math.floor(getNumParam(params, 'horn_holes', 3))));
  const hornHoleD = Math.max(1.0, getNumParam(params, 'horn_hole_d', 1.8));
  const initDeg = isLegacyStd || isLegacySg90
    ? getNumParam(params, 'horn_angle', 0)
    : getNumParam(params, 'initial_deg', 0);

  const isSg90 = preset === 'SG90';
  const isDs3218 = preset === 'DS3218';
  const isMg995 = preset === 'MG995';
  const bw = isCyc70 ? 70.0 : isCyc52 ? 52.0 : isSts3215 ? 45.2 : isSg90 ? 22.6 : isMg995 ? mg995.width : 40.6;
  const bd = isCyc70 ? 70.0 : isCyc52 ? 52.0 : isSts3215 ? 24.7 : isSg90 ? 12.2 : isMg995 ? mg995.depth : 19.8;
  const bh = isCyc70 ? 32.0 : isCyc52 ? 23.0 : isSts3215 ? 35.0 : isSg90 ? 22.5 : isDs3218 ? 40.5 : isMg995 ? mg995.bodyHeight : 37.5;
  // Industrial cycloidal joint drums are 100% coaxial (`sxOff = 0.0`) around local (0, 0, Z)!
  const sxOff = isCyc ? 0.0 : isSts3215 ? 10.3 : isSg90 ? 5.5 : 10.0;
  const splineR = isCyc ? 4.0 : isSg90 ? 2.4 : 3.0;
  const hornZ = isCyc ? (bh / 2 + 2.2) : isSts3215 ? (bh / 2 + 6.4) : (bh / 2 + (isSg90 ? 5.2 : 7.0));

  const pivotWorld = scadLocalPointToThreeWorld([sxOff, 0, bh / 2 + 2.0], part);
  // Upward shaft vector in Three.js world space:
  const shaftOutDir = scadLocalDirToThreeWorld([0, 0, 1], part);
  // Note: OpenSCAD `rotate([0, 0, +deg])` around +Z_scad maps under `(x, z, y)` reflection to right-hand rotation around `-shaftOutDir` in Three.js!
  // Using `shaftOutDir` as the Rapier right-hand joint axis ensures intuitive standard CCW positive servo rotation around the outward shaft!
  const axisWorld = shaftOutDir.clone();

  const hornTopZ = hornStyle === 'u_bracket' ? hornZ + Math.max(24, bh * 0.72) + 1.3 : hornZ + 1.2;
  const hornTopCenter = scadLocalPointToThreeWorld([sxOff, 0, hornTopZ], part);

  const shaftSegments: SimShaftSegmentWorld[] = [
    {
      start: pivotWorld,
      end: hornTopCenter,
      axis: shaftOutDir,
      radiusMm: splineR + 1.2,
      lengthMm: Math.max(4, hornTopZ - (bh / 2 + 2.0)),
    },
  ];

  // Compute pin-hole anchors on the servo horn in Three.js world space
  const hornPins: SimHornPinWorld[] = [];
  const initRad = THREE.MathUtils.degToRad(initDeg);
  const hubR = splineR + 1.2;
  const step = Math.max(2.2, (hornRadius - hubR - 2.0) / hornHoles);
  // Match the actual holes in sim_servo_horn_geom, including short cross arms,
  // the diagonal disc holes, and the initial rotation of the U bracket.
  const pin = (deg: number, r: number, z = hornZ, diameter = hornHoleD) => {
    const rad = initRad + THREE.MathUtils.degToRad(deg);
    const point: [number, number, number] = [sxOff + r * Math.cos(rad), r * Math.sin(rad), z];
    hornPins.push({
      position: scadLocalPointToThreeWorld(point, part),
      axis: shaftOutDir,
      holeRadiusMm: diameter / 2,
    });
  };
  if (hornStyle === 'u_bracket') {
    const spanZ = hornZ + Math.max(24, bh * 0.72);
    for (const sx of [-1, 0, 1]) {
      pin(0, sx * Math.max(7, hornRadius * 0.45), spanZ, sx === 0 ? 3.2 : 3.1);
    }
  } else if (hornStyle === 'disc') {
    const count = Math.min(2, hornHoles);
    for (const deg of [0, 90, 180, 270]) {
      for (let k = 1; k <= count; k++) pin(deg, hubR + k * (hornRadius - hubR - 2.2) / count);
      pin(deg + 45, hornRadius - 3.2);
    }
  } else {
    for (const deg of hornStyle === 'single' ? [0] : [0, 90, 180, 270]) {
      const short = deg === 90 || deg === 270;
      const count = short ? Math.max(1, hornHoles - 1) : hornHoles;
      for (let k = 1; k <= count; k++) pin(deg, hubR + 0.8 + k * step * (short ? 0.82 : 1));
    }
  }

  const presetLabel = isCyc70
    ? 'CYC70 Ø70mm 225:1 同轴双摆线关节模组'
    : isCyc52
      ? 'CYC52 Ø52mm 150:1 同轴摆线关节模组'
      : isSts3215
        ? 'STS3215 30kg·cm 串口总线舵机'
        : isSg90
          ? 'SG90 9g微型舵机'
          : isDs3218
            ? 'DS3218 20kg双轴云台舵机'
            : isMg995 ? 'MG995 金属齿轮舵机' : 'MG996R 标准金属舵机';
  const defaultStallKgCm = isCyc70 ? 65.0 : isCyc52 ? 42.0 : isSts3215 ? 30.0 : isSg90 ? 1.8 : isDs3218 ? 20.0 : isMg995 ? 10.0 : 11.0;
  const defaultSlewDegS = isCyc70 ? 320 : isCyc52 ? 360 : isSts3215 ? 360 : isSg90 ? 500 : isDs3218 ? 380 : isMg995 ? 375 : 420;

  return {
    placementId: part.id,
    actuatorKind: 'servo',
    presetLabel,
    pivotWorld,
    axisWorld,
    shaftSegments,
    hornPins,
    hornTopCenter,
    hornTopNormal: shaftOutDir,
    hornRadiusMm: hornRadius,
    statorCenterWorld: scadLocalPointToThreeWorld([0, 0, 0], part),
    statorHalfSizeMm: new THREE.Vector3(bw / 2, bh / 2, bd / 2),
    defaultConfig: createDefaultServoConfig({
      stallTorqueKgCm: defaultStallKgCm,
      slewRateDegS: defaultSlewDegS,
      minDeg: 0,
      maxDeg: 180,
      targetDeg: 90,
    }),
  };
}
