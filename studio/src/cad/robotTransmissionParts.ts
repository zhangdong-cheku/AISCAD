import type { ScadPartFile } from './scadLibrary';

/**
 * 26 parametric OpenSCAD parts powering the 20 Robot Mechanical Transmission lessons
 * (机械传动 20 讲), grouped under the dedicated 「机器人传动」 category in the 3D Parts Library.
 */
export const ROBOT_TRANSMISSION_PARTS: ScadPartFile[] = [
  {
    file: 'rt_spur_gear.scad',
    label: '直齿轮 (模数可调)',
    icon: 'gear',
    category: 'robot_drive',
    dimsHint: 'Z16 m2 H8',
    defaultZ: 4,
    summary: '第01讲 直齿轮传动：参数化渐开线近似直齿轮，可调齿数、模数、厚度与中心孔径。',
    source: `module rt_spur_gear(teeth=16, mod=2.0, thickness=8, bore=5) {
  pitch_r = teeth * mod / 2;
  root_r = max(bore/2 + 1.5, pitch_r - 1.15 * mod);
  tip_r = pitch_r + 0.9 * mod;
  tooth_w = mod * 1.45;
  difference() {
    union() {
      cylinder(h=thickness, r=root_r, center=true, $fn=max(32, teeth*2));
      for (i = [0 : teeth - 1]) {
        rotate([0, 0, i * 360 / teeth])
          translate([root_r - 0.3, 0, 0])
            linear_extrude(height=thickness, center=true)
              polygon([
                [0, -tooth_w * 0.56],
                [tip_r - root_r + 0.3, -tooth_w * 0.28],
                [tip_r - root_r + 0.3, tooth_w * 0.28],
                [0, tooth_w * 0.56]
              ]);
      }
      cylinder(h=thickness + 2, r=min(root_r - 0.8, bore/2 + 3.5), center=true, $fn=32);
    }
    cylinder(h=thickness + 6, d=bore, center=true, $fn=28);
  }
}
`,
  },
  {
    file: 'rt_bevel_gear.scad',
    label: '90° 锥齿轮',
    icon: 'gear',
    category: 'robot_drive',
    dimsHint: 'Z18 R20 H11',
    defaultZ: 5.5,
    summary: '第02讲 锥齿轮传动：45° 节锥角直/斜锥齿轮，用于 90° 正交转轴换向传动。',
    source: `module rt_bevel_gear(teeth=18, r_outer=20, height=11, bore=5) {
  r_top = r_outer * 0.52;
  difference() {
    union() {
      cylinder(h=height, r1=r_outer * 0.88, r2=r_top * 0.88, center=true, $fn=max(32, teeth*2));
      for (i = [0 : teeth - 1]) {
        rotate([0, 0, i * 360 / teeth])
          hull() {
            translate([r_outer * 0.82, 0, -height/2 + 1.4])
              cube([r_outer * 0.24, (2 * 3.1416 * r_outer / teeth) * 0.42, 2.4], center=true);
            translate([r_top * 0.82, 0, height/2 - 1.2])
              cube([r_top * 0.24, (2 * 3.1416 * r_top / teeth) * 0.40, 2.0], center=true);
          }
      }
      translate([0, 0, -height/2 - 2]) cylinder(h=4, r=min(r_top, bore/2 + 4), center=true, $fn=32);
    }
    cylinder(h=height + 10, d=bore, center=true, $fn=28);
  }
}
`,
  },
  {
    file: 'rt_worm_shaft.scad',
    label: '螺旋蜗杆',
    icon: 'gear',
    category: 'robot_drive',
    dimsHint: 'R6 L40 P4',
    defaultZ: 8,
    summary: '第03讲 蜗轮蜗杆：单头螺旋蜗杆轴，可实现大减速比。',
    source: `module rt_worm_shaft(r=6, length=40, pitch=4, bore=4) {
  turns = max(1, floor((length - 8) / max(0.1, pitch)));
  rotate([0, 90, 0])
  difference() {
    union() {
      cylinder(h=length, r=r * 0.72, center=true, $fn=32);
      linear_extrude(height=turns*pitch, twist=-360*turns, slices=turns*24, center=true, convexity=12)
        polygon(concat([[0,0]], [for(a=[-52:13:52]) [r*cos(a), r*sin(a)]]));
    }
    cylinder(h=length + 4, d=bore, center=true, $fn=24);
  }
}
`,
  },
  {
    file: 'rt_worm_wheel.scad',
    label: '蜗轮',
    icon: 'gear',
    category: 'robot_drive',
    dimsHint: 'Z20 R20 H10',
    defaultZ: 5,
    summary: '第03讲 蜗轮蜗杆：与蜗杆垂直啮合的凹弧面斜齿蜗轮。',
    source: `module rt_worm_wheel(teeth=20, r=20, thickness=10, bore=6) {
  difference() {
    union() {
      cylinder(h=thickness, r=r - 1.8, center=true, $fn=48);
      for (i = [0 : teeth - 1]) {
        rotate([0, 0, i * 360 / teeth])
          translate([r - 1.0, 0, 0])
            rotate([14, 0, 0])
              cube([3.2, (2 * 3.1416 * r / teeth) * 0.45, thickness * 0.92], center=true);
      }
      cylinder(h=thickness + 3, r=bore/2 + 4, center=true, $fn=32);
    }
    cylinder(h=thickness + 8, d=bore, center=true, $fn=28);
  }
}
`,
  },
  {
    file: 'rt_universal_yoke.scad',
    label: '万向节叉头',
    icon: 'gear',
    category: 'robot_drive',
    dimsHint: 'W16 L24',
    defaultZ: 8,
    summary: '第04讲 万向节：U 型万向节端叉，带销轴孔与输入/输出传动轴。',
    source: `module rt_universal_yoke(shaft_r=4.2, yoke_w=16, length=24) {
  difference() {
    union() {
      translate([-length/2, 0, 0]) rotate([0, 90, 0]) cylinder(h=length * 0.65, r=shaft_r, center=true, $fn=28);
      translate([-3, 0, 0]) cube([6, yoke_w, yoke_w * 0.62], center=true);
      for (sy = [-1, 1]) {
        translate([4, sy * (yoke_w/2 - 2.2), 0])
          hull() {
            translate([-5, 0, 0]) cube([4, 4.2, yoke_w * 0.62], center=true);
            translate([5, 0, 0]) rotate([90, 0, 0]) cylinder(h=4.2, r=5.2, center=true, $fn=28);
          }
      }
    }
    translate([9, 0, 0]) rotate([90, 0, 0]) cylinder(h=yoke_w + 4, r=2.6, center=true, $fn=24);
  }
}
`,
  },
  {
    file: 'rt_universal_spider.scad',
    label: '万向节十字轴',
    icon: 'gear',
    category: 'robot_drive',
    dimsHint: 'Span18 D5',
    defaultZ: 8,
    summary: '第04讲 万向节：连接主/从动叉头并允许两轴成夹角摆动的十字销轴。',
    source: `module rt_universal_spider(span=18, pin_r=2.4) {
  union() {
    sphere(r=pin_r * 1.65, $fn=28);
    rotate([90, 0, 0]) cylinder(h=span, r=pin_r, center=true, $fn=24);
    cylinder(h=span, r=pin_r, center=true, $fn=24);
  }
}
`,
  },
  {
    file: 'rt_timing_pulley.scad',
    label: '同步带轮 (带挡边)',
    icon: 'gear',
    category: 'robot_drive',
    dimsHint: 'Z20 R14 W8',
    defaultZ: 6,
    summary: '第05讲 同步带传动：带双侧防脱挡边与齿槽的同步带轮，无打滑精准传动。',
    source: `module rt_timing_pulley(teeth=20, r=14, belt_w=8, bore=5) {
  difference() {
    union() {
      cylinder(h=belt_w, r=r, center=true, $fn=max(36, teeth*2));
      for (sz = [-1, 1])
        translate([0, 0, sz * (belt_w/2 + 0.9)])
          cylinder(h=1.8, r=r + 2.4, center=true, $fn=48);
      for (i = [0 : teeth - 1])
        rotate([0, 0, i * 360 / teeth])
          translate([r - 0.1, 0, 0])
            cube([1.4, (2 * 3.1416 * r / teeth) * 0.42, belt_w], center=true);
      cylinder(h=belt_w + 5, r=bore/2 + 3.5, center=true, $fn=28);
    }
    cylinder(h=belt_w + 10, d=bore, center=true, $fn=28);
  }
}
`,
  },
  {
    file: 'rt_timing_belt.scad',
    label: '闭合同步带',
    icon: 'gear',
    category: 'robot_drive',
    dimsHint: 'C56 R12/20',
    defaultZ: 6,
    summary: '第05讲 同步带传动：连接两只平行同步带轮的闭合带环。',
    source: `module rt_timing_belt(dist=56, r1=12, r2=20, width=7) {
  linear_extrude(height=width, center=true)
    difference() {
      hull() {
        translate([-dist/2, 0]) circle(r=r1 + 2.0, $fn=48);
        translate([dist/2, 0]) circle(r=r2 + 2.0, $fn=48);
      }
      hull() {
        translate([-dist/2, 0]) circle(r=r1 + 0.3, $fn=48);
        translate([dist/2, 0]) circle(r=r2 + 0.3, $fn=48);
      }
    }
}
`,
  },
  {
    file: 'rt_sprocket.scad',
    label: '滚子链轮',
    icon: 'gear',
    category: 'robot_drive',
    dimsHint: 'Z14 R16 H4',
    defaultZ: 5,
    summary: '第06讲 链传动：用于与滚子链条啮合传递大扭矩的尖齿链轮。',
    source: `module rt_sprocket(teeth=14, r=16, thickness=4, bore=5) {
  difference() {
    union() {
      cylinder(h=thickness, r=r - 2.2, center=true, $fn=40);
      for (i = [0 : teeth - 1]) {
        rotate([0, 0, i * 360 / teeth])
          translate([r - 2.4, 0, 0])
            linear_extrude(height=thickness, center=true)
              polygon([[0, -2.1], [3.6, -0.7], [3.6, 0.7], [0, 2.1]]);
      }
      cylinder(h=thickness + 4, r=bore/2 + 3.5, center=true, $fn=28);
    }
    cylinder(h=thickness + 10, d=bore, center=true, $fn=28);
  }
}
`,
  },
  {
    file: 'rt_roller_chain.scad',
    label: '闭合滚子链条',
    icon: 'gear',
    category: 'robot_drive',
    dimsHint: 'C56 R14/20',
    defaultZ: 5,
    summary: '第06讲 链传动：由多节链板与滚子串联而成的闭合传动链环。',
    source: `module rt_roller_chain(dist=56, r1=14, r2=20, width=6) {
  union() {
    for (sz = [-1, 1])
      translate([0, 0, sz * (width * 0.42)])
        linear_extrude(height=1.2, center=true)
          difference() {
            hull() {
              translate([-dist/2, 0]) circle(r=r1 + 2.2, $fn=40);
              translate([dist/2, 0]) circle(r=r2 + 2.2, $fn=40);
            }
            hull() {
              translate([-dist/2, 0]) circle(r=r1 - 0.6, $fn=40);
              translate([dist/2, 0]) circle(r=r2 - 0.6, $fn=40);
            }
          }
    for (x = [-dist/2 : 6 : dist/2]) {
      t = (x + dist/2) / max(1, dist);
      ry = r1 + (r2 - r1) * t + 0.8;
      for (sy = [-1, 1])
        translate([x, sy * ry, 0]) cylinder(h=width, r=1.5, center=true, $fn=16);
    }
  }
}
`,
  },
  {
    file: 'rt_winch_drum.scad',
    label: '绞盘绕绳卷筒',
    icon: 'gear',
    category: 'robot_drive',
    dimsHint: 'R12 L24',
    defaultZ: 14,
    summary: '第07讲 卷筒与绳索：带双挡板、绕绳螺旋与手摇曲柄的卷扬卷筒。',
    source: `module rt_winch_drum(r=12, length=24, flange_r=20, turns=6) {
  rotate([0, 90, 0])
  union() {
    cylinder(h=length, r=r, center=true, $fn=36);
    for (sz = [-1, 1])
      translate([0, 0, sz * (length/2)]) cylinder(h=2.5, r=flange_r, center=true, $fn=40);
    for (i = [0 : turns - 1])
      translate([0, 0, -length/2 + 3 + i * ((length - 6) / max(1, turns - 1))])
        rotate_extrude($fn=32) translate([r + 1.0, 0]) circle(r=1.3, $fn=14);
    translate([0, 0, length/2 + 8]) cylinder(h=16, r=3.2, center=true, $fn=24);
    translate([8, 0, length/2 + 14]) cube([18, 4.5, 4], center=true);
    translate([16, 0, length/2 + 19]) cylinder(h=11, r=2.6, center=true, $fn=20);
  }
}
`,
  },
  {
    file: 'rt_ratchet_pawl.scad',
    label: '棘轮止动机构',
    icon: 'gear',
    category: 'robot_drive',
    dimsHint: 'Z12 R14 H5',
    defaultZ: 14,
    summary: '第07讲 卷筒与绳索：防止卷筒倒转下滑的单向棘轮与止动棘爪。',
    source: `module rt_ratchet_pawl(teeth=12, r=14, thickness=5) {
  rotate([0, 90, 0])
  difference() {
    union() {
      cylinder(h=thickness, r=r - 2.4, center=true, $fn=36);
      for (i = [0 : teeth - 1])
        rotate([0, 0, i * 360 / teeth])
          linear_extrude(height=thickness, center=true)
            polygon([[r - 3, -1.5], [r + 1.2, 0.2], [r - 2.6, 2.4]]);
    }
    cylinder(h=thickness + 4, d=6.2, center=true, $fn=24);
  }
}
`,
  },
  {
    file: 'rt_tendon_finger.scad',
    label: '仿生腱绳手指节',
    icon: 'gear',
    category: 'robot_drive',
    dimsHint: '3节 可调弯曲角',
    defaultZ: 8,
    summary: '第08讲 腱绳传动：三指节仿生灵巧手模块，内含导绳孔与可调弯曲角度。',
    source: `module rt_tendon_finger(bend=28, seg_len=18, width=10) {
  module phalanx(len) {
    difference() {
      hull() {
        cylinder(h=width, r=4.2, center=true, $fn=24);
        translate([len, 0, 0]) cylinder(h=width, r=3.8, center=true, $fn=24);
      }
      cylinder(h=width + 2, r=1.6, center=true, $fn=18);
      translate([len, 0, 0]) cylinder(h=width + 2, r=1.6, center=true, $fn=18);
    }
    translate([len/2, -4.4, 0]) rotate([0, 90, 0]) cylinder(h=len - 2, r=0.8, center=true, $fn=12);
  }
  rotate([90, 0, 0]) {
    phalanx(seg_len);
    translate([seg_len, 0, 0]) rotate([0, 0, -bend]) {
      phalanx(seg_len * 0.85);
      translate([seg_len * 0.85, 0, 0]) rotate([0, 0, -bend * 1.1])
        phalanx(seg_len * 0.68);
    }
  }
}
`,
  },
  {
    file: 'rt_gear_rack.scad',
    label: '直齿齿条',
    icon: 'gear',
    category: 'robot_drive',
    dimsHint: 'Z14 m2 W8',
    defaultZ: 4,
    summary: '第09讲 齿轮齿条：将齿轮旋转转换为精准直线往复运动的齿条模块。',
    source: `module rt_gear_rack(teeth=14, mod=2.0, width=8, base_h=6) {
  pitch = 3.1416 * mod;
  len = teeth * pitch;
  union() {
    translate([0, -base_h/2, 0]) cube([len, base_h, width], center=true);
    for (i = [0 : teeth - 1]) {
      x = -len/2 + (i + 0.5) * pitch;
      translate([x, 0, 0])
        linear_extrude(height=width, center=true)
          polygon([
            [-pitch * 0.34, -0.2],
            [pitch * 0.34, -0.2],
            [pitch * 0.18, mod * 1.85],
            [-pitch * 0.18, mod * 1.85]
          ]);
    }
  }
}
`,
  },
  {
    file: 'rt_lead_screw.scad',
    label: '梯形滑动丝杠',
    icon: 'gear',
    category: 'robot_drive',
    dimsHint: 'D10 L76 P4',
    defaultZ: 10,
    summary: '第10讲 滑动丝杠：梯形外螺纹传动丝杠轴，旋转驱动螺母沿轴向平移。',
    source: `module rt_lead_screw(r=5, length=76, pitch=4) {
  n = max(1, floor((length - 10) / max(0.1, pitch)));
  rotate([0, 90, 0])
  union() {
    cylinder(h=length, r=r * 0.78, center=true, $fn=28);
    // One continuous thread with a flat crest and tapered flanks.
    linear_extrude(height=n*pitch, twist=-360*n, slices=n*20, center=true, convexity=12)
      polygon(concat([[0,0],[0,-r*.72]], [for(a=[-60:15:60]) [r*cos(a),r*sin(a)]], [[0,r*.72]]));
  }
}
`,
  },
  {
    file: 'rt_lead_nut.scad',
    label: '法兰丝杠螺母',
    icon: 'gear',
    category: 'robot_drive',
    dimsHint: 'OD28 H14',
    defaultZ: 10,
    summary: '第10讲 滑动丝杠：带安装法兰与固定孔的滑动丝杠螺母。',
    source: `module rt_lead_nut(flange_r=13, body_r=8.5, h=14, bore=5.5) {
  rotate([0, 90, 0])
  difference() {
    union() {
      cylinder(h=h, r=body_r, center=true, $fn=32);
      translate([0, 0, -h/2 + 2.2]) cylinder(h=4.4, r=flange_r, center=true, $fn=32);
    }
    cylinder(h=h + 4, r=bore, center=true, $fn=28);
    for (a = [0 : 90 : 270])
      rotate([0, 0, a]) translate([flange_r - 2.6, 0, -h/2 + 2.2])
        cylinder(h=8, d=2.8, center=true, $fn=16);
  }
}
`,
  },
  {
    file: 'rt_ball_screw_nut.scad',
    label: '滚珠丝杠回珠螺母',
    icon: 'gear',
    category: 'robot_drive',
    dimsHint: 'OD24 H22 回珠管',
    defaultZ: 12,
    summary: '第11讲 滚珠丝杠：带顶部外循环回珠管与循环钢珠的精密滚珠螺母。',
    source: `module rt_ball_screw_nut(r=11.5, h=22, bore=6.2, ball_r=1.8) {
  rotate([0, 90, 0])
  union() {
    difference() {
      union() {
        cylinder(h=h, r=r, center=true, $fn=36);
        translate([0, 0, -h/2 + 2.5]) cylinder(h=5, r=r + 4.5, center=true, $fn=36);
      }
      cylinder(h=h + 4, r=bore, center=true, $fn=28);
    }
    // External ball return tube
    translate([r + 1.5, 0, 0]) {
      cylinder(h=h * 0.65, r=ball_r + 1.1, center=true, $fn=20);
      for (sz = [-1, 1])
        translate([-2, 0, sz * (h * 0.32)])
          rotate([0, 90, 0]) cylinder(h=5, r=ball_r + 1.0, center=true, $fn=18);
    }
    // Visible recirculating copper-colored balls at ends
    for (a = [0 : 45 : 315])
      rotate([0, 0, a]) translate([bore + 0.6, 0, h/2 - 2])
        sphere(r=ball_r * 0.85, $fn=16);
  }
}
`,
  },
  {
    file: 'rt_roller_screw_roller.scad',
    label: '行星滚柱丝杠滚柱',
    icon: 'gear',
    category: 'robot_drive',
    dimsHint: 'R3.5 L26 端齿',
    defaultZ: 12,
    summary: '第12讲 行星滚柱丝杠：带端部同步小齿轮的螺纹行星滚柱，高承载长寿命。',
    source: `module rt_roller_screw_roller(r=3.4, length=26, pitch=2.6) {
  n = max(1, floor((length - 8) / max(0.1, pitch)));
  rotate([0, 90, 0])
  union() {
    cylinder(h=length, r=r * 0.78, center=true, $fn=24);
    linear_extrude(height=n*pitch, twist=360*n, slices=n*20, center=true, convexity=12)
      polygon(concat([[0,0]], [for(a=[-60:15:60]) [r*cos(a),r*sin(a)]]));
    for (sz = [-1, 1])
      translate([0, 0, sz * (length/2 - 2.2)])
        for (a = [0 : 45 : 315])
          rotate([0, 0, a]) translate([r * 0.9, 0, 0]) cube([1.4, 1.1, 3.6], center=true);
  }
}
`,
  },
  {
    file: 'rt_crank_disc.scad',
    label: '旋转曲柄盘',
    icon: 'gear',
    category: 'robot_drive',
    dimsHint: 'R16 偏心销',
    defaultZ: 5,
    summary: '第13/14讲 曲柄机构：带偏心传动销的旋转曲柄圆盘。',
    source: `module rt_crank_disc(r=16, pin_offset=11, h=5) {
  difference() {
    union() {
      cylinder(h=h, r=r, center=true, $fn=48);
      translate([pin_offset, 0, h/2 + 3.5]) cylinder(h=7, r=2.6, center=true, $fn=24);
    }
    cylinder(h=h + 4, d=5, center=true, $fn=24);
  }
}
`,
  },
  {
    file: 'rt_linkage_bar.scad',
    label: '双孔标准连杆',
    icon: 'gear',
    category: 'robot_drive',
    dimsHint: 'L42 W7 H4',
    defaultZ: 5,
    summary: '第13/14/15讲 连杆机构：两端圆角带铰接孔的参数化标准连杆。',
    source: `module rt_linkage_bar(length=42, width=7, thickness=4, hole_d=3.6) {
  difference() {
    hull() {
      translate([-length/2, 0, 0]) cylinder(h=thickness, d=width, center=true, $fn=28);
      translate([length/2, 0, 0]) cylinder(h=thickness, d=width, center=true, $fn=28);
    }
    translate([-length/2, 0, 0]) cylinder(h=thickness + 2, d=hole_d, center=true, $fn=24);
    translate([length/2, 0, 0]) cylinder(h=thickness + 2, d=hole_d, center=true, $fn=24);
  }
}
`,
  },
  {
    file: 'rt_cam_lobe.scad',
    label: '桃形凸轮',
    icon: 'gear',
    category: 'robot_drive',
    dimsHint: 'Base11 Lift9',
    defaultZ: 12,
    summary: '第16讲 凸轮机构：基圆+偏心桃尖凸轮轮廓，按设定相位顶推从动推杆。',
    source: `module rt_cam_lobe(base_r=11, lift=9, thickness=7, bore=5) {
  difference() {
    hull() {
      cylinder(h=thickness, r=base_r, center=true, $fn=40);
      translate([lift, 0, 0]) cylinder(h=thickness, r=base_r * 0.45, center=true, $fn=32);
    }
    cylinder(h=thickness + 4, d=bore, center=true, $fn=24);
  }
}
`,
  },
  {
    file: 'rt_ring_gear.scad',
    label: '行星内齿圈 / 刚轮',
    icon: 'gear',
    category: 'robot_drive',
    dimsHint: 'Z36 m1.6 H8',
    defaultZ: 4,
    summary: '第17/19讲 行星齿轮与谐波传动：外圆固定、内壁带均布内齿的环形内齿圈。',
    source: `module rt_ring_gear(teeth=36, mod=1.6, wall=4.5, thickness=8) {
  pitch_r = teeth * mod / 2;
  inner_r = pitch_r + 0.9 * mod;
  outer_r = inner_r + wall;
  difference() {
    cylinder(h=thickness, r=outer_r, center=true, $fn=max(48, teeth*2));
    cylinder(h=thickness + 2, r=inner_r, center=true, $fn=max(48, teeth*2));
  }
  for (i = [0 : teeth - 1]) {
    rotate([0, 0, i * 360 / teeth])
      translate([inner_r - 1.1, 0, 0])
        cube([2.2, mod * 1.15, thickness], center=true);
  }
}
`,
  },
  {
    file: 'rt_harmonic_flexspline.scad',
    label: '谐波薄壁柔轮杯',
    icon: 'gear',
    category: 'robot_drive',
    dimsHint: 'R18 H20 薄壁',
    defaultZ: 10,
    summary: '第19讲 谐波传动：顶部带外齿、壁薄可发生弹性椭圆变形的杯形柔轮。',
    source: `module rt_harmonic_flexspline(r=18, h=20, wall=1.6, teeth=32) {
  union() {
    difference() {
      cylinder(h=h, r=r, center=true, $fn=64);
      translate([0, 0, 2.2]) cylinder(h=h, r=r - wall, center=true, $fn=64);
      cylinder(h=h + 4, d=6, center=true, $fn=24);
    }
    translate([0, 0, h/2 - 3.5])
      for (i = [0 : teeth - 1])
        rotate([0, 0, i * 360 / teeth])
          translate([r + 0.4, 0, 0]) cube([1.4, 1.3, 6.5], center=true);
  }
}
`,
  },
  {
    file: 'rt_wave_generator.scad',
    label: '谐波椭圆波发生器',
    icon: 'gear',
    category: 'robot_drive',
    dimsHint: 'Rx16.5 Ry13.8',
    defaultZ: 6,
    summary: '第19讲 谐波传动：将柔轮撑成椭圆并在长轴两端形成双区啮合的椭圆凸轮。',
    source: `module rt_wave_generator(rx=16.5, ry=13.8, h=8, bore=5) {
  difference() {
    scale([1, ry / rx, 1]) cylinder(h=h, r=rx, center=true, $fn=56);
    cylinder(h=h + 4, d=bore, center=true, $fn=24);
  }
}
`,
  },
  {
    file: 'rt_cycloid_disc.scad',
    label: 'RV 摆线轮盘',
    icon: 'gear',
    category: 'robot_drive',
    dimsHint: '10瓣 R20 H7',
    defaultZ: 4,
    summary: '第20讲 RV 减速器：波浪状外缘摆线轮，带中心偏心孔与周向输出销孔。',
    source: `module rt_cycloid_disc(lobes=10, r=20, ecc=1.6, h=7, pin_r=2.5) {
  pts = [for (a = [0 : 3 : 357])
    let(rr = r - ecc * cos(lobes * a))
    [rr * cos(a), rr * sin(a)]
  ];
  difference() {
    linear_extrude(height=h, center=true) polygon(pts);
    cylinder(h=h + 4, r=5.2, center=true, $fn=28);
    for (i = [0 : 5])
      rotate([0, 0, i * 60]) translate([r * 0.56, 0, 0])
        cylinder(h=h + 4, r=pin_r + 1.2, center=true, $fn=24);
  }
}
`,
  },
  {
    file: 'rt_pin_housing.scad',
    label: 'RV 针齿壳与针销',
    icon: 'gear',
    category: 'robot_drive',
    dimsHint: '11针 R23 H12',
    defaultZ: 6,
    summary: '第20讲 RV 减速器：外圈固定壳体及均布针齿销，与摆线轮形成少齿差啮合。',
    source: `module rt_pin_housing(pins=11, pitch_r=23, pin_r=1.9, h=12) {
  union() {
    difference() {
      cylinder(h=h, r=pitch_r + 4.5, center=true, $fn=56);
      cylinder(h=h + 2, r=pitch_r + 1.4, center=true, $fn=80);
    }
    for (i = [0 : pins - 1])
      rotate([0, 0, i * 360 / pins])
        translate([pitch_r, 0, 0])
          cylinder(h=h, r=pin_r, center=true, $fn=20);
  }
}
`,
  },
];
