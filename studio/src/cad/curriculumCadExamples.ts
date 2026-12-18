import type { CadExampleTemplate } from './cadExamples';
import type { ScadPlacement } from './model';
import { PRESET_SCAD_PARTS, parseModule, buildCall } from './scadLibrary';

/** 教学课程 3D 示例（30 个，L1 几何布尔 → L5 综合装配）。仅使用内置 OpenSCAD 元件库。 */

type Rot = [number, number, number];
function put(hole: boolean, file: string, id: string, x: number, y: number, z: number, color: string,
  call?: string, rot: Rot = [0, 0, 0]): ScadPlacement {
  const part = PRESET_SCAD_PARTS.find((p) => p.file === file + '.scad');
  if (!part) throw new Error('Missing curriculum CAD part: ' + file);
  const parsed = parseModule(part.source)!;
  return { id, file: part.file, label: part.label, source: part.source,
    call: call ?? buildCall(parsed.name, parsed.params), x, y, z, color, hole,
    rx: rot[0], ry: rot[1], rz: rot[2] };
}
const s = (file: string, id: string, x: number, y: number, z: number, color = '#0284c7', call?: string, rot?: Rot) =>
  put(false, file, id, x, y, z, color, call, rot);
const h = (file: string, id: string, x: number, y: number, z: number, call?: string, rot?: Rot) =>
  put(true, file, id, x, y, z, '#e11d48', call, rot);

function ex(id: string, title: string, badge: string, description: string, placements: ScadPlacement[]): CadExampleTemplate {
  return { id, title, subtitle: description, badge, description,
    design: { title, placements, shapes: [], parts: [], script: null } };
}
const C = { b: '#0284c7', g: '#475569', o: '#f59e0b', e: '#10b981', s: '#94a3b8', d: '#334155', p: '#a855f7', r: '#ef4444' };
const corners = (dx: number, dy: number) => [[-dx, -dy], [dx, -dy], [-dx, dy], [dx, dy]];

