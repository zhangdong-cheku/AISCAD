import type { ScadPartFile } from './scadLibrary';

/**
 * 创客机器人底盘、铝型材结构与航模电源扩展元件包（14 款全水密参数化模块）
 */
export const ROBOTICS_EXPANSION_SCAD_PARTS: ScadPartFile[] = [
  {
    file: 'aluminium_2020_extrusion.scad',
    label: '2020 欧标铝型材段',
    icon: 'tube',
    category: 'struct',
    libraryPack: 'native',
    dimsHint: '20×20×80 mm',
    summary: '欧标 2020 四面 T/V 槽工业铝型材，含中心 Ø5mm 攻丝孔与四角导圆，支持任意长度拉伸',
    source: `// 欧标 2020 四向 T 槽工业铝型材
module aluminium_2020_extrusion(size=20, len=80, slot_w=6.2, slot_inner=11.2, bore_d=5.0) {
  s = max(16, size);
  l = max(10, len);
  sw = min(s * 0.36, max(4, slot_w));
  si = min(s * 0.62, max(sw + 2, slot_inner));
  lip = 1.8;
  depth = 5.6;
  linear_extrude(height=l, center=true, convexity=8)
    difference() {
      offset(r=1.2, $fn=20)
        square([s - 2.4, s - 2.4], center=true);
      circle(d=bore_d, $fn=28);
      for (ang = [0, 90, 180, 270])
        rotate([0, 0, ang]) {
          translate([s / 2 - lip / 2 + 0.1, 0])
            square([lip + 0.4, sw], center=true);
          translate([s / 2 - lip - (depth - lip) / 2, 0])
            square([depth - lip + 0.1, si], center=true);
        }
    }
}
`,
  },
  {
    file: 'corner_gusset_2020.scad',
    label: '2020 直角压铸角件',
    icon: 'bracket',
    category: 'struct',
    libraryPack: 'native',
    dimsHint: '20×20×17 mm',
    summary: '2020 铝型材专用三角加强肋压铸直角连接件，双翼带 M5 腰型调节孔与防旋转定位凸舌',
    source: `// 2020 铝型材直角加强压铸角件
module corner_gusset_2020(leg=20, width=17, thick=4.2, rib_t=3.4, slot_d=5.4) {
  lg = max(15, leg);
  w = max(10, width);
  t = max(2.6, thick);
  rt = min(w * 0.4, max(2.2, rib_t));
  translate([-lg / 2, 0, -lg / 2])
    difference() {
      union() {
        // 底翼与立翼
        cube([lg, w, t], center=false);
        translate([0, -w / 2, 0])
          cube([t, w, lg], center=false);
        // 双侧三角斜撑加强肋
        for (sy = [-w / 2, w / 2 - rt])
          translate([0, sy, 0])
            rotate([90, 0, 0])
              translate([0, 0, -rt])
                linear_extrude(height=rt)
                  polygon([[t - 0.2, t - 0.2], [lg - 1.5, t - 0.2], [t - 0.2, lg - 1.5]]);
      }
      // 修正底翼居中对齐
      translate([-2, -w * 2, -2]) cube([lg + 4, w * 1.5, lg + 4]);
    }
}
`,
  },
  {
    file: 'mecanum_wheel_hub.scad',
    label: '麦克纳姆全向轮毂',
    icon: 'gear',
    category: 'drive',
    libraryPack: 'native',
    dimsHint: 'Ø60×26 mm',
    summary: '45° 斜交鼓形辊子麦克纳姆全向移动轮总成（含双侧分叉轮盘、8 颗斜向腰鼓辊与中心 D 型轴毂）',
    source: `// 45度斜置鼓形辊子麦克纳姆轮总成
module mecanum_wheel_hub(wheel_d=60, width=26, rollers=8, roller_d=11.5, bore_d=6.0) {
  wd = max(42, wheel_d);
  w = max(18, width);
  n = max(6, round(rollers));
  rd = min(wd * 0.24, max(7, roller_d));
  orbit_r = wd / 2 - rd * 0.46;
  difference() {
    union() {
      // 中心传动轴毂与双侧辐盘
      cylinder(h=w * 0.78, d=wd * 0.44, center=true, $fn=36);
      for (sz = [-1, 1])
        translate([0, 0, sz * (w * 0.34)])
          cylinder(h=2.6, d=wd * 0.72, center=true, $fn=40);
      // 45° 斜交腰鼓辊子阵列
      for (i = [0 : n - 1])
        rotate([0, 0, i * 360 / n])
          translate([orbit_r, 0, 0])
            rotate([45, 0, 0]) {
              cylinder(h=w * 0.42, d1=rd * 0.78, d2=rd, center=true, $fn=24);
              translate([0, 0, w * 0.21])
                cylinder(h=w * 0.42, d1=rd, d2=rd * 0.78, center=true, $fn=24);
            }
    }
    cylinder(h=w + 4, d=bore_d, center=true, $fn=28);
  }
}
`,
  },
  {
    file: 'omni_wheel_frame.scad',
    label: '双排正交全向轮盘',
    icon: 'gear',
    category: 'drive',
    libraryPack: 'native',
    dimsHint: 'Ø58×22 mm',
    summary: '双排错位正交切向辊全向轮（Omni-Wheel），支持竞赛底盘三轮/四轮全向矢量运动建模',
    source: `// 双排错位切向小辊全向轮
module omni_wheel_frame(wheel_d=58, width=22, rollers=6, roller_d=11, bore_d=5.2) {
  wd = max(40, wheel_d);
  w = max(16, width);
  n = max(4, round(rollers));
  rd = min(wd * 0.24, max(6.5, roller_d));
  orbit_r = wd / 2 - rd * 0.45;
  difference() {
    union() {
      cylinder(h=w, d=wd * 0.48, center=true, $fn=36);
      cylinder(h=3.2, d=wd * 0.78, center=true, $fn=44);
      for (row = [-1, 1])
        rotate([0, 0, row > 0 ? 0 : 180 / n])
          translate([0, 0, row * w * 0.23])
            for (i = [0 : n - 1])
              rotate([0, 0, i * 360 / n])
                translate([orbit_r, 0, 0])
                  rotate([90, 0, 0])
                    hull() {
                      cylinder(h=wd * 0.16, d=rd, center=true, $fn=22);
                      cylinder(h=wd * 0.24, d=rd * 0.76, center=true, $fn=22);
                    }
    }
    cylinder(h=w + 4, d=bore_d, center=true, $fn=28);
    for (a = [0 : 90 : 270])
      rotate([0, 0, a])
        translate([wd * 0.15, 0, 0])
          cylinder(h=w + 4, d=3.2, center=true, $fn=20);
  }
}
`,
  },
  {
    file: 'tank_track_link.scad',
    label: '履带工程车链节板',
    icon: 'plate',
    category: 'drive',
    libraryPack: 'native',
    dimsHint: '38×22×9 mm',
    summary: '销轴铰接式机器人履带板链节，带防滑人字履带齿、前后互锁耳轴孔及主动轮啮合槽',
    source: `// 销轴铰接式履带机器人链节板
module tank_track_link(width=38, pitch=16, thick=4.2, pin_d=2.4, grouser_h=3.2) {
  w = max(24, width);
  p = max(12, pitch);
  t = max(2.8, thick);
  pd = max(1.6, pin_d);
  kr = t * 0.78;
  difference() {
    union() {
      cube([w, p, t], center=true);
      // 底部防滑履刺
      for (sy = [-p * 0.26, p * 0.26])
        translate([0, sy, -t / 2 - grouser_h / 2 + 0.2])
          cube([w - 2, 2.6, grouser_h], center=true);
      // 前端三耳铰链筒
      for (sx = [-w * 0.34, 0, w * 0.34])
        translate([sx, p / 2, 0])
          rotate([0, 90, 0])
            cylinder(h=w * 0.18, r=kr, center=true, $fn=24);
      // 后端双耳铰链筒（与下一节交错啮合）
      for (sx = [-w * 0.17, w * 0.17])
        translate([sx, -p / 2, 0])
          rotate([0, 90, 0])
            cylinder(h=w * 0.18, r=kr, center=true, $fn=24);
    }
    // 前后插销通孔
    for (sy = [-p / 2, p / 2])
      translate([0, sy, 0])
        rotate([0, 90, 0])
          cylinder(h=w + 4, d=pd, center=true, $fn=22);
    // 中央链轮齿啮合窗
    cube([w * 0.14, p * 0.42, t + grouser_h * 2 + 2], center=true);
  }
}
`,
  },
  {
    file: 'esp32_cam_housing.scad',
    label: 'ESP32-CAM 视觉机壳',
    icon: 'cpu',
    category: 'enclosure',
    libraryPack: 'native',
    dimsHint: '46×33×21 mm',
    summary: 'ESP32-CAM + OV2640 摄像头一体化防护前壳，含 Ø8.5mm 镜头遮光筒、TF 卡插槽口与底部三脚架耳',
    source: `// ESP32-CAM + OV2640 机器视觉摄像头防护壳
module esp32_cam_housing(inner_w=41, inner_d=28, inner_h=15, wall=2.4, lens_d=8.6) {
  iw = max(36, inner_w);
  id = max(25, inner_d);
  ih = max(11, inner_h);
  wl = max(1.8, wall);
  ow = iw + wl * 2;
  od = id + wl * 2;
  oh = ih + wl;
  difference() {
    union() {
      // 圆角外壳主体
      linear_extrude(height=oh, center=true)
        offset(r=3.2, $fn=28)
          square([ow - 6.4, od - 6.4], center=true);
      // 顶面 OV2640 镜头遮光防炫凸筒
      translate([iw * 0.18, 0, oh / 2 + 2.4])
        cylinder(h=5.0, d=lens_d + 5.6, center=true, $fn=36);
      // 底部云台单耳铰座
      translate([0, -od / 2 - 3.5, -oh / 2 + 4.5])
        cube([8, 8, 9], center=true);
    }
    // 内部电路板腔体（底面开口）
    translate([0, 0, -wl / 2 - 0.1])
      linear_extrude(height=ih + 0.3, center=true)
        offset(r=1.4, $fn=20)
          square([iw - 2.8, id - 2.8], center=true);
    // 镜头通光圆孔 + 闪光灯窗口
    translate([iw * 0.18, 0, oh / 2])
      cylinder(h=16, d=lens_d, center=true, $fn=32);
    translate([-iw * 0.22, id * 0.24, oh / 2])
      cylinder(h=10, d=4.6, center=true, $fn=24);
    // 侧壁 MicroSD TF 卡插槽开口
    translate([ow / 2, 0, -1])
      cube([wl * 3, 15, 3.2], center=true);
    // 底部铰座 M3 穿钉孔
    translate([0, -od / 2 - 3.5, -oh / 2 + 4.5])
      rotate([0, 90, 0])
        cylinder(h=14, d=3.2, center=true, $fn=22);
  }
}
`,
  },
  {
    file: 'lidar_turret_mount.scad',
    label: '激光雷达防撞护塔座',
    icon: 'sensor',
    category: 'sensor',
    libraryPack: 'native',
    dimsHint: '64×64×42 mm',
    summary: 'LD06 / RPLIDAR 360° 激光雷达高架防撞护罩塔座，四立柱无死角激光视窗 + 底盘四孔安装法兰',
    source: `// 360° 激光雷达四柱防撞保护塔座
module lidar_turret_mount(span=56, height=40, ring_t=3.6, pillar_d=5.5, mount_hole=3.4) {
  sp = max(42, span);
  h = max(26, height);
  rt = max(2.4, ring_t);
  pd = max(4.0, pillar_d);
  difference() {
    union() {
      // 底盘圆角安装底板
      translate([0, 0, -h / 2 + rt / 2])
        linear_extrude(height=rt, center=true)
          offset(r=5, $fn=28)
            square([sp - 2, sp - 2], center=true);
      // 顶部防撞护环盖
      translate([0, 0, h / 2 - rt / 2])
        cylinder(h=rt, d=sp + 4, center=true, $fn=48);
      // 四角立柱避开正前向激光扫描扇区
      for (ang = [45, 135, 225, 315])
        rotate([0, 0, ang])
          translate([sp * 0.44, 0, 0])
            cylinder(h=h - rt * 0.4, d=pd, center=true, $fn=24);
    }
    // 底座中央走线孔与四角底盘固定螺孔
    translate([0, 0, -h / 2 + rt / 2]) {
      cylinder(h=rt + 4, d=18, center=true, $fn=32);
      for (sx = [-1, 1], sy = [-1, 1])
        translate([sx * (sp * 0.38), sy * (sp * 0.38), 0])
          cylinder(h=rt + 4, d=mount_hole, center=true, $fn=20);
    }
    // 顶部减重观察孔
    translate([0, 0, h / 2 - rt / 2])
      cylinder(h=rt + 4, d=sp * 0.56, center=true, $fn=40);
  }
}
`,
  },
  {
    file: 'xt60_panel_mount.scad',
    label: 'XT60 动力电源面板座',
    icon: 'bracket',
    category: 'wiring',
    libraryPack: 'native',
    dimsHint: '34×16×14 mm',
    summary: '航模/机器人 XT60E-M 大电流锂电插座机壳固定座，含防呆倒角D型插槽与双翼 M3 沉孔耳',
    source: `// XT60 大电流动力电源插座面板固定座
module xt60_panel_mount(flange_w=34, body_d=14, xt_w=15.8, xt_h=8.3, hole_span=25, screw_d=3.2) {
  fw = max(28, flange_w);
  bd = max(10, body_d);
  xw = max(14, xt_w);
  xh = max(7.5, xt_h);
  hs = min(fw - 6, max(20, hole_span));
  difference() {
    union() {
      // 面板法兰耳板
      translate([0, 0, -bd / 2 + 2])
        linear_extrude(height=4, center=true)
          offset(r=2.5, $fn=24)
            square([fw - 5, xh + 3], center=true);
      // XT60 护套包络体
      linear_extrude(height=bd, center=true)
        offset(r=2.2, $fn=24)
          square([xw, xh], center=true);
    }
    // XT60 防呆单侧切角内孔
    linear_extrude(height=bd + 4, center=true)
      polygon([
        [-xw / 2, -xh / 2],
        [xw / 2 - 2.6, -xh / 2],
        [xw / 2, -xh / 2 + 2.6],
        [xw / 2, xh / 2 - 2.6],
        [xw / 2 - 2.6, xh / 2],
        [-xw / 2, xh / 2]
      ]);
    // 两侧 M3 安装通孔
    for (sx = [-1, 1])
      translate([sx * hs / 2, 0, -bd / 2 + 2])
        cylinder(h=10, d=screw_d, center=true, $fn=22);
  }
}
`,
  },
  {
    file: 'battery_21700_dual_sled.scad',
    label: '双节 21700 动力电池仓',
    icon: 'rounded-box',
    category: 'enclosure',
    libraryPack: 'native',
    dimsHint: '78×48×18 mm',
    summary: '双节 21700 大容量锂电池并排半包托架（兼容 18650 调参），含魔术贴绑带槽、极片嵌槽与底座安装孔',
    source: `// 双节 21700 / 18650 锂电池组半包抗震固定仓
module battery_21700_dual_sled(cell_len=71.5, cell_d=21.6, wall=2.8, strap_w=12) {
  cl = max(50, cell_len);
  cd = max(16, cell_d);
  wl = max(2.0, wall);
  pitch = cd + 2.0;
  total_w = cl + wl * 2 + 2;
  total_d = pitch * 2 + wl * 2;
  total_h = cd * 0.72 + wl;
  difference() {
    linear_extrude(height=total_h, center=true)
      offset(r=3, $fn=24)
        square([total_w - 6, total_d - 6], center=true);
    // 双电芯圆弧卧槽
    for (sy = [-pitch / 2, pitch / 2])
      translate([0, sy, total_h / 2 - cd * 0.16])
        rotate([0, 90, 0])
          cylinder(h=cl, d=cd, center=true, $fn=36);
    // 中部尼龙魔术贴扎带穿槽
    translate([0, 0, -total_h / 2 + wl * 0.65])
      cube([strap_w, total_d + 4, 2.6], center=true);
    // 底部 4×M3 固定沉头孔
    for (sx = [-cl * 0.3, cl * 0.3], sy = [-pitch / 2, pitch / 2])
      translate([sx, sy, -total_h / 2])
        cylinder(h=wl * 3, d=3.2, center=true, $fn=20);
  }
}
`,
  },
  {
    file: 'gt2_belt_clamp.scad',
    label: 'GT2 同步带齿形压块',
    icon: 'plate',
    category: 'drive',
    libraryPack: 'native',
    dimsHint: '28×14×8.5 mm',
    summary: '2mm 齿距 GT2 开口同步带防打滑齿形压紧固定座，适用 3D 打印机与直线模组滑台锚定',
    source: `// GT2 2mm 齿距同步带齿形压紧块
module gt2_belt_clamp(len=28, width=14, h=8.5, belt_w=6.5, pitch=2.0, screw_d=3.2) {
  l = max(18, len);
  w = max(11, width);
  hh = max(6, h);
  bw = min(w - 3, max(4, belt_w));
  teeth_n = floor((l - 2) / pitch);
  difference() {
    union() {
      linear_extrude(height=hh, center=true)
        offset(r=2, $fn=20)
          square([l - 4, w - 4], center=true);
    }
    // 顶部皮带嵌入槽与啮合齿槽保留肋
    translate([0, 0, hh / 2 - 1.1])
      cube([l + 2, bw, 2.4], center=true);
    for (i = [0 : teeth_n - 1])
      translate([(-teeth_n / 2 + i + 0.5) * pitch, 0, hh / 2 - 2.3])
        cube([pitch * 0.52, bw + 0.4, 1.4], center=true);
    // 左右锁紧螺丝孔
    for (sx = [-l * 0.32, l * 0.32])
      translate([sx, 0, 0])
        cylinder(h=hh + 4, d=screw_d, center=true, $fn=20);
  }
}
`,
  },
  {
    file: 'd_shaft_coupler.scad',
    label: '双缝刚性夹紧联轴器',
    icon: 'bearing',
    category: 'drive',
    libraryPack: 'native',
    dimsHint: 'Ø19×25 mm (5→8mm)',
    summary: '步进电机 5mm 轴转 T8 丝杠 8mm 轴双端开口抱紧式联轴器，含中间弹性减振隔槽与横向夹紧螺孔',
    source: `// 步进电机转丝杠双端开口夹紧联轴器
module d_shaft_coupler(outer_d=19, len=25, bore_bot=5.0, bore_top=8.0, slit_w=1.4, clamp_screw=3.0) {
  od = max(14, outer_d);
  l = max(18, len);
  bb = min(od - 5, max(3, bore_bot));
  bt = min(od - 5, max(3, bore_top));
  difference() {
    cylinder(h=l, d=od, center=true, $fn=44);
    // 下半段电机轴孔 + 上半段丝杠轴孔
    translate([0, 0, -l / 4 - 0.5])
      cylinder(h=l / 2 + 1.5, d=bb, center=true, $fn=32);
    translate([0, 0, l / 4 + 0.5])
      cylinder(h=l / 2 + 1.5, d=bt, center=true, $fn=32);
    // 上下纵向夹紧切缝
    translate([od / 4, 0, -l / 4])
      cube([od / 2 + 2, slit_w, l * 0.44], center=true);
    translate([od / 4, 0, l / 4])
      cube([od / 2 + 2, slit_w, l * 0.44], center=true);
    // 中段横向退刀切槽增强同心柔性
    translate([-od * 0.18, 0, 0])
      cube([od * 0.72, od + 2, 1.5], center=true);
    // 上下两颗横向抱紧螺丝孔
    for (sz = [-l * 0.28, l * 0.28])
      translate([od * 0.27, 0, sz])
        rotate([90, 0, 0])
          cylinder(h=od + 4, d=clamp_screw, center=true, $fn=22);
  }
}
`,
  },
  {
    file: 'heatsink_fin_block.scad',
    label: '多鳍片铝合金散热器',
    icon: 'plate',
    category: 'hardware',
    libraryPack: 'native',
    dimsHint: '40×40×14 mm',
    summary: '功率驱动芯片 / 固态继电器 / 树莓派参数化多鳍片梳状挤压铝散热块，含对角螺丝安装耳孔',
    source: `// 多鳍片梳状挤压散热块
module heatsink_fin_block(w=40, d=40, h=14, base_h=3.2, fins=9, fin_t=1.6) {
  bw = max(16, w);
  bd = max(16, d);
  bh = max(6, h);
  bs = min(bh * 0.45, max(1.8, base_h));
  fn = max(3, round(fins));
  ft = min((bw / fn) * 0.65, max(1.0, fin_t));
  pitch = (bw - ft) / max(1, fn - 1);
  difference() {
    union() {
      translate([0, 0, -bh / 2 + bs / 2])
        cube([bw, bd, bs], center=true);
      for (i = [0 : fn - 1])
        translate([-bw / 2 + ft / 2 + i * pitch, 0, bs / 2])
          cube([ft, bd, bh - bs], center=true);
    }
    // 中心气流扰流横槽
    translate([0, 0, bs + (bh - bs) * 0.25])
      cube([bw + 2, 2.4, bh], center=true);
  }
}
`,
  },
  {
    file: 'camera_ball_joint.scad',
    label: '球头云台万向调节座',
    icon: 'standoff',
    category: 'struct',
    libraryPack: 'native',
    dimsHint: 'Ø34×26 mm',
    summary: '弹性四瓣抱球卡扣万向云台底座（Cradle Socket），可调节球头直径与开口张角，适合传感器俯仰对准',
    source: `// 弹性四瓣开口抱球万向调节底座
module camera_ball_joint(base_d=34, ball_d=14, cup_wall=2.8, base_t=3.5, slit_w=1.8, screw_d=3.2) {
  bd = max(24, base_d);
  bl = max(9, ball_d);
  cw = max(2.0, cup_wall);
  cup_r = bl / 2 + cw;
  total_h = base_t + bl * 0.88;
  translate([0, 0, -total_h / 2])
    difference() {
      union() {
        cylinder(h=base_t, d=bd, $fn=44);
        translate([0, 0, base_t + bl * 0.42])
          sphere(r=cup_r, $fn=36);
        cylinder(h=base_t + bl * 0.42, r1=cup_r + 1.5, r2=cup_r, $fn=36);
      }
      // 削平底面并切掉球碗上沿以实现约 125° 卡扣包角
      translate([0, 0, -cup_r])
        cylinder(h=cup_r, r=bd, $fn=24);
      translate([0, 0, base_t + bl * 0.78])
        cylinder(h=cup_r * 2, r=cup_r + 2, $fn=32);
      // 内部精密球窝腔
      translate([0, 0, base_t + bl * 0.42])
        sphere(d=bl + 0.3, $fn=36);
      // 十字四瓣弹性变形开槽
      for (ang = [0, 90])
        rotate([0, 0, ang])
          translate([0, 0, base_t + bl * 0.56])
            cube([cup_r * 2.4, slit_w, bl * 0.75], center=true);
      // 底盘双侧安装螺孔
      for (sx = [-1, 1])
        translate([sx * (bd * 0.36), 0, -1])
          cylinder(h=base_t + 4, d=screw_d, $fn=20);
    }
}
`,
  },
  {
    file: 't_slot_drop_nut_hole.scad',
    label: '2020 型材 T 槽挖孔',
    icon: 'slot',
    category: 'hole',
    libraryPack: 'native',
    dimsHint: '11.4×6.4×30 mm 挖孔',
    hole: true,
    summary: '一键在联接板或打印滑块上挖出欧标 2020 铝型材 T 型燕尾导向槽（布尔差集挖孔件）',
    source: `// 2020 铝型材 T 型滑槽布尔差集挖孔模具
module t_slot_drop_nut_hole(len=30, neck_w=6.4, head_w=11.4, neck_h=2.0, head_h=3.8) {
  l = max(8, len);
  nw = max(4, neck_w);
  hw = max(nw + 2, head_w);
  nh = max(1.2, neck_h);
  hh = max(2.0, head_h);
  th = nh + hh;
  linear_extrude(height=l, center=true)
    union() {
      translate([0, th / 2 - nh / 2])
        square([nw, nh + 0.2], center=true);
      translate([0, -th / 2 + hh / 2])
        square([hw, hh], center=true);
    }
}
`,
  },
];
