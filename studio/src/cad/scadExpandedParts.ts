import type { ScadPartFile } from './scadLibrary';
import { SAND3D_SCAD_PARTS } from './sand3dScadParts';
import { POLYFORK_SCAD_STUBS, ensurePolyforkFullSources } from './polyforkScadStubs';
import { ROBOTICS_EXPANSION_SCAD_PARTS } from './roboticsExpansionScadParts';

export { SAND3D_SCAD_PARTS, POLYFORK_SCAD_STUBS, ensurePolyforkFullSources, ROBOTICS_EXPANSION_SCAD_PARTS };

/**
 * Curated robotics, ESP32 hardware, actuator (40mm Servo / SG90 / NEMA17 / TT),
 * sensor bezel, transmission, and boolean cutout OpenSCAD modules.
 */
export const EXPANDED_SCAD_PARTS: ScadPartFile[] = [
  // =========================================================================
  // 1. ESP32 主控板实物参考、顶盖与多型号机壳 (category: 'mcu')
  // =========================================================================
  {
    file: 'esp32_devkit_board.scad',
    label: 'ESP32 开发板体',
    icon: 'cpu',
    category: 'mcu',
    dimsHint: '55×28×13 mm',
    summary: '1:1 ESP32-DevKitC 30/38Pin 实物参考件（含 WROOM 金属屏蔽罩、Type-C 口与排针，用于校核机壳空间）',
    source: `// ESP32-DevKitC V1 1:1 装配干涉校核模型 (单位: mm)
module esp32_devkit_board(pcb_l=55, pcb_w=28, pcb_t=1.6, show_pins=1) {
  union() {
    // PCB 基板
    cube([pcb_l, pcb_w, pcb_t], center=true);
    // ESP32-WROOM 模组金属屏蔽罩 + PCB 板载天线
    translate([-10, 0, pcb_t / 2 + 1.6])
      cube([18, 18, 3.2], center=true);
    translate([-22.5, 0, pcb_t / 2 + 0.5])
      cube([7, 18, 1.0], center=true);
    // 右侧 USB Type-C 接口座
    translate([pcb_l / 2 - 3.5, 0, pcb_t / 2 + 1.6])
      cube([7.4, 9.0, 3.2], center=true);
    // EN / BOOT 微动按键
    for (sy = [-1, 1]) {
      translate([pcb_l / 2 - 4.5, sy * 9.5, pcb_t / 2 + 1.2])
        cube([4.2, 3.2, 2.4], center=true);
    }
    // 两侧 2.54mm 排针塑胶底座
    if (show_pins > 0) {
      for (sy = [-1, 1]) {
        translate([1.5, sy * (pcb_w / 2 - 1.6), -pcb_t / 2 - 4.2])
          cube([38.1, 2.5, 8.5], center=true);
      }
    }
  }
}
`,
  },
  {
    file: 'esp32_snap_lid.scad',
    label: 'ESP32 卡扣上盖',
    icon: 'cpu',
    category: 'mcu',
    dimsHint: '58×34×5 mm',
    summary: '配套 ESP32 外壳的卡扣式散热顶盖，内置散热风道槽与 EN/BOOT 按键开孔',
    source: `// ESP32 底壳配套卡扣散热顶盖
module esp32_snap_lid(w=58, d=34, lid_t=2.4, lip_h=2.4, wall=2.2, vent_n=5) {
  inner_w = max(8, w - wall * 2 - 0.5);
  inner_d = max(8, d - wall * 2 - 0.5);
  difference() {
    union() {
      // 顶盖面板
      translate([0, 0, lid_t / 2])
        cube([w, d, lid_t], center=true);
      // 下沉止口框
      translate([0, 0, -lip_h / 2])
        difference() {
          cube([inner_w, inner_d, lip_h], center=true);
          cube([max(4, inner_w - 3.2), max(4, inner_d - 3.2), lip_h + 2], center=true);
        }
    }
    // 中部散热格栅槽
    for (i = [0 : max(0, vent_n - 1)]) {
      vx = (i - (vent_n - 1) / 2) * 5.2 - 3;
      translate([vx, 0, 0])
        cube([2.2, d * 0.56, lid_t + lip_h + 4], center=true);
    }
    // 右侧 BOOT / EN 按键开孔
    for (sy = [-1, 1]) {
      translate([w / 2 - 8.5, sy * 9.5, 0])
        cylinder(h=lid_t + lip_h + 4, r=2.2, center=true, $fn=24);
    }
  }
}
`,
  },
  {
    file: 'esp32_s3_case.scad',
    label: 'ESP32-S3 双口壳',
    icon: 'cpu',
    category: 'mcu',
    dimsHint: '66×34×16 mm',
    summary: '适配 ESP32-S3-DevKitC-1 的加长机壳，预留 UART + OTG 双 Type-C 接口开窗与 RGB 灯观察孔',
    source: `// ESP32-S3-DevKitC-1 双 Type-C 接口参数化保护壳
module esp32_s3_case(w=66, d=34, h=16, wall=2.2, usb_pitch=11, usb_w=9.8) {
  difference() {
    cube([w, d, h], center=true);
    translate([0, 0, wall])
      cube([max(6, w - wall * 2), max(6, d - wall * 2), h], center=true);
    // 右侧双 Type-C 口开窗 (OTG + UART)
    for (sy = [-1, 1]) {
      translate([w / 2, sy * (usb_pitch / 2), 1.5])
        cube([wall * 3, usb_w, 4.6], center=true);
    }
  }
  // 四角 M2.5 支撑铜柱位
  for (sx = [-1, 1], sy = [-1, 1]) {
    translate([sx * (w / 2 - wall - 3.2), sy * (d / 2 - wall - 3.0), -h / 2 + 2.5])
      difference() {
        cylinder(h=5, r=2.6, center=true, $fn=24);
        cylinder(h=6, r=1.1, center=true, $fn=18);
      }
  }
}
`,
  },
  {
    file: 'esp32_c3_mini_case.scad',
    label: 'ESP32-C3 迷你壳',
    icon: 'cpu',
    category: 'mcu',
    dimsHint: '29×24×12 mm',
    summary: '适配 ESP32-C3 SuperMini / XIAO 超紧凑穿戴物联网节点圆角盒',
    source: `// ESP32-C3 SuperMini 迷你传感器节点外壳
module esp32_c3_mini_case(w=29, d=24, h=12, wall=1.8, r=2.5) {
  difference() {
    hull() {
      for (sx = [-1, 1], sy = [-1, 1])
        translate([sx * (w / 2 - r), sy * (d / 2 - r), 0])
          cylinder(h=h, r=r, center=true, $fn=28);
    }
    translate([0, 0, wall])
      cube([max(4, w - wall * 2), max(4, d - wall * 2), h], center=true);
    // Type-C 开槽
    translate([w / 2, 0, 1.2])
      cube([wall * 3, 9.6, 4.2], center=true);
  }
}
`,
  },
  {
    file: 'esp32_cam_box.scad',
    label: 'ESP32-CAM 视觉盒',
    icon: 'cpu',
    category: 'mcu',
    dimsHint: '46×34×18 mm',
    summary: '适配 ESP32-CAM + OV2640 摄像头外壳，带 Ø8.6mm 镜头窗、TF 卡侧槽与两侧云台固定耳',
    source: `// ESP32-CAM 视觉识别摄像头云台盒
module esp32_cam_box(w=46, d=34, h=18, wall=2.2, lens_r=4.4, ear_hole=3.2) {
  difference() {
    union() {
      cube([w, d, h], center=true);
      // 两侧云台旋转连接耳
      for (sy = [-1, 1]) {
        translate([0, sy * (d / 2 + 3.5), -2])
          cube([12, 7, 4], center=true);
      }
    }
    // 内腔（底部开口方便装入排针）
    translate([0, 0, -wall])
      cube([w - wall * 2, d - wall * 2, h], center=true);
    // 顶部 OV2640 摄像头圆孔与补光灯窗
    translate([-6, 0, h / 2])
      cylinder(h=wall * 3, r=lens_r, center=true, $fn=36);
    translate([10, 8, h / 2])
      cube([5, 5, wall * 3], center=true);
    // 左侧 MicroSD (TF) 卡插槽
    translate([-w / 2, 0, 1])
      cube([wall * 3, 16, 3.2], center=true);
    // 云台耳螺丝孔
    for (sy = [-1, 1]) {
      translate([0, sy * (d / 2 + 4.0), -2])
        cylinder(h=10, r=ear_hole / 2, center=true, $fn=24);
    }
  }
}
`,
  },
  {
    file: 'breadboard_tray.scad',
    label: '开发板面包板托盘',
    icon: 'plate',
    category: 'mcu',
    dimsHint: '90×62×7 mm',
    summary: '容纳 400 孔半尺寸实验面包板的桌面防滑固定底座，四周带 M3 扩展安装耳',
    source: `// 400孔实验面包板 (83×55mm) 桌面原型固定底座
module breadboard_tray(bb_w=83.6, bb_d=55.6, rim=3.0, base_t=2.4, wall_h=4.6) {
  total_w = bb_w + rim * 2;
  total_d = bb_d + rim * 2;
  total_h = base_t + wall_h;
  difference() {
    cube([total_w, total_d, total_h], center=true);
    translate([0, 0, base_t / 2 + 0.5])
      cube([bb_w, bb_d, wall_h + 1.2], center=true);
    // 两侧手指取放缺口
    for (sy = [-1, 1]) {
      translate([0, sy * (total_d / 2), base_t])
        cube([22, rim * 3, wall_h + 2], center=true);
    }
  }
}
`,
  },

  // =========================================================================
  // 2. 舵机与电机库：标准金属齿轮舵机及 SG90 / NEMA17 / TT (category: 'actuator')
  // =========================================================================
  {
    file: 'std_servo.scad',
    label: '标准金属舵机',
    icon: 'servo',
    category: 'actuator',
    dimsHint: '54.5×19.7×43 mm',
    summary: '1:1 标准 40.7×19.7mm 大扭矩金属齿轮舵机模型（含双耳安装翼、偏置铜齿轴与可调转角 25T 十字舵盘）',
    source: `// 标准 40.7×19.7mm 金属齿轮舵机 1:1 尺寸模型
// 机身 40.7×19.7×37.5mm，安装耳总长 54.5mm，四孔距 49.5×10mm
use <lib/servos_motors.scad>

module std_servo(horn_angle=0, show_horn=1) {
  std_servo_body(horn_angle=horn_angle, show_horn=show_horn);
}
`,
  },
  {
    file: 'std_servo_mount.scad',
    label: '标准舵机底座',
    icon: 'servo',
    category: 'actuator',
    dimsHint: '60×28×22 mm',
    summary: '底盘/云台专用 40mm 标准舵机卧式固定座（41.4×20.3mm 精密机槽 + 4×M4 柱孔 + 出线保护槽）',
    source: `// 标准 40mm 舵机高强度固定安装底座
module std_servo_mount(w=60, d=28, h=22, pocket_w=41.4, pocket_d=20.3, hole_d=4.0) {
  difference() {
    union() {
      cube([w, d, h], center=true);
      // 底部外扩安装法兰边
      translate([0, 0, -h / 2 + 2])
        cube([w + 14, d, 4], center=true);
    }
    // 标准舵机机身嵌入仓
    translate([0, 0, 2])
      cube([pocket_w, pocket_d, h + 2], center=true);
    // 左侧舵机扁线过线槽
    translate([-w / 2, 0, 0])
      cube([20, 6.5, h + 4], center=true);
    // 上表面 4×M4 舵机耳固定孔 (孔距 49.5 × 10mm)
    for (sx = [-1, 1], sy = [-1, 1]) {
      translate([sx * 24.75, sy * 5.0, h / 2 - 7])
        cylinder(h=16, r=1.8, center=true, $fn=24);
    }
    // 底部与车体固定螺丝孔
    for (sx = [-1, 1]) {
      translate([sx * (w / 2 + 3.5), 0, -h / 2 + 2])
        cylinder(h=10, r=hole_d / 2, center=true, $fn=24);
    }
  }
}
`,
  },
  {
    file: 'servo_u_bracket.scad',
    label: '舵机 U型云台架',
    icon: 'servo',
    category: 'actuator',
    dimsHint: '58×25×46 mm',
    summary: '二自由度云台专用标准舵机 U 型摆架（适配 25T 圆舵盘四孔与对侧支撑轴孔）',
    source: `// 二自由度云台 U 型摆动支架
module servo_u_bracket(span=56, side_w=25, side_h=46, t=3.2, horn_pcd=14, shaft_hole=8.2) {
  outer_w = span + t * 2;
  difference() {
    // U 型主体框架
    cube([outer_w, side_w, side_h], center=true);
    // 掏空内侧旋转跨距空间
    translate([0, 0, t])
      cube([span, side_w + 4, side_h], center=true);
    // 左右同轴旋转中心孔 (舵盘轴端 + 从动轴承端)
    translate([0, 0, side_h / 2 - 12])
      rotate([0, 90, 0])
        cylinder(h=outer_w + 6, r=shaft_hole / 2, center=true, $fn=32);
    // 右侧 25T 圆舵盘 4×M2 传动连接孔阵
    for (a = [45, 135, 225, 315]) {
      translate([outer_w / 2 - t / 2, 0, side_h / 2 - 12])
        rotate([a, 0, 0])
          translate([0, horn_pcd / 2, 0])
            rotate([0, 90, 0])
              cylinder(h=t + 4, r=1.15, center=true, $fn=20);
    }
    // 底部连接下一级舵机座的 4×M3 安装孔
    for (sx = [-1, 1], sy = [-1, 1]) {
      translate([sx * 14, sy * 7, -side_h / 2 + t / 2])
        cylinder(h=t + 4, r=1.65, center=true, $fn=22);
    }
  }
}
`,
  },
  {
    file: 'servo_horn_25t.scad',
    label: '25T 金属舵盘',
    icon: 'servo',
    category: 'actuator',
    dimsHint: '42×20×5.5 mm',
    summary: '标准 25T 圆盘加厚铝合金连杆舵盘（可调拨杆长、轴套高度与连杆孔距）',
    source: `// 通用 25T 连杆加强舵盘
module servo_horn_25t(lever_len=32, disc_r=10, tip_r=5.5, t=3.2, spline_d=6.0) {
  difference() {
    union() {
      // 圆盘法兰与连杆拨杆
      hull() {
        cylinder(h=t, r=disc_r, center=true, $fn=36);
        translate([lever_len, 0, 0])
          cylinder(h=t, r=tip_r, center=true, $fn=28);
      }
      // 25T 花键增高轴毂
      translate([0, 0, -1.2])
        cylinder(h=t + 2.4, r=5.5, center=true, $fn=32);
    }
    // 中心 25T 花键孔与 M3 锁紧沉孔
    cylinder(h=12, r=spline_d / 2, center=true, $fn=25);
    // 多档连杆调节孔
    for (px = [14, 20, 26, lever_len]) {
      if (px <= lever_len) {
        translate([px, 0, 0])
          cylinder(h=t + 4, r=1.55, center=true, $fn=20);
      }
    }
  }
}
`,
  },
  {
    file: 'mg996_base_pedestal.scad',
    label: 'MG996R 回转底座',
    icon: 'servo',
    category: 'actuator',
    dimsHint: '108×108×34 mm',
    summary: 'MG996R 四自由度机械臂 J1 腰部回转法兰底座（含四耳台面安装孔、推力轴承滚道与竖装 MG996R 舵机内舱）',
    source: `// MG996R 四自由度机械臂 J1 腰部回转法兰底座
module mg996_base_pedestal(base_r=46, h=34, servo_w=41.4, servo_d=20.4, wall=3.6) {
  flange_r = base_r + 8;
  difference() {
    union() {
      // 台面固定圆盘大法兰 + 四向凸耳
      translate([0, 0, -h / 2 + 2.5]) {
        cylinder(h=5, r=flange_r, center=true, $fn=56);
        for (a = [0, 90, 180, 270]) {
          rotate([0, 0, a])
            hull() {
              cylinder(h=5, r=12, center=true, $fn=28);
              translate([flange_r + 3, 0, 0])
                cylinder(h=5, r=8, center=true, $fn=24);
            }
        }
      }
      // 主体加强圆台塔身
      cylinder(h=h, r1=base_r, r2=max(24, base_r - 3), center=true, $fn=56);
    }
    // 中心 MG996R 舵机竖装嵌入式机舱 + 双侧安装耳沉槽
    translate([0, 0, 3])
      cube([servo_w, servo_d, h], center=true);
    translate([0, 0, h / 2 - 4])
      cube([servo_w + 14.5, servo_d + 0.8, 9], center=true);
    // 顶部推力滚珠定位环槽
    translate([0, 0, h / 2])
      difference() {
        cylinder(h=3.2, r=max(20, base_r - 6), center=true, $fn=48);
        cylinder(h=4.0, r=max(16, base_r - 10), center=true, $fn=48);
      }
    // 4×M4 舵机耳锁紧柱孔 (49.5 × 10mm 标准孔距)
    for (sx = [-1, 1], sy = [-1, 1]) {
      translate([sx * 24.75, sy * 5.0, h / 2 - 11])
        cylinder(h=16, r=1.85, center=true, $fn=22);
    }
    // 后侧舵机三芯线束穿线隧道
    translate([-base_r * 0.65, 0, -h / 2 + 8])
      cube([base_r, 9, 8], center=true);
    // 台面四向 M4 压板安装通孔
    for (a = [0, 90, 180, 270]) {
      rotate([0, 0, a])
        translate([flange_r + 2.5, 0, -h / 2 + 2.5])
          cylinder(h=10, r=2.2, center=true, $fn=24);
    }
  }
}
`,
  },
  {
    file: 'mg996_arm_link.scad',
    label: 'MG996R 镂空臂杆',
    icon: 'bracket',
    category: 'struct',
    dimsHint: '122×26×6.5 mm',
    summary: '四自由度机械臂轻量化桁架大臂/小臂连杆（双端圆弧轴毂、25T 圆舵盘 4×M2 孔阵与减重镂空窗）',
    source: `// MG996R 机械臂轻量化镂空大臂/小臂桁架连杆 (双端孔心距 span)
module mg996_arm_link(span=96, w=26, t=6.5, cutout_n=3, horn_pcd=14) {
  r_end = max(8, w / 2);
  safe_span = max(36, span);
  difference() {
    union() {
      // 主连杆包络板体 (以中点为原点: -safe_span/2 .. +safe_span/2)
      hull() {
        translate([-safe_span / 2, 0, 0])
          cylinder(h=t, r=r_end, center=true, $fn=36);
        translate([safe_span / 2, 0, 0])
          cylinder(h=t, r=r_end * 0.88, center=true, $fn=36);
      }
      // 双端舵盘贴合加厚凸台
      translate([-safe_span / 2, 0, t * 0.12])
        cylinder(h=t * 1.24, r=r_end * 0.82, center=true, $fn=36);
      translate([safe_span / 2, 0, t * 0.12])
        cylinder(h=t * 1.24, r=r_end * 0.74, center=true, $fn=36);
    }
    // 近端 (J2/J3 主动端): Ø8.2mm 舵盘中心止口 + 25T 圆舵盘 4×M2 锁紧孔
    translate([-safe_span / 2, 0, 0]) {
      cylinder(h=t * 2 + 4, r=4.1, center=true, $fn=28);
      for (a = [45, 135, 225, 315]) {
        rotate([0, 0, a])
          translate([horn_pcd / 2, 0, 0])
            cylinder(h=t * 2 + 4, r=1.15, center=true, $fn=18);
      }
    }
    // 远端 (下一关节安装端): Ø8.2mm 轴孔 + 4×M2.5 法兰孔
    translate([safe_span / 2, 0, 0]) {
      cylinder(h=t * 2 + 4, r=4.1, center=true, $fn=28);
      for (a = [0, 90, 180, 270]) {
        rotate([0, 0, a])
          translate([horn_pcd / 2, 0, 0])
            cylinder(h=t * 2 + 4, r=1.35, center=true, $fn=18);
      }
    }
    // 中段腹板胶囊减重镂空槽
    n_slots = max(1, min(6, round(cutout_n)));
    usable = safe_span - r_end * 2.5;
    if (usable > 16) {
      slot_pitch = usable / n_slots;
      slot_l = max(4, slot_pitch * 0.52);
      slot_r = max(2.2, w * 0.24);
      for (i = [0 : n_slots - 1]) {
        cx = -usable / 2 + slot_pitch * (i + 0.5);
        hull() {
          translate([cx - slot_l / 2 + slot_r, 0, 0])
            cylinder(h=t + 4, r=slot_r, center=true, $fn=24);
          translate([cx + slot_l / 2 - slot_r, 0, 0])
            cylinder(h=t + 4, r=slot_r, center=true, $fn=24);
        }
      }
    }
  }
}
`,
  },
  {
    file: 'mg996_parallel_gripper.scad',
    label: 'MG996R 平行夹爪',
    icon: 'servo',
    category: 'actuator',
    dimsHint: '78×64×24 mm',
    summary: '四自由度机械臂 J4 末端齿轮同步平行机械夹爪（含腕部法兰、同步驱动桥与 V 型防滑夹持指，可调开口 jaw_gap）',
    source: `// MG996R / 标准机械臂末端齿轮同步平行双指夹爪
module mg996_parallel_gripper(jaw_gap=26, jaw_len=42, palm_w=54, t=5.0) {
  open_half = max(3, min(32, jaw_gap / 2));
  safe_palm = max(38, palm_w);
  safe_len = max(24, jaw_len);
  difference() {
    union() {
      // 后部手腕连接法兰块
      translate([-22, 0, 0])
        cube([16, 30, t * 3.2], center=true);
      // 夹爪掌部横梁基座 + 双齿轮轴台
      cube([22, safe_palm, t * 1.8], center=true);
      for (sy = [-1, 1]) {
        translate([2, sy * 12, t * 0.6])
          cylinder(h=t * 2.2, r=9.5, center=true, $fn=28);
      }
      // 左右平行夹持手指 + 内侧防滑夹持垫块
      for (sy = [-1, 1]) {
        translate([11 + safe_len / 2, sy * (open_half + 4.5), 0]) {
          cube([safe_len, 9, t * 2.2], center=true);
          // 指尖内侧防滑凸台
          translate([safe_len / 2 - 7, -sy * 3.2, 0])
            cube([14, 4.5, t * 2.4], center=true);
        }
        // 平行四连杆副连杆臂
        hull() {
          translate([4, sy * 12, 0])
            cylinder(h=t * 1.4, r=5, center=true, $fn=22);
          translate([14, sy * (open_half + 4.5), 0])
            cylinder(h=t * 1.4, r=4.5, center=true, $fn=22);
        }
      }
    }
    // 腕部法兰减重与 M3 安装孔阵
    for (sy = [-1, 1], sz = [-1, 1]) {
      translate([-22, sy * 9, sz * 4.5])
        rotate([0, 90, 0])
          cylinder(h=22, r=1.65, center=true, $fn=20);
    }
    // 驱动齿轮中心轴孔与舵机主轴孔
    for (sy = [-1, 1]) {
      translate([2, sy * 12, 0])
        cylinder(h=t * 4, r=2.1, center=true, $fn=22);
    }
    // 指尖 V 型圆柱抓取凹槽（便于稳固夹持圆柱工件）
    for (sy = [-1, 1]) {
      translate([11 + safe_len - 7, sy * (open_half + 0.8), 0])
        cylinder(h=t * 3 + 2, r=2.2, center=true, $fn=18);
    }
  }
}
`,
  },
  {
    file: 'sg90_servo.scad',
    label: 'SG90 微型舵机',
    icon: 'servo',
    category: 'actuator',
    dimsHint: '32.2×12.2×28 mm',
    summary: '1:1 SG90 9g 微型舵机参考模型（含双侧安装翼与可调转角单摆杆，用于轻型云台与拨杆机构校核）',
    source: `// SG90 9g 微型舵机 1:1 参考模型
use <lib/servos_motors.scad>

module sg90_servo(horn_angle=0) {
  sg90_body(horn_angle=horn_angle);
}
`,
  },
  {
    file: 'pan_tilt_turret.scad',
    label: '二自由度云台座',
    icon: 'servo',
    category: 'actuator',
    dimsHint: '56×56×26 mm',
    summary: '水平旋转 (Pan) 云台圆形底座，默认内嵌 40mm 标准舵机竖装卡槽（调小参数亦可适配 SG90）',
    source: `// 机器人视觉/雷达二自由度旋转云台底座
module pan_tilt_turret(base_r=28, h=26, servo_w=41.3, servo_d=20.2, wall=3.5) {
  difference() {
    union() {
      // 底部圆形安装法兰盘
      translate([0, 0, -h / 2 + 2])
        cylinder(h=4, r=base_r + 6, center=true, $fn=48);
      // 圆柱塔身
      cylinder(h=h, r=base_r, center=true, $fn=48);
    }
    // 中心舵机槽位
    translate([0, 0, 2])
      cube([servo_w, servo_d, h + 2], center=true);
    // 底部出线孔
    translate([-base_r, 0, -h / 2 + 5])
      cube([12, 8, 8], center=true);
    // 法兰盘四周 4×M3 固定孔
    for (a = [45, 135, 225, 315]) {
      rotate([0, 0, a])
        translate([base_r + 2.5, 0, -h / 2 + 2])
          cylinder(h=8, r=1.65, center=true, $fn=22);
    }
  }
}
`,
  },
  {
    file: 'nema17_bracket.scad',
    label: 'NEMA17 步进电机座',
    icon: 'servo',
    category: 'actuator',
    dimsHint: '50×46×48 mm',
    summary: '标准 42 步进电机 (NEMA17) L 型双侧三角加强筋安装支架，含 31×31mm 四孔与 Ø23mm 止口圆孔',
    source: `// NEMA17 (42步进电机) 高刚性 L 型双筋安装支架
module nema17_bracket(w=50, d=46, h=48, t=4, pitch=31, boss_r=11.5) {
  difference() {
    union() {
      // 底板
      translate([0, 0, -h / 2 + t / 2])
        cube([w, d, t], center=true);
      // 电机前立板
      translate([0, -d / 2 + t / 2, 0])
        cube([w, t, h], center=true);
      // 左右两侧三角加强肋板
      for (sx = [-1, 1]) {
        translate([sx * (w / 2 - t / 2), 0, 0])
          hull() {
            translate([0, -d / 2 + t / 2, h / 2 - 4]) cube([t, t, 8], center=true);
            translate([0, d / 2 - 4, -h / 2 + t / 2]) cube([t, 8, t], center=true);
          }
      }
    }
    // 42 步进电机中心圆止口与 31×31mm 四角 M3 孔
    translate([0, -d / 2 + t / 2, 3])
      rotate([90, 0, 0]) {
        cylinder(h=t + 6, r=boss_r, center=true, $fn=40);
        for (sx = [-1, 1], sy = [-1, 1]) {
          translate([sx * (pitch / 2), sy * (pitch / 2), 0])
            cylinder(h=t + 6, r=1.7, center=true, $fn=24);
        }
      }
    // 底座固定长圆调节孔
    for (sx = [-1, 1]) {
      translate([sx * 14, 6, -h / 2 + t / 2])
        hull() {
          translate([0, -4, 0]) cylinder(h=t + 4, r=1.75, center=true, $fn=20);
          translate([0, 4, 0]) cylinder(h=t + 4, r=1.75, center=true, $fn=20);
        }
    }
  }
}
`,
  },
  {
    file: 'tt_motor_mount.scad',
    label: 'TT 减速电机夹座',
    icon: 'servo',
    category: 'actuator',
    dimsHint: '28×24×26 mm',
    summary: '智能小车黄色双轴 TT 直流减速电机 (18.8×22.5mm 截面) 抱夹固定架，含 M3 横穿锁紧孔',
    source: `// 智能小车 TT 直流减速电机安装抱夹座
module tt_motor_mount(l=28, motor_w=19.2, motor_h=22.8, wall=3.2) {
  total_w = motor_w + wall * 2;
  total_h = motor_h + 3.5;
  difference() {
    cube([l, total_w, total_h], center=true);
    // TT 电机机身卡槽
    translate([0, 0, 2.0])
      cube([l + 2, motor_w, motor_h + 1], center=true);
    // 横穿 TT 电机双安装孔 (间距 17.5mm 高度方向或水平锁紧孔)
    translate([0, 0, 2.0])
      rotate([90, 0, 0])
        cylinder(h=total_w + 4, r=1.65, center=true, $fn=24);
    // 底部与小车底盘连接螺丝孔
    for (sx = [-1, 1]) {
      translate([sx * 8, 0, -total_h / 2 + 2])
        cylinder(h=8, r=1.65, center=true, $fn=22);
    }
  }
}
`,
  },

  // =========================================================================
  // 3. 传感器与显示屏结构件 (category: 'sensor')
  // =========================================================================
  {
    file: 'hcsr04_sensor.scad',
    label: 'HC-SR04 超声波体',
    icon: 'sensor',
    category: 'sensor',
    dimsHint: '45×20×15 mm',
    summary: '1:1 HC-SR04 超声波测距模块实物参考模型（45×20mm PCB + 26mm 中心距双金属收发探头）',
    source: `// HC-SR04 超声波测距传感器 1:1 装配参考模型
module hcsr04_sensor(w=45, h_pcb=20, eye_r=8.0, eye_l=12, pitch=26) {
  union() {
    cube([w, 1.6, h_pcb], center=true);
    for (sx = [-1, 1]) {
      translate([sx * (pitch / 2), -eye_l / 2 - 0.8, 0])
        rotate([90, 0, 0])
          difference() {
            cylinder(h=eye_l, r=eye_r, center=true, $fn=36);
            translate([0, 0, -2])
              cylinder(h=eye_l, r=eye_r - 1.2, center=true, $fn=32);
          }
    }
  }
}
`,
  },
  {
    file: 'oled096_mount.scad',
    label: '0.96寸 OLED 斜座',
    icon: 'sensor',
    category: 'sensor',
    dimsHint: '34×26×26 mm',
    summary: 'SSD1306 0.96寸 I2C OLED (27.5×27.8mm) 45° 桌面倾斜仪表支架，含视窗与背走线孔',
    source: `// 0.96寸 SSD1306 OLED 桌面 45° 可视角度仪表座
module oled096_mount(w=34, d=26, h=26, view_w=24.5, view_h=14.5) {
  difference() {
    // 楔形棱台主体
    hull() {
      translate([0, 0, -h / 2 + 1.5]) cube([w, d, 3], center=true);
      translate([0, d / 2 - 3, h / 2 - 1.5]) cube([w, 6, 3], center=true);
    }
    // 内部掏空减重与走线腔
    translate([0, 2, -2])
      cube([w - 6, d - 6, h - 4], center=true);
    // 前斜面 OLED 显示视窗挖孔
    translate([0, -3, 1])
      rotate([42, 0, 0])
        cube([view_w, 14, view_h], center=true);
  }
}
`,
  },
  {
    file: 'lcd1602_bezel.scad',
    label: 'LCD1602 液晶前框',
    icon: 'sensor',
    category: 'sensor',
    dimsHint: '86×42×9 mm',
    summary: '1602 字符液晶屏 (80×36mm PCB) 面板嵌入式装饰护框，带 72×25mm 视窗与四角 M3 定位柱',
    source: `// LCD1602 字符液晶面板嵌入式装饰前框
module lcd1602_bezel(w=86, d=42, t=3.2, pillar_h=6, win_w=72, win_d=25) {
  union() {
    difference() {
      translate([0, 0, pillar_h / 2])
        cube([w, d, t], center=true);
      translate([0, 0, pillar_h / 2])
        cube([win_w, win_d, t + 4], center=true);
    }
    // 四角 PCB 固定空心柱 (LCD1602 标准孔距 75 × 31mm)
    for (sx = [-1, 1], sy = [-1, 1]) {
      translate([sx * 37.5, sy * 15.5, -t / 2])
        difference() {
          cylinder(h=pillar_h, r=3.0, center=true, $fn=24);
          cylinder(h=pillar_h + 2, r=1.4, center=true, $fn=18);
        }
    }
  }
}
`,
  },
  {
    file: 'ili9341_console.scad',
    label: '2.8寸彩屏控制台',
    icon: 'sensor',
    category: 'sensor',
    dimsHint: '90×56×32 mm',
    summary: 'ILI9341 2.4/2.8寸 SPI 彩屏 (86×50mm) 倾斜式 HMI 人机交互控制台面壳',
    source: `// 2.8寸 ILI9341 SPI TFT 彩屏倾斜桌面控制台壳体
module ili9341_console(w=92, d=58, h_back=32, h_front=14, wall=2.6, win_w=60, win_d=44) {
  h_max = max(h_back, h_front);
  difference() {
    hull() {
      translate([0, -d / 2 + 3, -h_max / 2 + h_front / 2]) cube([w, 6, h_front], center=true);
      translate([0, d / 2 - 3, -h_max / 2 + h_back / 2]) cube([w, 6, h_back], center=true);
    }
    translate([0, 0, -wall])
      hull() {
        translate([0, -d / 2 + 3 + wall, -h_max / 2 + h_front / 2])
          cube([w - wall * 2, 4, h_front], center=true);
        translate([0, d / 2 - 3 - wall, -h_max / 2 + h_back / 2])
          cube([w - wall * 2, 4, h_back], center=true);
      }
    // 屏幕可视窗口
    translate([0, 0, 4])
      rotate([-18, 0, 0])
        cube([win_w, win_d, 16], center=true);
  }
}
`,
  },
  {
    file: 'dht22_louver_case.scad',
    label: 'DHT22 百叶防尘盒',
    icon: 'sensor',
    category: 'sensor',
    dimsHint: '32×20×44 mm',
    summary: 'DHT22 温湿度传感器壁挂式透气防尘盒，三面斜向通风百叶槽 + 顶部挂耳螺丝孔',
    source: `// DHT22 温湿度传感器壁挂百叶透气盒
module dht22_louver_case(w=32, d=20, h=44, wall=2.0, slots=6) {
  difference() {
    union() {
      cube([w, d, h], center=true);
      // 顶部壁挂安装耳
      translate([0, d / 2 - 1.2, h / 2 + 4])
        cube([14, 2.4, 9], center=true);
    }
    // 内腔（底部留杜邦线出口）
    translate([0, 0, -wall])
      cube([w - wall * 2, d - wall * 2, h], center=true);
    // 前面板与两侧透气格栅槽
    for (i = [0 : max(0, slots - 1)]) {
      sz = (i - (slots - 1) / 2) * 4.6 + 2;
      translate([0, -d / 2, sz])
        cube([w - 10, wall * 3, 2.0], center=true);
      translate([0, 0, sz])
        cube([w + 4, d - 10, 2.0], center=true);
    }
    // 壁挂螺丝孔
    translate([0, d / 2 - 1.2, h / 2 + 4.5])
      rotate([90, 0, 0])
        cylinder(h=8, r=1.8, center=true, $fn=22);
  }
}
`,
  },
  {
    file: 'neopixel_ring_holder.scad',
    label: 'WS2812 16灯环座',
    icon: 'sensor',
    category: 'sensor',
    dimsHint: 'Ø50×8 mm',
    summary: '适配外径 45mm / 内径 31mm 的 WS2812 16-LED 炫彩灯环安装嵌座与出线槽',
    source: `// WS2812 16-LED 圆环 (外径45mm 内径31mm) 固定嵌槽座
module neopixel_ring_holder(outer_r=25, ring_or=22.8, ring_ir=15.2, center_r=12.5, h=8) {
  difference() {
    cylinder(h=h, r=outer_r, center=true, $fn=56);
    // 灯环 PCB 沉槽
    translate([0, 0, 1.8])
      difference() {
        cylinder(h=h, r=ring_or, center=true, $fn=56);
        cylinder(h=h + 2, r=ring_ir, center=true, $fn=48);
      }
    // 中心通孔（可嵌入旋转编码器或超声波单探头）
    cylinder(h=h + 2, r=center_r, center=true, $fn=44);
    // 底部 DIN/5V/GND 穿线孔
    translate([0, -(ring_or + ring_ir) / 2, 0])
      cylinder(h=h + 4, r=2.8, center=true, $fn=20);
  }
}
`,
  },

  // =========================================================================
  // 4. 传动与小车底盘机构件 (category: 'drive' / 'struct' / 'mcu')
  // =========================================================================
  {
    file: 'robot_wheel_65.scad',
    label: '65mm 机器人车轮',
    icon: 'gear',
    category: 'drive',
    dimsHint: 'Ø65×16 mm',
    summary: '智能小车镂空六辐条驱动轮（含外圈防滑齿纹与 TT 电机 5.4×3.7mm 双扁轴孔）',
    source: `// 65mm 智能小车镂空六辐防滑轮胎与 TT 扁轴轮毂
module robot_wheel_65(r=32.5, h=16, hub_r=8, spokes=6, tread_n=24) {
  difference() {
    union() {
      // 外胎圈与中心轴毂
      difference() {
        cylinder(h=h, r=r - 1.2, center=true, $fn=60);
        cylinder(h=h + 2, r=r - 5.5, center=true, $fn=56);
      }
      cylinder(h=h, r=hub_r, center=true, $fn=36);
      // 辐条
      for (i = [0 : max(3, spokes) - 1]) {
        rotate([0, 0, i * (360 / max(3, spokes))])
          cube([(r - 3) * 2, 4.0, h - 4], center=true);
      }
      // 外圈防滑凸齿
      for (t = [0 : max(8, tread_n) - 1]) {
        rotate([0, 0, t * (360 / max(8, tread_n))])
          translate([r - 1.2, 0, 0])
            cube([2.4, 3.2, h], center=true);
      }
    }
    // TT 减速电机标准双扁位轴孔 (5.4 × 3.7mm)
    intersection() {
      cylinder(h=h + 4, r=2.75, center=true, $fn=28);
      cube([6, 3.8, h + 4], center=true);
    }
  }
}
`,
  },
  {
    file: 'caster_riser.scad',
    label: '万向轮垫高座',
    icon: 'foot',
    category: 'struct',
    dimsHint: '38×32×14 mm',
    summary: '小车前牛眼万向轮 / 金属钢珠轮垫高安装块（高度可调以匹配驱动轮离地间隙）',
    source: `// 智能小车前万向轮垫高安装支座
module caster_riser(w=38, d=32, h=14, pitch_x=30, pitch_y=24, hole=3.2) {
  difference() {
    hull() {
      for (sx = [-1, 1], sy = [-1, 1])
        translate([sx * (w / 2 - 4), sy * (d / 2 - 4), 0])
          cylinder(h=h, r=4, center=true, $fn=28);
    }
    // 中心圆形减重孔
    cylinder(h=h + 2, r=min(w, d) * 0.24, center=true, $fn=32);
    // 四角通孔
    for (sx = [-1, 1], sy = [-1, 1]) {
      translate([sx * (pitch_x / 2), sy * (pitch_y / 2), 0])
        cylinder(h=h + 4, r=hole / 2, center=true, $fn=24);
    }
  }
}
`,
  },
  {
    file: 'spur_gear.scad',
    label: '参数化直齿轮',
    icon: 'gear',
    category: 'drive',
    dimsHint: '模数1.5 · 18齿',
    summary: '机械减速与云台传动正齿轮（支持自定义齿数 teeth、模数 mod、齿宽 h 与电机轴孔径）',
    source: `// 参数化模数制机械直齿轮
use <lib/transmission.scad>

module spur_gear(teeth=18, mod=1.5, h=6, bore_d=5) {
  spur_gear_2d_extrude(teeth=teeth, mod=mod, h=h, bore_d=bore_d);
}
`,
  },
  {
    file: 'flange_coupler.scad',
    label: '电机法兰联轴器',
    icon: 'bearing',
    category: 'drive',
    dimsHint: 'Ø22×12 mm',
    summary: '5mm/6mm 步进与直流减速电机输出轴转接圆盘法兰（带 4×M3 均布孔与侧面锁紧顶丝孔）',
    source: `// 电机输出轴圆盘法兰联轴套
use <lib/transmission.scad>

module flange_coupler(shaft_d=5, outer_d=22, flange_h=3, boss_d=12, h=12, hole_pcd=16) {
  motor_flange_hub(
    shaft_d=shaft_d,
    outer_d=outer_d,
    flange_h=flange_h,
    boss_d=boss_d,
    total_h=h,
    hole_pcd=hole_pcd
  );
}
`,
  },
  {
    file: 'battery_18650_box.scad',
    label: '18650 锂电池仓',
    icon: 'rounded-box',
    category: 'mcu',
    dimsHint: '74×42×16 mm',
    summary: '双节 18650 圆柱锂电池 (Ø18.6×66mm) 半圆弧抱紧底座，含正负极弹簧片槽与尼龙扎带孔',
    source: `// 双节 18650 动力锂电池组车载固定仓
module battery_18650_box(cell_l=67, cell_r=9.4, cells=2, wall=2.6, h=16) {
  n = max(1, min(4, cells));
  pitch = cell_r * 2 + 1.6;
  w = cell_l + wall * 2 + 4;
  d = n * pitch + wall * 2;
  difference() {
    cube([w, d, h], center=true);
    for (i = [0 : n - 1]) {
      cy = (i - (n - 1) / 2) * pitch;
      translate([0, cy, 4.5])
        rotate([0, 90, 0])
          cylinder(h=cell_l, r=cell_r, center=true, $fn=36);
      // 两端极耳焊线口
      for (sx = [-1, 1]) {
        translate([sx * (w / 2), cy, 2])
          cube([wall * 3, 6, 8], center=true);
      }
    }
    // 中部扎带穿槽
    translate([0, 0, -h / 2 + 1.8])
      cube([6, d + 4, 2.4], center=true);
  }
}
`,
  },
  {
    file: 'alu_2020_beam.scad',
    label: '2020 欧标铝型材',
    icon: 'tube',
    category: 'struct',
    dimsHint: '20×20×80 mm',
    summary: '欧标 2020 四面 6mm T 型槽铝型材结构梁，可调长度 h 用于搭建龙门架与机架底座',
    source: `// 2020 欧标四面 T 型槽结构铝型材
module alu_2020_beam(size=20, h=80, slot_w=6.2, core_hole=5.0) {
  difference() {
    cube([size, size, h], center=true);
    // 中心 M5 攻丝通孔
    cylinder(h=h + 2, r=core_hole / 2, center=true, $fn=28);
    // 四向 T 型槽口与内腔
    for (a = [0, 90, 180, 270]) {
      rotate([0, 0, a]) {
        translate([size / 2 - 1.5, 0, 0])
          cube([3.4, slot_w, h + 2], center=true);
        translate([size / 2 - 4.0, 0, 0])
          cube([3.2, slot_w + 4.2, h + 2], center=true);
      }
    }
  }
}
`,
  },
  {
    file: 'alu_2020_gusset.scad',
    label: '2020 直角连接件',
    icon: 'bracket',
    category: 'struct',
    dimsHint: '20×20×18 mm',
    summary: '配套 2020 铝型材的 90° 三角斜筋铸铝式角件，双边带 M5 调节沉槽孔',
    source: `// 2020 铝型材 90° 双侧加强筋直角角件
module alu_2020_gusset(leg=20, w=18, t=4, rib_t=2.8, hole=5.2) {
  difference() {
    union() {
      // 底边与立边
      translate([0, 0, -leg / 2 + t / 2]) cube([leg, w, t], center=true);
      translate([-leg / 2 + t / 2, 0, 0]) cube([t, w, leg], center=true);
      // 两侧斜向三角肋板
      for (sy = [-1, 1]) {
        translate([0, sy * (w / 2 - rib_t / 2), 0])
          hull() {
            translate([-leg / 2 + t / 2, 0, leg / 2 - 2]) cube([t, rib_t, 4], center=true);
            translate([leg / 2 - 2, 0, -leg / 2 + t / 2]) cube([4, rib_t, t], center=true);
          }
      }
    }
    // 两侧 M5 紧固孔
    translate([3, 0, -leg / 2 + t / 2])
      cylinder(h=t + 4, r=hole / 2, center=true, $fn=24);
    translate([-leg / 2 + t / 2, 0, 3])
      rotate([0, 90, 0])
        cylinder(h=t + 4, r=hole / 2, center=true, $fn=24);
  }
}
`,
  },

  // =========================================================================
  // 5. 补充紧固与走线结构件 (category: 'struct')
  // =========================================================================
  {
    file: 'heatset_boss_part.scad',
    label: 'M3 热熔螺母柱',
    icon: 'standoff',
    category: 'struct',
    dimsHint: 'Ø7.2×10 mm',
    summary: '3D 打印机壳内壁滚花热熔铜螺母注塑立柱（含底部导角裙边防断裂）',
    source: `// M3 热熔滚花铜螺母嵌入柱
use <lib/fasteners.scad>

module heatset_boss_part(outer_d=7.2, insert_d=4.2, h=10) {
  heatset_insert_boss(outer_d=outer_d, insert_d=insert_d, h=h);
}
`,
  },
  {
    file: 'cable_clip.scad',
    label: '舵机线理线夹',
    icon: 'bracket',
    category: 'struct',
    dimsHint: '22×10×9 mm',
    summary: '舵机三芯扁线 / 杜邦排线 C 型弹性束线卡扣，含单侧 M3 固定安装耳',
    source: `// 舵机线与传感器杜邦线 C 型理线固定夹
module cable_clip(cable_r=3.2, wall=2.0, w=10, hole=3.2) {
  outer_r = cable_r + wall;
  difference() {
    union() {
      // 安装底板翼
      translate([-outer_r - 3, 0, -outer_r + 1.2])
        cube([10, w, 2.4], center=true);
      // C 型抱环主体
      rotate([90, 0, 0])
        cylinder(h=w, r=outer_r, center=true, $fn=32);
    }
    // 线束圆槽与顶部卡入开口
    rotate([90, 0, 0])
      cylinder(h=w + 2, r=cable_r, center=true, $fn=28);
    translate([outer_r * 0.65, 0, outer_r * 0.65])
      cube([cable_r * 1.4, w + 2, cable_r * 1.4], center=true);
    // 螺丝固定孔
    translate([-outer_r - 4.5, 0, -outer_r + 1.2])
      cylinder(h=8, r=hole / 2, center=true, $fn=22);
  }
}
`,
  },

  // =========================================================================
  // 6. 专用布尔差集挖孔模具 (category: 'hole', hole: true)
  // =========================================================================
  {
    file: 'std_servo_panel_hole.scad',
    label: '标准舵机安装挖孔',
    icon: 'slot',
    category: 'hole',
    dimsHint: '54×20.5 mm 挖孔',
    hole: true,
    summary: '一键在底盘或支架上挖出 40mm 标准舵机穿板矩形槽 + 4×M4 螺丝固定孔',
    source: `// 标准舵机面板安装位一键布尔挖孔模具
use <lib/servos_motors.scad>

module std_servo_panel_hole(panel_t=10, clearance=0.4) {
  std_servo_cutout(panel_t=panel_t, clearance=clearance);
}
`,
  },
  {
    file: 'countersunk_m3_hole.scad',
    label: 'M3 沉头螺丝孔',
    icon: 'hole-cylinder',
    category: 'hole',
    dimsHint: 'Ø6.2/3.2×18 mm',
    hole: true,
    summary: '一键挖出 M3 标准 90° 锥形平头沉孔 + 穿心螺杆通孔（调参支持 M2 / M4）',
    source: `// M2 / M3 / M4 沉头螺钉布尔挖孔模
use <lib/fasteners.scad>

module countersunk_m3_hole(bolt_d=3.2, head_d=6.2, head_h=1.8, h=18) {
  m_countersunk_hole(bolt_d=bolt_d, head_d=head_d, head_h=head_h, length=h);
}
`,
  },
  {
    file: 'nut_trap_m3_hole.scad',
    label: 'M3 螺母防转槽',
    icon: 'hole-cylinder',
    category: 'hole',
    dimsHint: '对边5.6×18 mm',
    hole: true,
    summary: '一键在结构件背面挖出防打滑内六角螺母嵌槽 + 螺丝通孔',
    source: `// M3 内六角螺母防转嵌槽布尔挖孔模
use <lib/fasteners.scad>

module nut_trap_m3_hole(flat=5.6, nut_h=2.8, bolt_d=3.2, h=18) {
  m_hex_nut_trap(flat=flat, nut_h=nut_h, bolt_d=bolt_d, length=h);
}
`,
  },
  {
    file: 'usbc_cutout_hole.scad',
    label: 'USB-C 接口挖孔',
    icon: 'slot',
    category: 'hole',
    dimsHint: '9.8×4.0 mm 胶囊口',
    hole: true,
    summary: '一键在机壳侧壁开出标准圆角胶囊型 USB Type-C 数据线插口',
    source: `// 机壳侧壁 USB Type-C 胶囊圆角开口挖孔模
use <lib/esp32_footprints.scad>

module usbc_cutout_hole(depth=10, w=9.8, h=4.0) {
  usbc_capsule_hole(depth=depth, w=w, h=h);
}
`,
  },
  {
    file: 'oled096_cutout_hole.scad',
    label: 'OLED 面板挖孔',
    icon: 'slot',
    category: 'hole',
    dimsHint: '24.5×14.5 mm 视窗',
    hole: true,
    summary: '一键在任意机壳顶盖挖出 0.96寸 SSD1306 显示屏矩形视窗与四角 M2 安装孔',
    source: `// 0.96寸 SSD1306 OLED 面板视窗+四角孔布尔挖孔模
use <lib/esp32_footprints.scad>

module oled096_cutout_hole(depth=8, view_w=24.5, view_h=14.5) {
  oled096_window_hole(depth=depth, view_w=view_w, view_h=view_h);
}
`,
  },
  {
    file: 'vent_grille_hole.scad',
    label: '散热百叶窗挖孔',
    icon: 'slot',
    category: 'hole',
    dimsHint: '5排×24 mm 格栅',
    hole: true,
    summary: '一键在机壳底板或顶盖挖出整齐的多排圆角胶囊散热通风槽',
    source: `// 多排圆角胶囊散热风道格栅布尔挖孔模
use <lib/enclosure_utils.scad>

module vent_grille_hole(rows=5, len=24, slot_w=2.2, pitch=4.4, h=8) {
  louver_vents(rows=rows, len=len, slot_w=slot_w, pitch=pitch, depth=h);
}
`,
  },
  ...ROBOTICS_EXPANSION_SCAD_PARTS,
  ...SAND3D_SCAD_PARTS,
  ...POLYFORK_SCAD_STUBS,
];
