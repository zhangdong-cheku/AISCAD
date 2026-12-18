import { PRESET_SCAD_PARTS, type ScadPartFile } from './scadLibrary';
import { ROBOTICS_EXPANSION_SCAD_PARTS } from './roboticsExpansionScadParts';

export type ScadDesignProfile = '3d_print' | 'mechanical' | 'enclosure' | 'assembly_art';

export interface ScadDesignProfileMeta {
  id: ScadDesignProfile;
  label: string;
  shortLabel: string;
  badge: string;
  description: string;
  promptRules: string[];
}

export const SCAD_DESIGN_PROFILES: Record<ScadDesignProfile, ScadDesignProfileMeta> = {
  '3d_print': {
    id: '3d_print',
    label: 'FDM 3D打印优化',
    shortLabel: '3D打印件',
    badge: '水密单实体 · 0.3mm公差',
    description: '壁厚 ≥ 2.4mm、底面规整易贴热床、配合孔位自动预留 +0.25~0.35mm 打印公差，所有凸台加强筋嵌入主体 ≥ 0.2mm 严防悬空断层。',
    promptRules: [
      '工艺规范（FDM 3D打印件）：最小承重壁厚 ≥ 2.4mm，底板厚度 ≥ 3.0mm；配合通孔/卡槽在标称尺寸基础上预留 +0.25~0.35mm 3D打印装配公差。',
      '防悬空孤岛铁律：所有凸台、铜柱、加强筋、耳板必须向主壳体内部延伸重叠至少 `OVERLAP = 0.2` mm，确保 `union()` 后形成唯一连通的水密实体，严禁任何部件悬空脱离主体。',
      '高速圆角与倒角：水平轮廓圆角一律使用 `linear_extrude(height=...) offset(r=...) square([...], center=true)`，严禁使用高细分 3D `minkowski()`。',
    ],
  },
  mechanical: {
    id: 'mechanical',
    label: '精密机械与传动件',
    shortLabel: '机械传动',
    badge: '标准螺孔 · 止口加强筋',
    description: '严格遵循公制螺丝通孔/沉头孔/六角螺母槽尺寸、轴孔 D 型扁位、法兰 PCD 分度圆阵列与三角加强筋结构。',
    promptRules: [
      '工艺规范（精密机械零件）：严格保证孔距对称性、同轴度与壁厚强度；仅当零件含有 L 型悬臂折弯立板时才在立板内侧布置三角加强筋（电机、轴承、法兰、齿轮、比色皿等本体零件严禁附加多余加强筋）。',
      '公制紧固件准则：M3 通孔取 `d = 3.3`（沉头 `d = 6.2, h = 3.2`），M4 通孔取 `d = 4.4`（沉头 `d = 7.8, h = 4.2`），M5 通孔取 `d = 5.4`；六角螺母嵌槽必须按对边宽度 `S` 换算外接圆直径 `d = (S + 0.25) / cos(30)` 且 `$fn = 6`。',
      '分度圆与阵列：圆周孔阵统一采用 `for (a = [0 : 360 / hole_n : 359]) rotate([0, 0, a]) translate([pcd / 2, 0, 0])`。',
    ],
  },
  enclosure: {
    id: 'enclosure',
    label: '电子机壳与传感器仓',
    shortLabel: '电子机壳',
    badge: '铜柱定位 · 接口开窗',
    description: '圆角腔体、底部空心 PCB 支撑柱、侧面 USB-C/电源穿透开窗、止口卡唇及底部条形散热格栅。',
    promptRules: [
      '工艺规范（电子外壳/安装仓）：采用 `difference()` 从圆角外包络体减去上移 `floor_t` 的内腔体（保留完整底板，切勿把底板挖穿！）；侧壁接口开窗（USB-C / 电源 / TF卡）减料块厚度取 `wall * 3` 确保完全贯穿侧壁。',
      'PCB 定位铜柱：四角支撑柱位于内腔底面之上，底部向下延伸 `0.3mm` 嵌入底板融合，中心螺丝引导孔不穿透外壳外底面（或背面做沉头通孔）。',
      '散热与倒角：长边或底面可按需用 `for` 循环布置圆角长条散热格栅孔，孔间筋宽 ≥ 2.4mm。',
    ],
  },
  assembly_art: {
    id: 'assembly_art',
    label: '多部件装配与创意造型',
    shortLabel: '机构/造型',
    badge: '分色模块 · hull平滑',
    description: '按功能拆分子 `module` 并赋予语义 `color()`，使用 `hull()` 构建平滑连杆或有机机身，支持姿态角参数联动。',
    promptRules: [
      '工艺规范（多部件装配/创意造型）：按部件职责拆分为清晰的子 `module`，使用语义化十六进制 `color("#...")` 区分不同零件或结构部位。',
      '有机与连杆造型：连杆或圆润肢体优先用 `hull() { translate(A) cylinder/sphere(...); translate(B) cylinder/sphere(...); }`，几何衔接处保持至少 `0.3mm` 交叠确保结构稳固。',
    ],
  },
};

export interface HardwareSpecEntry {
  id: string;
  title: string;
  keywords: string[];
  specText: string;
}

/**
 * Authoritative millimeter engineering dimension & clearance reference sheets
 * automatically injected ONLY when relevant domain terms appear in the prompt.
 */