export const CURRICULUM_CAD_EXAMPLES: CadExampleTemplate[] = [
  // ───── L1 零基础几何与布尔 ─────
  ex('edu-3d-01-rounded-box-intro', 'L1-01 圆角盒体与平垫圈初体验', 'L1 零基础',
    '认识第一个参数化实体：圆角块的长宽高与圆角半径，旁边放一枚垫圈对比尺寸。', [
      s('rounded_box', 'box', 0, 0, 6, C.b, 'rounded_box(w=40, d=24, h=12, r=3);'),
      s('washer', 'washer', 38, 0, 1, C.s, 'washer(r=8, hole=3.2, h=1.6);'),
    ]),
  ex('edu-3d-02-plate-and-feet', 'L1-02 四孔安装底板与防滑支脚', 'L1 零基础',
    '一块带安装孔的底板，下方放置四只支脚，理解“零件有位置 x/y/z”。', [
      s('plate', 'plate', 0, 0, 9, C.g, 'plate(w=60, d=30, h=3, hole=3.2);'),
      ...corners(22, 10).map(([x, y], i) => s('foot', 'foot' + i, x, y, 4, C.d, 'foot(w=12, d=10, h=8, hole=3.2);')),
    ]),
  ex('edu-3d-03-tube-standoff-basics', 'L1-03 空心圆管与六角铜柱高度对比', 'L1 零基础',
    '三种常见柱状零件并排：圆管、低铜柱、高铜柱，比较高度和外径参数。', [
      s('tube', 'tube', -24, 0, 10, C.b, 'tube(h=20, r=8, wall=2);'),
      s('standoff', 'low', 0, 0, 5, C.o, 'standoff(h=10, flat=6, hole=2.5);'),
      s('standoff', 'high', 24, 0, 10, C.o, 'standoff(h=20, flat=6, hole=2.5);'),
    ]),
  ex('edu-3d-04-boolean-center-hole', 'L1-04 布尔减法入门：圆角块中心挖孔', 'L1 零基础',
    '实心块减去一根圆柱（挖孔）得到通孔。红色为被减去的“挖孔体”。', [
      s('rounded_box', 'block', 0, 0, 8, C.b, 'rounded_box(w=40, d=30, h=16, r=3);'),
      h('hole_cylinder', 'cut', 0, 0, 0, 'hole_cylinder(h=40, r=6);'),
    ]),
  ex('edu-3d-05-slotted-adjust-plate', 'L1-05 长圆腰孔可调安装板', 'L1 零基础',
    '用两条长圆腰孔让安装位置可以前后微调，是工程里最常见的“可调”设计。', [
      s('plate', 'plate', 0, 0, 1.5, C.g, 'plate(w=70, d=34, h=3, hole=3.2);'),
      h('slot', 'slotL', -18, 0, 0, 'slot(w=16, r=2.5, h=20);', [0, 0, 90]),
      h('slot', 'slotR', 18, 0, 0, 'slot(w=16, r=2.5, h=20);', [0, 0, 90]),
    ]),
  ex('edu-3d-06-dual-angle-brackets', 'L1-06 L 型角铁双侧对称支撑架', 'L1 零基础',
    '两个角铁镜像摆放夹住中间板件，认识对称布局与 z 轴旋转。', [
      s('plate', 'top', 0, 0, 22, C.g, 'plate(w=56, d=30, h=3, hole=3.2);'),
      s('bracket', 'left', -24, 0, 10, C.b, 'bracket(w=36, d=28, h=20, t=3);'),
      s('bracket', 'right', 24, 0, 10, C.b, 'bracket(w=36, d=28, h=20, t=3);', [0, 0, 180]),
    ]),

  // ───── L2 紧固件与标准连接 ─────
  ex('edu-3d-07-m3-countersunk-nuttrap', 'L2-07 M3 沉头孔与防转六角螺母槽实验板', 'L2 紧固件',
    '同一块板上并排开出沉头螺钉孔和螺母防转槽，对比两种紧固孔形。', [
      s('plate', 'board', 0, 0, 4, C.g, 'plate(w=50, d=30, h=8, hole=3.2);'),
      h('countersunk_m3_hole', 'cs', -12, 0, 0),
      h('nut_trap_m3_hole', 'nt', 12, 0, 0),
    ]),
  ex('edu-3d-08-heatset-boss-carrier', 'L2-08 热熔铜螺母柱四角 PCB 底座', 'L2 紧固件',
    '四根热熔螺母柱固定在底板四角，是 PCB 与外壳连接的典型方案。', [
      s('plate', 'base', 0, 0, 1.5, C.d, 'plate(w=60, d=40, h=3, hole=3.2);'),
      ...corners(22, 14).map(([x, y], i) => s('heatset_boss_part', 'boss' + i, x, y, 8, C.o)),
    ]),
  ex('edu-3d-09-bolt-nut-washer-set', 'L2-09 六角螺栓、螺母与平垫圈紧固副', 'L2 紧固件',
    '一套完整紧固副的分解摆放：螺栓、垫圈、螺母，认识各自的尺寸关系。', [
      s('hex_bolt', 'bolt', -24, 0, 9, C.s),
      s('washer', 'washer', 0, 0, 1, C.o, 'washer(r=5, hole=4.2, h=1.2);'),
      s('hex_nut', 'nut', 24, 0, 2, C.b),
    ]),
  ex('edu-3d-10-collar-flange-mount', 'L2-10 开口锁紧轴环与四孔安装法兰', 'L2 紧固件',
    '法兰固定在板上，轴环夹紧在轴径上，学习“孔径 / 分度圆 PCD”。', [
      s('mounting_flange', 'flange', 0, 0, 2.5, C.g),
      s('shaft_collar', 'collar', 0, 0, 9.5, C.o),
    ]),
  ex('edu-3d-11-knurled-knob-adjuster', 'L2-11 滚花手调旋钮与可调限位板', 'L2 紧固件',
    '旋钮提供手拧调节，可调电机板的腰孔提供位置裕量。', [
      s('adjustable_motor_plate', 'plate', 0, 0, 2, C.g),
      s('hand_knob', 'knob', 0, 0, 12, C.o),
    ]),
  ex('edu-3d-12-2020-tslot-joint', 'L2-12 2020 铝型材 T 槽螺母与角码节点', 'L2 紧固件',
    '两根 2020 型材直角连接：角码 + T 槽螺母，是机架搭建的基础节点。', [
      s('alu_2020_beam', 'beamV', -10, 0, 40, C.s, 'alu_2020_beam(size=20, h=80, slot_w=6.2, core_hole=5.0);'),
      s('alu_2020_beam', 'beamH', 30, 0, 10, C.s, 'alu_2020_beam(size=20, h=60, slot_w=6.2, core_hole=5.0);', [0, 90, 0]),
      s('alu_2020_gusset', 'gusset', 12, 0, 22, C.b),
      s('t_slot_nut', 'nut', 12, 14, 22, C.o),
    ]),

  // ───── L3 电子机壳与面板开孔 ─────
  ex('edu-3d-13-usbc-dc-panel', 'L3-13 USB-C 与 DC 电源穿板开孔面板', 'L3 机壳面板',
    '在面板上用挖孔体开出 USB-C 与圆孔，学习接口开孔与余量。', [
      s('plate', 'panel', 0, 0, 2, C.g, 'plate(w=70, d=34, h=4, hole=3.2);'),
      h('usbc_cutout_hole', 'usb', -14, 0, 0),
      h('hole_cylinder', 'dc', 16, 0, 0, 'hole_cylinder(h=20, r=4.1);'),
    ]),
  ex('edu-3d-14-oled-cutout-deskcase', 'L3-14 0.96 寸 OLED 挖孔斜置桌面表壳', 'L3 机壳面板',
    '斜座上开出 OLED 视窗，数字仪表常用的观察角度设计。', [
      s('oled096_mount', 'mount', 0, 0, 13, C.d),
      h('oled096_cutout_hole', 'window', 0, 0, 20),
    ]),
  ex('edu-3d-15-vent-grille-lid-box', 'L3-15 散热百叶窗挖孔电控顶盖', 'L3 机壳面板',
    '控制器底壳加止口顶盖，顶盖上用百叶挖孔体开出散热窗。', [
      s('ventilated_project_box', 'box', 0, 0, 14, C.d),
      s('project_box_lid', 'lid', 0, 0, 31, C.b),
      h('vent_grille_hole', 'vent', 0, 0, 28),
    ]),
  ex('edu-3d-16-fan-honeycomb-wall', 'L3-16 40mm 风扇防护网与蜂窝散热侧板', 'L3 机壳面板',
    '蜂窝通风板前放置风扇护网与风道，讲解“进风—导流—排风”。', [
      s('honeycomb_vent_panel', 'panel', 0, 0, 1.5, C.g),
      s('fan_duct_40', 'duct', 0, 0, 19, C.b),
      s('fan_guard_40', 'guard', 0, 0, 36, C.s),
    ]),
  ex('edu-3d-17-strain-relief-board', 'L3-17 线束护线圈、扎带座与应力释放底板', 'L3 机壳面板',
    '线束进入机壳要“穿得过、扎得牢、拉不坏”：护线圈 + 扎带座 + 应力释放夹。', [
      s('plate', 'base', 0, 0, 1.5, C.g, 'plate(w=80, d=40, h=3, hole=3.2);'),
      s('panel_grommet', 'grommet', -26, 0, 8, C.d),
      s('cable_tie_base', 'tie', 0, 0, 5.5, C.b),
      s('strain_relief_clamp', 'clamp', 26, 0, 10, C.e),
    ]),
  ex('edu-3d-18-sd-pcb-rail-holder', 'L3-18 MicroSD 存储卡盒与电路板导轨插槽', 'L3 机壳面板',
    '双导向条夹住电路板边缘，SD 卡盒固定在一端，练习板厚余量。', [
      s('pcb_edge_guide', 'railA', 0, -22, 8, C.b),
      s('pcb_edge_guide', 'railB', 0, 22, 8, C.b),
      s('micro_sd_case', 'sd', 0, 52, 4, C.e),
    ]),

  // ───── L4 机械传动与运动机构 ─────
  ex('edu-3d-19-flange-coupler-shaft', 'L4-19 电机法兰联轴器与光轴轴承座同轴对中', 'L4 传动机构',
    '联轴器连接电机轴与光轴，轴承座支撑——轴线必须在同一直线上。', [
      s('shaft_pillow_block', 'block', 0, 30, 16, C.d, undefined, [0, 0, 0]),
      s('flange_coupler', 'coupler', 0, -10, 6, C.o),
      s('linear_guide_rod', 'shaft', 0, 30, 36, C.s, 'linear_guide_rod(l=60, d=8);', [90, 0, 0]),
    ]),
  ex('edu-3d-20-dual-spur-reducer', 'L4-20 直齿轮外啮合减速副演示台', 'L4 传动机构',
    '小齿轮带动大齿轮，齿数比决定转速比；中心距 = 两节圆半径之和。', [
      s('plate', 'base', 0, 0, 1.5, C.d, 'plate(w=80, d=44, h=3, hole=3.2);'),
      s('spur_gear', 'small', -14, 0, 6, C.b, 'spur_gear(teeth=12, mod=1.5, h=6, bore_d=5);'),
      s('spur_gear', 'large', 14, 0, 6, C.o, 'spur_gear(teeth=24, mod=1.5, h=6, bore_d=5);'),
    ]),
  ex('edu-3d-21-ring-planet-mesh', 'L4-21 内齿圈与直齿轮行星啮合基础', 'L4 传动机构',
    '内齿圈包住小齿轮，是行星减速器的核心啮合关系。', [
      s('bosl_ring_gear', 'ring', 0, 0, 4, C.g),
      s('spur_gear', 'sun', 0, 0, 4, C.o, 'spur_gear(teeth=16, mod=1.5, h=6, bore_d=5);'),
      s('spur_gear', 'planet', 20, 0, 4, C.b, 'spur_gear(teeth=12, mod=1.5, h=6, bore_d=5);'),
    ]),
  ex('edu-3d-22-threaded-leadscrew-stage', 'L4-22 梯形螺纹丝杆与法兰螺母直线推杆', 'L4 传动机构',
    '丝杆转动、螺母平移：把旋转运动变成直线运动。', [
      s('bosl_threaded_rod', 'rod', 0, 0, 20, C.s, 'bosl_threaded_rod(d=8, h=60, pitch=1.25, starts=1);', [0, 90, 0]),
      s('leadscrew_flange_nut', 'nut', 6, 0, 20, C.o, undefined, [0, 90, 0]),
      s('shaft_pillow_block', 'endA', -34, 0, 16, C.d),
      s('shaft_pillow_block', 'endB', 34, 0, 16, C.d),
    ]),
  ex('edu-3d-23-timing-belt-tensioner', 'L4-23 同步轮、惰轮与齿形压板张紧机构', 'L4 传动机构',
    '同步带绕过主动轮与惰轮，压板固定带头，腰孔板调节张紧度。', [
      s('adjustable_motor_plate', 'plate', 0, 0, 2, C.g),
      s('timing_pulley', 'drive', -22, 0, 10, C.b),
      s('timing_idler', 'idler', 22, 0, 8, C.o),
      s('belt_clamp', 'clamp', 0, 26, 3, C.e),
    ]),
  ex('edu-3d-24-hinged-access-door', 'L4-24 双耳合页与插销开合仓门机构', 'L4 传动机构',
    '两片合页叶片围绕销轴转动，实现检修门的开合。', [
      s('connector_panel', 'door', 0, -27, 2, C.g),
      s('snap_hinge_leaf', 'leafA', 0, 0, 5, C.s),
      s('snap_hinge_leaf', 'leafB', 0, 0, 5, C.b, 'snap_hinge_leaf(w=24, d=24, t=3, barrel_d=10, pin_d=3.2);', [0, 0, 180]),
      s('hinge_pin', 'pin', -21, 0, 10, C.o, undefined, [0, 90, 0]),
    ]),

  // ───── L5 综合机电装配系统 ─────
  ex('edu-3d-25-traffic-signal-mast', 'L5-25 桌面交通信号灯杆与电控基座总成', 'L5 综合装配',
    '控制箱底座 + 灯杆 + 顶部灯罩：对应电路课中的红绿灯控制系统。', [
      s('ventilated_project_box', 'base', 0, 0, 14, C.d),
      s('tube', 'mast', 0, 0, 58, C.s, 'tube(h=60, r=5, wall=1.5);'),
      s('rounded_box', 'head', 0, 0, 94, C.p, 'rounded_box(w=18, d=14, h=34, r=3);'),
      s('project_box_lid', 'lid', 0, 0, 29, C.b),
    ]),
  ex('edu-3d-26-weather-station-tower', 'L5-26 智慧气象站百叶防雨舱与太阳能支架总成', 'L5 综合装配',
    '百叶遮阳舱容纳温湿度探头，立柱与底座支撑，并留出电源与走线空间。', [
      s('perfboard_frame', 'base', 0, 0, 4, C.g),
      s('tube', 'pole', 0, 0, 40, C.s, 'tube(h=70, r=6, wall=2);'),
      s('sensor_sunshade', 'shade', 0, 0, 84, C.b),
      s('panel_grommet', 'grommet', 26, 0, 5, C.d),
    ]),
  ex('edu-3d-27-servo-barrier-gate', 'L5-27 自动道闸标准舵机驱动箱与摆臂总成', 'L5 综合装配',
    '标准舵机装入驱动箱，舵盘带动长摆臂，对应停车场道闸电路。', [
      s('std_servo_mount', 'box', 0, 0, 11, C.d),
      s('std_servo', 'servo', 0, 0, 22, C.p),
      s('servo_horn_25t', 'horn', 0, 0, 40, C.o),
      s('linear_guide_rod', 'arm', 44, 0, 42, C.r, 'linear_guide_rod(l=90, d=6);', [0, 90, 0]),
    ]),
  ex('edu-3d-28-rover-power-chassis', 'L5-28 双轮差速巡检车电池电控底盘总成', 'L5 综合装配',
    '电池仓、电机夹座、车轮与万向轮垫高座组成的完整移动底盘。', [
      s('adjustable_motor_plate', 'chassis', 0, 0, 20, C.d, 'adjustable_motor_plate(w=110, d=80, t=4, slot_l=24, slot_d=4.3, shaft_d=22);'),
      s('battery_18650_box', 'battery', 0, 0, 30, C.e),
      s('tt_motor_mount', 'motorL', -42, 0, 14, C.b),
      s('tt_motor_mount', 'motorR', 42, 0, 14, C.b),
      s('robot_wheel_65', 'wheelL', -64, 0, 16, C.g, undefined, [0, 90, 0]),
      s('robot_wheel_65', 'wheelR', 64, 0, 16, C.g, undefined, [0, 90, 0]),
      s('caster_riser', 'caster', 0, -30, 8, C.o),
    ]),
  ex('edu-3d-29-gantry-linear-stage', 'L5-29 龙门式直线导轨滑台与步进驱动总成', 'L5 综合装配',
    '型材龙门 + 步进电机座 + 丝杆滑台，对应 CNC 轴定位电路。', [
      s('alu_2020_beam', 'left', -40, 0, 40, C.s, 'alu_2020_beam(size=20, h=80, slot_w=6.2, core_hole=5.0);'),
      s('alu_2020_beam', 'right', 40, 0, 40, C.s, 'alu_2020_beam(size=20, h=80, slot_w=6.2, core_hole=5.0);'),
      s('alu_2020_beam', 'top', 0, 0, 90, C.s, 'alu_2020_beam(size=20, h=100, slot_w=6.2, core_hole=5.0);', [0, 90, 0]),
      s('nema17_bracket', 'motor', 0, 0, 114, C.b),
      s('dovetail_carriage', 'slide', 0, 0, 104, C.o),
    ]),
  ex('edu-3d-30-vision-sorting-station', 'L5-30 桌面视觉分拣工作站（ESP32-CAM 云台 + 夹具 + 控制盒）', 'L5 综合装配',
    '摄像头云台、光电检测叉、舵机夹爪与控制盒集成在一块工作台上。', [
      s('breadboard_tray', 'bench', 0, 0, 3, C.g),
      s('esp32_cam_box', 'cam', -30, 0, 20, C.d),
      s('pan_tilt_turret', 'turret', -30, 0, 40, C.b),
      s('optical_sensor_fork', 'fork', 30, -20, 20, C.p),
      s('mg996_parallel_gripper', 'gripper', 30, 30, 24, C.o),
      s('esp32_case', 'ctrl', 0, 40, 10, C.e),
    ]),
];