export const HARDWARE_SPEC_ENTRIES: HardwareSpecEntry[] = [
  {
    id: 'metric_fasteners',
    title: '公制螺丝 / 沉头孔 / 六角螺母嵌槽标准 (mm)',
    keywords: ['m2', 'm2.5', 'm3', 'm4', 'm5', 'm6', 'm8', '沉头', '螺母', '螺丝孔', '螺孔', '六角槽', 'counterbore', 'nut'],
    specText:
      '公制紧固件标准尺寸（已含3D打印公差）：M2通孔 d=2.3 (沉头 d=4.2 h=2.1, 螺母对边 S=4.0)；M2.5通孔 d=2.8 (沉头 d=5.0 h=2.6, 螺母 S=5.0)；M3通孔 d=3.3 (自攻孔 d=2.7, 沉头 d=6.2 h=3.2, 六角螺母 S=5.5 -> cylinder(d=(5.5+0.25)/cos(30), $fn=6))；M4通孔 d=4.4 (沉头 d=7.8 h=4.2, 螺母 S=7.0)；M5通孔 d=5.4 (沉头 d=9.2 h=5.2, 螺母 S=8.0)；M6通孔 d=6.5 (螺母 S=10.0)。',
  },
  {
    id: 'sim_motor_servo_coupling',
    title: '物理仿真电动机/舵机模组轴孔与舵盘配合尺寸 (sim_electric_motor / sim_servo_actuator)',
    keywords: ['仿真', '物理仿真', 'sim_electric_motor', 'sim_servo_actuator', '舵盘', '摇臂', '摆臂', '螺旋桨'],
    specText:
      '仿真元件库的教学模型尺寸均为 mm。sim_electric_motor 输出轴沿 +Y 伸出。TT 马达轴径 5.4，轴根 (11.5,9.4,0)，可选 -Y 副轴。N20 轴径 3，轴根 y=12。JGA25-370 轴径 4，轴根 y=24、z=7。NEMA17、775、42BYG 轴径 5，轴根 y 分别为 19、33.25、20。57BYG 轴径 6.35，轴根 y=38。995 直流电机轴径 8，轴根 y=59.5。给车轮、齿轮或叶轮设置同轴通孔，bore_d 可比轴径大 0.1~0.2。sim_servo_actuator 输出轴沿 +Z，SG90 轴心 x=5.5、舵盘中面 z=16.45。MG995、MG996R、DS3218 轴心 x=10，舵盘中面 z 分别为 25.2、25.75、27.25。舵盘默认臂长 16，孔径 1.8。',
  },
  {
    id: 'sg90_servo',
    title: 'SG90 / MG90S 9g 微型舵机安装尺寸',
    keywords: ['sg90', 'mg90', 'mg90s', '9g舵机', '微型舵机', '小舵机'],
    specText:
      'SG90/MG90S 9g舵机规范：机身矩形安装槽 23.2 × 12.6 mm（标称22.6×12.2 + 公差）；双侧固定耳翼总宽 32.2 mm（距机身底面高 16.0 mm，耳厚 2.2 mm）；左右 2×M2 安装孔间距 27.4 mm（孔径 d=2.2 mm）；输出轴中心偏离机身一端 5.8 mm（即 x = 22.6/2 - 5.8 = 5.5 mm）；侧面需预留 4.5 mm 宽排线出线缺口。',
  },
  {
    id: 'mg996r_std_servo',
    title: 'MG996R / MG995 / DS3218 40mm 标准舵机安装尺寸',
    keywords: ['mg996', 'mg996r', 'mg995', 'ds3218', '标准舵机', '20kg舵机', '25t舵盘', '金属舵机'],
    specText:
      '40mm标准舵机(MG996R/DS3218)规范：机身穿板矩形槽 41.3 × 20.4 mm（标称40.7×19.7×37.5 mm）；双耳总宽 54.5 mm（距底面 27.5 mm）；四角 4×M4 固定螺孔呈 49.5 × 10.0 mm 矩形分布（x=±24.75, y=±5.0, d=4.3 mm）；25T输出轴(d=6.0 mm)位于距前端 10.35 mm 处（x = +10.0 mm）。',
  },
  {
    id: 'nema17_stepper',
    title: 'NEMA17 (42BYG 步进电机) 本体与安装法兰尺寸',
    keywords: ['nema17', 'nema 17', '42byg', '42bygh', '42步进', '42电机', '步进电机'],
    specText:
      'NEMA17 (42BYG) 步进电机规范：电机本体截面 42.3 × 42.3 mm（常见机身长 34/40/48/60 mm），前端定位止口凸台标称直径 d = 22.0 mm × 高 2.0 mm（若设计电机支架避让圆孔则取 d = 22.6 mm）；四角 4×M3 螺孔呈 31.0 × 31.0 mm 正方形分布（坐标 [±15.5, ±15.5]，电机本体螺孔 d = 3.0 mm，支架通孔 d = 3.3 mm）；中心 D 型扁位输出轴标称 d = 5.0 mm（切深 0.5 mm 即扁厚 4.5 mm，伸出轴长 24 mm）。',
  },
  {
    id: '28byj48_stepper',
    title: '28BYJ-48 减速步进电机尺寸',
    keywords: ['28byj', '28byj-48', '五线四相'],
    specText:
      '28BYJ-48 步进电机规范：圆形机身外径 d = 28.4 mm，高 19.0 mm；两侧安装耳孔间距 35.0 mm（x = ±17.5, M3.5/M4 孔径 d = 4.0 mm）；输出轴中心相对机身圆心偏心 8.0 mm，双扁位轴外径 d = 5.0 mm、扁宽 3.0 mm。',
  },
  {
    id: 'tt_gear_motor',
    title: 'TT 黄色双轴减速电机 (智能小车电机) 尺寸',
    keywords: ['tt电机', 'tt减速', '黄色电机', '小车底盘', '巡检小车', '智能车底盘'],
    specText:
      'TT 减速电机规范：齿轮箱截面宽 18.8 mm × 高 22.5 mm，总长约 65 mm；底盘侧装常用 T 型卡槽（槽宽 3.6 mm）或侧面 2×M3 通孔（孔径 d = 3.3 mm，孔距 17.5 mm）；车轮避让缺口建议 68 × 28 mm；双扁输出轴 d = 5.4 mm × 扁宽 3.7 mm。',
  },
  {
    id: 'n20_370_775_dc_motor',
    title: 'N20 / JGA25-370 / 37GB520 / 775 直流减速电机尺寸',
    keywords: ['n20', '370电机', 'jga25', '25ga370', '520电机', '37gb', '775电机', '直流电机', '编码器电机'],
    specText:
      '直流电机规范：(1) N20微型减速电机：方形齿轮箱 10.4 × 12.4 mm，D轴 d=3.0mm(扁2.5mm)；(2) JGA25-370(25mm圆筒)：外径 25.2mm，端面止口 d=7.2mm，2×M3安装孔间距 17.0mm(±8.5mm)，输出轴 d=4.0mm(偏心4.5mm)；(3) 37GB520(37mm圆筒)：外径 37.2mm，6×M3孔在 PCD=31.0mm 分度圆上，D轴 d=6.0mm(偏心7.0mm)；(4) 775电机：外径 42.5mm，止口 d=17.8mm，2×M4孔间距 29.0mm(±14.5mm)，轴 d=5.0mm。',
  },
  {
    id: 'ball_bearings',
    title: '常用深沟球滚珠轴承本体尺寸与轴承座配合尺寸',
    keywords: ['608', '608zz', '625', '625zz', '688', '6700', 'lm8uu', '轴承', 'bearing'],
    specText:
      '滚珠轴承标准尺寸：(1) 608ZZ 轴承本体：外径 D=22.0mm、内孔 d=8.0mm、宽度 B=7.0mm（若设计3D打印轴承座安装孔则取 d=22.25mm + 底部 d=19.0mm 挡肩）；(2) 625ZZ 轴承本体：外径 D=16.0mm、内孔 d=5.0mm、宽 B=5.0mm（轴承座孔 d=16.25mm）；(3) 688ZZ 轴承本体：外径 D=16.0mm、内孔 d=8.0mm、宽 B=5.0mm；(4) LM8UU 直线轴承：外径 15.0mm（座孔 15.3mm）、内径 8.0mm、长 24.0mm。',
  },
  {
    id: 'hcsr04_ultrasonic',
    title: 'HC-SR04 超声波测距传感器安装尺寸',
    keywords: ['hc-sr04', 'hcsr04', '超声波', '测距支架'],
    specText:
      'HC-SR04 超声波传感器规范：PCB 尺寸 45.5 × 20.5 mm；正面两个圆柱收发探头开孔直径 d = 16.4 mm（r = 8.2 mm），两探头圆心间距严格为 26.0 mm（x = ±13.0 mm）；底部需避让 4Pin 排针焊点，PCB 四角小孔间距 42.0 × 17.0 mm (d = 1.6 mm)。',
  },
  {
    id: 'esp32_boards',
    title: 'ESP32 / ESP32-S3 / ESP32-CAM 开发板外壳尺寸',
    keywords: ['esp32', 'esp32-s3', 'esp32-cam', 'nodemcu', '开发板外壳'],
    specText:
      'ESP32 系列尺寸：(1) ESP32-S3 / DevKitC：PCB 约 55.0 × 28.0 mm（内腔建议 ≥ 57.0 × 30.0 mm），四角支撑铜柱间距 48.0 × 23.5 mm（柱外径 5.2 mm，M2/M2.5 引导孔 d = 2.2 mm），侧面 USB-C 胶囊开窗 10.0 × 4.2 mm；(2) ESP32-CAM：内腔 41.5 × 28.5 × 15 mm，OV2640 镜头孔 d = 8.6 mm。',
  },
  {
    id: 'arduino_rpi_oled',
    title: 'Arduino / 树莓派 / 0.96寸 OLED 模块尺寸',
    keywords: ['arduino', '树莓派', 'raspberry', 'rpi', 'oled', 'ssd1306', '屏幕支架'],
    specText:
      '常用板卡尺寸：(1) 0.96寸 OLED (SSD1306)：PCB 27.5 × 27.5 mm，可视窗口 25.0 × 14.0 mm，四角 4×M2 安装孔间距 23.5 × 23.5 mm (d = 2.2 mm)；(2) 树莓派 4B/5：PCB 85.0 × 56.0 mm（内腔 ≥ 88 × 59 mm），4×M2.5 铜柱位于 58.0 × 49.0 mm 矩形上；(3) Arduino Uno：PCB 68.6 × 53.4 mm（内腔 ≥ 71 × 56 mm）。',
  },
  {
    id: 'extrusion_2020',
    title: '2020 / 2040 欧标工业铝型材及 T 槽连接规范',
    keywords: ['2020', '2040', '铝型材', '型材角件', 't槽', 'v槽', 't型螺母'],
    specText:
      '欧标 2020 铝型材规范：截面 20.0 × 20.0 mm（2040 为 20 × 40 mm），槽口净宽 6.2 mm（防转定位凸舌宽取 5.8 mm、高 1.4 mm），槽内腔宽 11.2 mm，中心孔 d = 5.0 mm；配套角码/连接板的 M5 螺丝孔（d = 5.4 mm 或腰孔）距侧边中心距为 10.0 mm（多排孔间距 20.0 mm）。',
  },
  {
    id: 'gears_pulleys_screws',
    title: '齿轮 / 齿条 / GT2 同步带轮 / T8 丝杠与联轴器公式',
    keywords: ['齿轮', '直齿轮', '锥齿轮', '齿条', 'gt2', '同步带', '带轮', 't8', '丝杠', '联轴器', 'D型轴', 'd轴', 'gear', 'pulley', 'coupler'],
    specText:
      '传动件几何公式：(1) 模数直齿轮：分度圆半径 `pitch_r = teeth * mod / 2`，齿顶圆 `tip_r = pitch_r + 0.9 * mod`，齿根圆 `root_r = max(bore/2 + 1.5, pitch_r - 1.15 * mod)`，两啮合齿轮中心距 `C = (z1 + z2) * mod / 2`；(2) 直齿齿条：齿距 `pitch = PI * mod`；(3) GT2 同步带轮：齿距 2.0mm，`pitch_r = teeth * 2.0 / (2 * PI)`，皮带槽宽 6.5mm（配6mm带），双侧挡边半径 `pitch_r + 1.8mm`；(4) D型电机轴孔：先挖圆孔 `cylinder(d = shaft_d + 0.25)`，再在内部 `union` 一块扁位填充块 `translate([shaft_d/2 - flat_cut + ..., 0, 0]) cube(...)`。',
  },
];

interface GoldenScadExemplar {
  id: string;
  title: string;
  keywords: string[];
  partCode: string;
  sceneCode: string;
}

/**
 * Hand-verified, 100% Manifold-watertight, Customizer-ready golden OpenSCAD archetypes
 * designed specifically to anchor 3B~7B code generation style & coordinate accuracy.
 */
const GOLDEN_SCAD_EXEMPLARS: GoldenScadExemplar[] = [
  {
    id: 'reinforced_l_bracket',
    title: '带双肋加强筋与定位孔的 L 型传感器/电机安装支架',
    keywords: ['支架', '固定座', '安装座', '角码', '角件', '加强筋', 'l型', '传感器', '超声波', 'hc-sr04', 'nema17', 'bracket', 'mount'],
    partCode: `module reinforced_l_bracket(
  width = 48,
  base_d = 26,
  wall_h = 30,
  thick = 3.2,
  rib_t = 3.0,
  mount_hole_d = 3.3,
  front_hole_d = 16.4,
  front_pitch = 26
) {
  $fn = 48;
  eps = 0.05;
  ov = 0.2;
  w = max(24, width);
  bd = max(16, base_d);
  wh = max(18, wall_h);
  t = max(2.2, thick);

  difference() {
    union() {
      // 水平圆角底板（顶面位于 z = t，底面平贴 z = 0）
      linear_extrude(height = t)
        offset(r = 3)
          square([w - 6, bd - 6], center = true);

      // 前立面板（向下延伸 ov 嵌入底板，消除共面断层）
      translate([-w / 2, -bd / 2, 0])
        cube([w, t, wh]);

      // 左右两侧直角三角形加强筋（rotate([90,0,90]) 将 (u,v,w) 精确映射为 (X=w, Y=u, Z=v)，同时嵌入底板与立板 ov）
      for (sx = [-w / 2 + 2.5, w / 2 - 2.5 - rib_t]) {
        translate([sx, 0, 0])
          rotate([90, 0, 90])
            linear_extrude(height = rib_t)
              polygon([
                [-bd / 2 + t - ov, t - ov],
                [bd / 2 - 4, t - ov],
                [-bd / 2 + t - ov, wh - 4]
              ]);
      }
    }

    // 底板对称 M3 安装通孔
    for (sx = [-1, 1]) {
      translate([sx * (w / 2 - 9), bd * 0.14, -eps])
        cylinder(h = t + eps * 2 + 1, d = mount_hole_d);
    }

    // 前立板对称双圆孔
    for (sx = [-1, 1]) {
      translate([sx * (front_pitch / 2), -bd / 2 - eps, t + (wh - t) * 0.52])
        rotate([-90, 0, 0])
          cylinder(h = t + eps * 2 + 1, d = front_hole_d);
    }
  }
}`,
    sceneCode: `$fn = 48;

/* [支架尺寸] */
// 支架总宽度 (mm)
width = 48; // [28:1:120]
// 底板深度 (mm)
base_d = 26; // [18:1:80]
// 立板总高 (mm)
wall_h = 30; // [18:1:90]
// 板材壁厚 (mm)
thick = 3.2; // [2.2:0.2:8]

/* [孔位参数] */
// 底座安装螺丝孔径 (mm)
mount_hole_d = 3.3; // [2.2:0.1:6.5]
// 立板主孔直径 (mm)
front_hole_d = 16.4; // [3.2:0.2:32]
// 立板双孔中心距 (mm)
front_pitch = 26; // [0:0.5:80]

module reinforced_bracket() {
  eps = 0.05;
  ov = 0.2;
  rib_t = max(2.4, thick * 0.9);

  difference() {
    union() {
      linear_extrude(height = thick)
        offset(r = 3)
          square([width - 6, base_d - 6], center = true);

      translate([-width / 2, -base_d / 2, 0])
        cube([width, thick, wall_h]);

      for (sx = [-width / 2 + 2.5, width / 2 - 2.5 - rib_t]) {
        translate([sx, 0, 0])
          rotate([90, 0, 90])
            linear_extrude(height = rib_t)
              polygon([
                [-base_d / 2 + thick - ov, thick - ov],
                [base_d / 2 - 4, thick - ov],
                [-base_d / 2 + thick - ov, wall_h - 4]
              ]);
      }
    }

    for (sx = [-1, 1]) {
      translate([sx * (width / 2 - 9), base_d * 0.14, -eps])
        cylinder(h = thick + 1, d = mount_hole_d);
    }

    if (front_pitch > front_hole_d) {
      for (sx = [-1, 1])
        translate([sx * (front_pitch / 2), -base_d / 2 - eps, thick + (wall_h - thick) * 0.52])
          rotate([-90, 0, 0])
            cylinder(h = thick + 1, d = front_hole_d);
    } else {
      translate([0, -base_d / 2 - eps, thick + (wall_h - thick) * 0.52])
        rotate([-90, 0, 0])
          cylinder(h = thick + 1, d = front_hole_d);
    }
  }
}

reinforced_bracket();`,
  },
  {
    id: 'electronics_enclosure_box',
    title: '带四角铜柱、接口开窗与散热槽的圆角电子外壳',
    keywords: ['外壳', '机壳', '保护壳', '底壳', '盒子', '收纳盒', '电池仓', 'esp32', '树莓派', 'arduino', 'case', 'enclosure', 'box'],
    partCode: `module electronics_enclosure(
  inner_w = 57,
  inner_d = 30,
  inner_h = 14,
  wall = 2.4,
  corner_r = 3.5,
  post_h = 4.5,
  usb_w = 10.0,
  usb_h = 4.2
) {
  $fn = 48;
  eps = 0.05;
  iw = max(20, inner_w);
  id = max(16, inner_d);
  ih = max(8, inner_h);
  wl = max(1.8, wall);
  cr = min(8, max(1.2, corner_r));
  ow = iw + wl * 2;
  od = id + wl * 2;
  oh = ih + wl;

  union() {
    difference() {
      // 外包络圆角盒（底面平贴 z = 0）
      linear_extrude(height = oh)
        offset(r = cr)
          square([ow - cr * 2, od - cr * 2], center = true);

      // 内腔（从底板顶面 z = wl 向上掏空，绝不挖穿底板）
      translate([0, 0, wl])
        linear_extrude(height = ih + 1)
          offset(r = max(0.8, cr - wl * 0.6))
            square([iw - max(1.6, (cr - wl * 0.6) * 2), id - max(1.6, (cr - wl * 0.6) * 2)], center = true);

      // 右侧壁 USB-C 胶囊接口开窗
      translate([ow / 2, 0, wl + post_h + 1.8])
        rotate([0, 90, 0])
          hull() {
            for (sy = [-1, 1])
              translate([0, sy * max(0.5, (usb_w - usb_h) / 2), 0])
                cylinder(h = wl * 3, d = usb_h, center = true);
          }

      // 底部条形散热孔阵
      for (i = [-2 : 2]) {
        translate([i * (iw * 0.15), 0, -eps])
          linear_extrude(height = wl + eps * 2)
            offset(r = 1.1)
              square([0.6, id * 0.48], center = true);
      }
    }

    // 四角空心 PCB 支撑铜柱（向下嵌入底板 0.3mm 保证连通）
    for (sx = [-1, 1], sy = [-1, 1]) {
      translate([sx * (iw / 2 - 4.0), sy * (id / 2 - 3.2), wl - 0.3])
        difference() {
          cylinder(h = post_h + 0.3, d = 5.4);
          translate([0, 0, 0.5])
            cylinder(h = post_h + 0.5, d = 2.2);
        }
    }
  }
}`,
    sceneCode: `$fn = 48;

/* [壳体腔体参数] */
// 内腔长度 (mm)
inner_w = 57; // [24:1:160]
// 内腔宽度 (mm)
inner_d = 30; // [18:1:120]
// 内腔净高 (mm)
inner_h = 14; // [8:1:60]
// 壳体壁厚 (mm)
wall = 2.4; // [1.8:0.2:5]
// 外圆角半径 (mm)
corner_r = 3.5; // [1.5:0.5:10]

/* [支撑柱与接口] */
// PCB支撑柱高度 (mm)
post_h = 4.5; // [2:0.5:15]
// 侧面USB口宽度 (mm)
usb_w = 10.0; // [6:0.2:16]
// 侧面USB口高度 (mm)
usb_h = 4.2; // [3:0.2:10]

module electronics_case() {
  eps = 0.05;
  ow = inner_w + wall * 2;
  od = inner_d + wall * 2;
  oh = inner_h + wall;
  ir = max(0.8, corner_r - wall * 0.6);

  union() {
    difference() {
      linear_extrude(height = oh)
        offset(r = corner_r)
          square([ow - corner_r * 2, od - corner_r * 2], center = true);

      translate([0, 0, wall])
        linear_extrude(height = inner_h + 1)
          offset(r = ir)
            square([inner_w - ir * 2, inner_d - ir * 2], center = true);

      translate([ow / 2, 0, wall + post_h + 1.8])
        rotate([0, 90, 0])
          hull() {
            for (sy = [-1, 1])
              translate([0, sy * max(0.5, (usb_w - usb_h) / 2), 0])
                cylinder(h = wall * 3, d = usb_h, center = true);
          }

      for (i = [-2 : 2]) {
        translate([i * (inner_w * 0.15), 0, -eps])
          linear_extrude(height = wall + eps * 2)
            offset(r = 1.1)
              square([0.6, inner_d * 0.48], center = true);
      }
    }

    for (sx = [-1, 1], sy = [-1, 1]) {
      translate([sx * (inner_w / 2 - 4.0), sy * (inner_d / 2 - 3.2), wall - 0.3])
        difference() {
          cylinder(h = post_h + 0.3, d = 5.4);
          translate([0, 0, 0.5])
            cylinder(h = post_h + 0.5, d = 2.2);
        }
    }
  }
}

electronics_case();`,
  },
  {
    id: 'flange_shaft_coupler_gear',
    title: '带 D 型电机轴孔与法兰分度螺孔的旋转机械传动件',
    keywords: ['联轴器', '法兰', '轴套', '带轮', '齿轮', '圆盘', '轮毂', 'd型轴', '键槽', 'flange', 'coupler', 'hub', 'gear', 'pulley'],
    partCode: `module flange_d_coupler(
  flange_d = 32,
  flange_h = 4.5,
  boss_d = 16,
  total_h = 18,
  shaft_d = 6.2,
  d_flat_cut = 0.6,
  bolt_pcd = 23,
  bolt_n = 4,
  bolt_hole_d = 3.3,
  set_screw_d = 3.0
) {
  $fn = 64;
  eps = 0.05;
  fd = max(18, flange_d);
  bd = min(fd - 4, max(shaft_d + 5, boss_d));
  th = max(flange_h + 6, total_h);

  difference() {
    union() {
      // 底部安装大法兰盘
      cylinder(h = flange_h, d = fd);
      // 根部过渡斜倒角锥台 + 上部轴毂（向下嵌入 0.2mm）
      translate([0, 0, flange_h - 0.2])
        cylinder(h = 1.8, d1 = min(fd - 2, bd + 3.2), d2 = bd);
      translate([0, 0, flange_h - 0.2])
        cylinder(h = th - flange_h + 0.2, d = bd);
    }

    // D 型中心电机轴孔（圆孔减去一侧扁位月牙 = 挖圆孔后保留扁位平面）
    translate([0, 0, -eps])
      difference() {
        cylinder(h = th + eps * 2, d = shaft_d);
        if (d_flat_cut > 0.05) {
          translate([shaft_d / 2 - d_flat_cut, -shaft_d, -eps])
            cube([shaft_d, shaft_d * 2, th + eps * 4]);
        }
      }

    // 法兰 PCD 均布 M3 安装孔
    for (a = [0 : 360 / max(2, bolt_n) : 359]) {
      rotate([0, 0, a])
        translate([bolt_pcd / 2, 0, -eps])
          cylinder(h = flange_h + 2, d = bolt_hole_d);
    }

    // 侧向顶丝紧定螺孔（正对 D 型扁位方向 +X）
    translate([0, 0, flange_h + (th - flange_h) * 0.55])
      rotate([0, 90, 0])
        cylinder(h = bd, d = set_screw_d);
  }
}`,
    sceneCode: `$fn = 64;

/* [法兰与轴毂] */
// 法兰外径 (mm)
flange_d = 32; // [20:1:80]
// 法兰盘厚 (mm)
flange_h = 4.5; // [2.5:0.5:12]
// 中心轴毂外径 (mm)
boss_d = 16; // [10:1:45]
// 联轴器总高 (mm)
total_h = 18; // [10:1:50]

/* [D型轴孔与螺孔] */
// 电机轴孔直径 (mm, 含公差)
shaft_d = 6.25; // [3:0.05:16]
// D型扁位切削深度 (mm)
d_flat_cut = 0.6; // [0:0.05:2.5]
// 法兰孔分度圆直径 PCD (mm)
bolt_pcd = 23; // [12:0.5:64]
// 法兰安装孔数量
bolt_n = 4; // [3:1:8]
// 法兰螺丝孔径 (mm)
bolt_hole_d = 3.3; // [2.2:0.1:6.5]

module flange_coupler() {
  eps = 0.05;
  bd = min(flange_d - 4, max(shaft_d + 5, boss_d));

  difference() {
    union() {
      cylinder(h = flange_h, d = flange_d);
      translate([0, 0, flange_h - 0.2])
        cylinder(h = 1.8, d1 = min(flange_d - 2, bd + 3.2), d2 = bd);
      translate([0, 0, flange_h - 0.2])
        cylinder(h = total_h - flange_h + 0.2, d = bd);
    }

    translate([0, 0, -eps])
      difference() {
        cylinder(h = total_h + eps * 2, d = shaft_d);
        if (d_flat_cut > 0.05) {
          translate([shaft_d / 2 - d_flat_cut, -shaft_d, -eps])
            cube([shaft_d, shaft_d * 2, total_h + eps * 4]);
        }
      }

    for (a = [0 : 360 / bolt_n : 359]) {
      rotate([0, 0, a])
        translate([bolt_pcd / 2, 0, -eps])
          cylinder(h = flange_h + 2, d = bolt_hole_d);
    }

    translate([0, 0, flange_h + (total_h - flange_h) * 0.55])
      rotate([0, 90, 0])
        cylinder(h = bd, d = 3.0);
  }
}

flange_coupler();`,
  },
  {
    id: 'robot_chassis_plate',
    title: '对称圆角机器人移动底盘（带轮槽、传感器槽与铜柱阵）',
    keywords: ['底盘', '小车', '车架', '巡检', '机器人底盘', '双层底盘', 'chassis', 'rover'],
    partCode: `module robot_chassis_plate(
  length = 150,
  width = 105,
  thick = 4.0,
  corner_r = 12,
  wheel_slot_l = 66,
  wheel_slot_w = 16,
  pillar_span_x = 100,
  pillar_span_y = 64
) {
  $fn = 48;
  eps = 0.05;
  L = max(90, length);
  W = max(65, width);
  T = max(2.5, thick);
  cr = min(24, max(4, corner_r));

  difference() {
    // 圆角底盘主体板
    linear_extrude(height = T)
      offset(r = cr)
        square([L - cr * 2, W - cr * 2], center = true);

    // 左右两侧车轮避让凹槽
    for (sy = [-1, 1]) {
      translate([-8, sy * (W / 2 - wheel_slot_w / 2 + 1), -eps])
        cube([wheel_slot_l, wheel_slot_w + 2, T + eps * 2], center = false);
    }

    // 左右 TT 电机 T 型卡槽与绑带穿线孔
    for (sy = [-1, 1]) {
      translate([12, sy * (W / 2 - wheel_slot_w - 7), -eps])
        linear_extrude(height = T + eps * 2)
          square([24, 3.6], center = true);
    }

    // 四角上层扩展板 M3 铜柱孔位
    for (sx = [-1, 1], sy = [-1, 1]) {
      translate([sx * pillar_span_x / 2, sy * pillar_span_y / 2, -eps])
        cylinder(h = T + eps * 2, d = 3.3);
    }

    // 中央走线圆角减重窗 + 前置传感器长圆安装腰孔
    translate([16, 0, -eps])
      linear_extrude(height = T + eps * 2)
        offset(r = 5)
          square([28, 22], center = true);

    for (sy = [-14, 14]) {
      translate([L / 2 - 12, sy, -eps])
        hull() {
          translate([0, -4, 0]) cylinder(h = T + eps * 2, d = 3.3);
          translate([0, 4, 0]) cylinder(h = T + eps * 2, d = 3.3);
        }
    }
  }
}`,
    sceneCode: `$fn = 48;

/* [底盘轮廓参数] */
// 底盘总长度 (mm)
length = 150; // [100:2:260]
// 底盘总宽度 (mm)
width = 105; // [75:2:180]
// 底盘板厚 (mm)
thick = 4.0; // [2.5:0.5:8]
// 四角圆弧半径 (mm)
corner_r = 12; // [4:1:25]

/* [电机槽与扩展铜柱] */
// 车轮避让槽长 (mm)
wheel_slot_l = 66; // [45:1:95]
// 车轮避让槽深 (mm)
wheel_slot_w = 15; // [10:1:28]
// 铜柱纵向间距 (mm)
pillar_span_x = 96; // [50:2:200]
// 铜柱横向间距 (mm)
pillar_span_y = 56; // [36:2:120]

module robot_chassis() {
  eps = 0.05;
  difference() {
    linear_extrude(height = thick)
      offset(r = corner_r)
        square([length - corner_r * 2, width - corner_r * 2], center = true);

    // 左右对称车轮槽
    for (sy = [-1, 1]) {
      translate([-6, sy * (width / 2 - wheel_slot_w / 2 + 1), -eps])
        linear_extrude(height = thick + eps * 2)
          offset(r = 2.5)
            square([wheel_slot_l - 5, wheel_slot_w], center = true);

      // 电机安装卡槽
      translate([-6, sy * (width / 2 - wheel_slot_w - 6.5), -eps])
        linear_extrude(height = thick + eps * 2)
          square([24, 3.6], center = true);
    }

    // 四角 M3 铜柱孔位
    for (sx = [-1, 1], sy = [-1, 1]) {
      translate([sx * pillar_span_x / 2, sy * pillar_span_y / 2, -eps])
        cylinder(h = thick + eps * 2, d = 3.3);
    }

    // 中部走线窗与前置传感器安装腰孔
    translate([22, 0, -eps])
      linear_extrude(height = thick + eps * 2)
        offset(r = 5)
          square([26, 22], center = true);

    for (sy = [-13, 13]) {
      translate([length / 2 - 12, sy, -eps])
        hull() {
          translate([0, -3.5, 0]) cylinder(h = thick + eps * 2, d = 3.3);
          translate([0, 3.5, 0]) cylinder(h = thick + eps * 2, d = 3.3);
        }
    }
  }
}

robot_chassis();`,
  },
];

function tokenizeSearchTerms(text: string): string[] {
  const lower = text.toLowerCase();
  const tokens = new Set<string>();
  for (const m of lower.matchAll(/[a-z0-9_.-]{2,}/g)) {
    tokens.add(m[0]);
  }
  const cjkRuns = lower.match(/[\u4e00-\u9fa5]{2,}/g) || [];
  for (const run of cjkRuns) {
    tokens.add(run);
    for (let i = 0; i + 1 < run.length; i++) {
      tokens.add(run.slice(i, i + 2));
    }
    for (let i = 0; i + 2 < run.length; i++) {
      tokens.add(run.slice(i, i + 3));
    }
  }
  return [...tokens];
}

/**
 * Matches hardware/mechanical keywords in the user prompt and returns up to 4
 * concise engineering dimension specs so the LLM uses exact real-world sizes.
 */
export function retrieveHardwareSpecsForPrompt(prompt: string): HardwareSpecEntry[] {
  const lower = prompt.toLowerCase();
  const scored: Array<{ entry: HardwareSpecEntry; score: number }> = [];

  for (const entry of HARDWARE_SPEC_ENTRIES) {
    let score = 0;
    for (const kw of entry.keywords) {
      const kwLower = kw.toLowerCase();
      if (lower.includes(kwLower)) {
        score += kwLower.length >= 4 ? 5 : 3;
      }
    }
    if (score > 0) {
      scored.push({ entry, score });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 4).map((s) => s.entry);
}

/**
 * Dynamically retrieves 1~2 best-matching, Manifold-verified OpenSCAD exemplars
 * from our golden archetypes + built-in parametric parts corpus.
 */
export function retrieveScadExemplarsForPrompt(
  prompt: string,
  mode: 'scene' | 'part' | 'edit',
  maxExamples = 2
): Array<{ title: string; code: string }> {
  if (mode === 'edit') {
    // In edit/fix mode, the user's currentCode IS the primary structural context; skip bulky few-shots
    return [];
  }

  const lower = prompt.toLowerCase();
  const queryTokens = tokenizeSearchTerms(prompt);
  const candidates: Array<{ title: string; code: string; score: number }> = [];

  for (const g of GOLDEN_SCAD_EXEMPLARS) {
    let score = 0;
    for (const kw of g.keywords) {
      if (lower.includes(kw.toLowerCase())) {
        score += kw.length >= 3 ? 8 : 5;
      }
    }
    candidates.push({
      title: g.title,
      code: mode === 'part' ? g.partCode : g.sceneCode,
      score,
    });
  }

  // Also search workspace's built-in verified parametric OpenSCAD parts (compact modules <= 1350 chars)
  const corpusParts: ScadPartFile[] = [...PRESET_SCAD_PARTS, ...ROBOTICS_EXPANSION_SCAD_PARTS];
  const seenFiles = new Set<string>();
  for (const part of corpusParts) {
    if (seenFiles.has(part.file)) continue;
    seenFiles.add(part.file);
    if (part.hole || part.source.length > 1350 || part.source.length < 140) continue;
    if (/\b(?:include|use)\s*</.test(part.source)) continue;

    const hay = `${part.label} ${part.summary || ''} ${part.file.replace(/\.scad$/i, '').replace(/_/g, ' ')}`.toLowerCase();
    let score = 0;
    if (lower.includes(part.label.toLowerCase())) score += 14;
    for (const tok of queryTokens) {
      if (tok.length >= 2 && hay.includes(tok)) {
        score += tok.length >= 3 ? 4 : 2;
      }
    }

    if (score >= 6) {
      let adaptedCode = part.source.trim();
      if (mode === 'scene') {
        const modMatch = /module\s+([A-Za-z_]\w*)\s*\(/.exec(adaptedCode);
        if (modMatch && !new RegExp(`\\b${modMatch[1]}\\s*\\([^)]*\\)\\s*;`).test(adaptedCode.slice(adaptedCode.lastIndexOf('}') + 1))) {
          adaptedCode = `$fn = 48;\n\n${adaptedCode}\n\n${modMatch[1]}();`;
        }
      }
      candidates.push({
        title: `${part.label}（内置水密参数模块参考）`,
        code: adaptedCode,
        score,
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);

  const picked: Array<{ title: string; code: string }> = [];
  for (const c of candidates) {
    if (picked.length >= maxExamples) break;
    if (c.score < 5) break;
    picked.push({ title: c.title, code: c.code });
  }
  return picked;
}

/**
 * Automatically detects the best design profile when the user hasn't locked one,
 * or enriches an existing prompt with concrete engineering specifications.
 */
export function inferBestDesignProfile(prompt: string): ScadDesignProfile {
  const lower = prompt.toLowerCase();
  if (/(外壳|机壳|保护壳|底壳|上盖|盒子|收纳盒|电池仓|esp32|arduino|树莓派|case|enclosure)/.test(lower)) {
    return 'enclosure';
  }
  if (
    /(电机|步进|马达|舵机|轴承|法兰|丝杠|导轨|滑块|卡簧|挡圈|平键|销轴|螺栓|螺钉|螺母|垫圈|弹簧|风扇|联轴器|齿轮|锥齿轮|齿条|带轮|同步带|同步轮|链轮|卡盘|机械爪|夹爪|比色皿|面包板|快装卡箍|文丘里|42byg|57byg|86byg|nema\d*|608|625|600\d|sg90|mg99\d|dn\d+|kf\d+|gear|pulley|coupler|bearing|flange|motor|servo|stepper)/.test(
      lower
    )
  ) {
    return 'mechanical';
  }
  if (/(卡通|机器猫|公仔|摆件|小人|雪人|火箭|塔|造型|多色|连杆机构|四杆|曲柄|robot|figure)/.test(lower)) {
    return 'assembly_art';
  }
  return '3d_print';
}

/**
 * One-click Prompt Engineering Enhancer: expands a short natural-language idea into
 * a complete, parametric OpenSCAD engineering specification while preserving user numbers.
 */
export function enhanceScadPrompt(
  rawPrompt: string,
  mode: 'scene' | 'part' | 'edit',
  profile: ScadDesignProfile
): string {
  const base = rawPrompt.trim();
  if (!base) return '';
  // Avoid double-appending if already enhanced
  if (base.includes('【工程建模规范补充】')) return base;

  const matchedSpecs = retrieveHardwareSpecsForPrompt(base);
  const notes: string[] = [];

  if (matchedSpecs.length > 0) {
    notes.push(
      `参考标准尺寸：${matchedSpecs
        .slice(0, 2)
        .map((s) => s.specText)
        .join(' ')}`
    );
  }

  const hasExplicitMm = /\d+\s*(?:mm|毫米|[x×*]\s*\d+)/i.test(base);
  if (!hasExplicitMm && mode !== 'edit') {
    notes.push('请设定合理的工程毫米尺寸（主体壁厚 ≥ 2.8mm，倒圆角 r = 2~4mm）。');
  }

  if (profile === '3d_print') {
    notes.push('配合孔槽预留 +0.3mm 3D打印装配公差，底面平齐便于无支撑打印，加强筋/凸台与主体重叠 ≥ 0.2mm 确保单一水密连通实体。');
  } else if (profile === 'mechanical') {
    notes.push('包含对称公制安装螺孔、过渡倒角或加强筋，所有核心几何尺寸参数化可调。');
  } else if (profile === 'enclosure') {
    notes.push('保留完整底板与圆角侧壁，内部设 PCB 定位支撑柱，接口开窗彻底贯穿侧壁并附加底部散热孔。');
  } else {
    notes.push('按功能部件拆分子 module 并配合清晰 color() 分色与平滑几何衔接。');
  }

  if (mode === 'scene') {
    notes.push('顶部输出带 /* [分组] */ 与 // [min:step:max] 注释的 OpenSCAD Customizer 参数区。');
  } else if (mode === 'part') {
    notes.push('封装为带完整默认参数值的单一参数化 module，便于滑块实时调参。');
  }

  return `${base}\n\n【工程建模规范补充】${notes.join(' ')}`;
}

export interface ScadPromptPresetCategory {
  id: string;
  label: string;
  items: Array<{
    label: string;
    mode: 'scene' | 'part';
    profile: ScadDesignProfile;
    prompt: string;
  }>;
}

export const SCAD_AI_PROMPT_CATEGORIES: ScadPromptPresetCategory[] = [
  {
    id: 'mounts',
    label: '支架与连接件',
    items: [
      {
        label: 'HC-SR04 超声波支架',
        mode: 'part',
        profile: '3d_print',
        prompt:
          '设计一个 HC-SR04 超声波传感器 L 型安装支架，立板带两个直径 16.4mm 间距 26mm 的探头圆孔，两侧带三角加强筋，圆角底板带 2 个 M3 安装通孔，关键尺寸参数可调。',
      },
      {
        label: 'SG90 舵机云台固定座',
        mode: 'part',
        profile: '3d_print',
        prompt:
          '设计一个 SG90 9g 微型舵机卧式固定安装座，中间留 23.2×12.6mm 矩形机身槽与侧面出线缺口，两侧带间距 27.4mm 的 M2 螺丝固定孔，底部带外延 M3 安装法兰耳。',
      },
      {
        label: 'NEMA17 42步进电机架',
        mode: 'scene',
        profile: 'mechanical',
        prompt:
          '设计一个 NEMA17 42步进电机 L 型加厚安装支架（壁厚 4.5mm），立板带 Ø22.6mm 止口中心孔和 31×31mm 正方形分布的 4×M3 安装孔，两侧带 4mm 厚直角加强筋，底座带 4 条 M4 腰型调节孔。',
      },
      {
        label: '2020 铝型材双肋角码',
        mode: 'part',
        profile: 'mechanical',
        prompt:
          '设计一个欧标 2020 铝型材 90° 直角加强连接角件，长宽各 40mm、宽 18mm、板厚 4.2mm，双侧带三角斜撑加强筋，两翼各带距边 10mm 的 M5 腰型安装槽孔。',
      },
    ],
  },
  {
    id: 'enclosures',
    label: '机壳与电子仓',
    items: [
      {
        label: 'ESP32-S3 散热保护底壳',
        mode: 'scene',
        profile: 'enclosure',
        prompt:
          '设计一个适配 ESP32-S3 开发板（内腔 57×30×14mm，壁厚 2.4mm）的圆角散热保护底壳，带 48×23.5mm 间距的四角空心 PCB 支撑柱、右侧壁 USB-C 胶囊开口及底部条形散热格栅。',
      },
      {
        label: '双节 21700 动力电池托架',
        mode: 'part',
        profile: '3d_print',
        prompt:
          '设计一个双节 21700 锂电池（单节 Ø21.6×71.5mm）并排抗震半包固定仓，中间带尼龙魔术贴绑带穿槽，两端留极片出线口，底部设 4 个 M3 沉头安装孔。',
      },
      {
        label: '0.96寸 OLED 斜面仪表座',
        mode: 'scene',
        profile: 'enclosure',
        prompt:
          '设计一个桌面 45° 仰角 0.96寸 OLED 屏幕（PCB 27.5×27.5mm，视窗 25×14mm，孔距 23.5×23.5mm）展示外壳底座，背面带排线穿线孔，底板四角圆润稳固。',
      },
    ],
  },
  {
    id: 'transmissions',
    label: '齿轮与机械传动',
    items: [
      {
        label: 'D型轴法兰刚性联轴器',
        mode: 'part',
        profile: 'mechanical',
        prompt:
          '设计一个机械法兰联轴器，底部法兰外径 32mm 厚 4.5mm（PCD 23mm 均布 4×M3 通孔），上部轴毂外径 16mm 总高 18mm，中心 6.2mm D 型电机轴孔（扁位切深 0.6mm）并带侧面 M3 紧定顶丝孔。',
      },
      {
        label: '参数化模数直齿轮',
        mode: 'part',
        profile: 'mechanical',
        prompt:
          '设计一个参数化模数直齿轮模块 spur_gear(teeth=20, mod=2.0, thickness=8, bore_d=5.2, hub_d=14, hub_h=4)，含渐开线近似梯形轮齿阵列、单侧加厚轴毂与侧面 M3 顶丝孔。',
      },
      {
        label: '608ZZ 轴承立式带座枕块',
        mode: 'scene',
        profile: 'mechanical',
        prompt:
          '设计一个 608ZZ 滚珠轴承（外径 22.25mm、内径 8mm、厚 7mm）立式轴承座（Pillow Block），中心高 18mm，轴承孔背面带 Ø19mm 限位挡肩，两侧翼板带 M4 安装腰型孔与加强过渡。',
      },
    ],
  },
  {
    id: 'robotics',
    label: '机器人底盘与实用件',
    items: [
      {
        label: '双轮差速机器人底盘',
        mode: 'scene',
        profile: '3d_print',
        prompt:
          '设计一个 150×105×4mm 圆角机器人移动小车底盘，带左右对称车轮避让槽（66×15mm）和 TT 电机安装卡槽、四角 M3 铜柱孔阵、中央走线减重圆角窗及前端传感器安装腰孔。',
      },
      {
        label: '360° 激光雷达防撞护塔',
        mode: 'part',
        profile: '3d_print',
        prompt:
          '设计一个 360° 激光雷达四柱高架防撞护罩塔座（跨度 58mm，总高 42mm），底板带中央 Ø18mm 走线孔与四角 M3 安装孔，四根斜角立柱避开正前向扫描区并连接顶部防撞圆环盖。',
      },
      {
        label: '桌面多线位卡扣理线器',
        mode: 'scene',
        profile: '3d_print',
        prompt:
          '设计一个桌面 5 槽弹性卡口数据线理线座（总长 86mm、深 22mm、高 14mm），圆角底座配 5 个 Ø6.5mm 圆腔 + 顶部 4.4mm 缩口防脱卡唇，参数可调线槽数量与线径。',
      },
    ],
  },
];
