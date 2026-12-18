
import type { ScadPartFile } from './scadLibrary';

const RAW_MECHANICAL_SCAD_PARTS: ScadPartFile[] = [
  {
    file: 'mcad_spur.scad', label: '直齿轮', category: 'drive', icon: 'gear',
    summary: 'MCAD 渐开线齿形，可调模数、齿数、孔径、压力角与侧隙',
    source: `use <MCAD/involute_gears.scad>
module mcad_spur(m=1.5, teeth=24, h=8, bore=6, pressure=20, backlash=0.1) {
  assert(m > 0 && teeth >= 8 && h > 0 && bore >= 0, "Invalid gear dimensions");
  gear(number_of_teeth=round(teeth), circular_pitch=PI*m, pressure_angle=pressure,
       gear_thickness=h, rim_thickness=h, hub_thickness=h, hub_diameter=0,
       bore_diameter=bore, backlash=backlash, centered_gear=true, centered_hub=true);
}
`,
  },
  {
    file: 'mcad_helical.scad', label: '斜齿轮', category: 'drive', icon: 'gear',
    summary: 'MCAD 渐开线斜齿轮，螺旋角正负可切换旋向',
    source: `use <MCAD/involute_gears.scad>
module mcad_helical(m=1.5, teeth=24, h=8, bore=6, helix=20, pressure=20, backlash=0.1) {
  assert(m > 0 && teeth >= 8 && h > 0 && bore >= 0 && abs(helix) < 60, "Invalid gear dimensions");
  twist = 360*h*tan(helix)/(PI*m*round(teeth));
  gear(number_of_teeth=round(teeth), circular_pitch=PI*m, pressure_angle=pressure,
       gear_thickness=h, rim_thickness=h, hub_thickness=h, hub_diameter=0, bore_diameter=bore,
       backlash=backlash, twist=twist, centered_gear=true, centered_hub=true);
}
`,
  },
  {
    file: 'metric_rack.scad', label: '直齿条', category: 'drive', icon: 'gear',
    summary: '按模数、齿数和压力角生成直线齿条',
    source: `module metric_rack(m=1.5, teeth=12, h=8, base=5, pressure=20) {
  pitch=PI*m;
  n=round(teeth);
  tip=pitch/4-m*tan(pressure);
  root=pitch/4+1.25*m*tan(pressure);
  assert(n >= 1 && tip > 0 && root < pitch/2 && h > 0 && base > 0, "Invalid rack dimensions");
  linear_extrude(height=h, center=true) union() {
    translate([-n*pitch/2,-base-1.25*m]) square([n*pitch,base+0.01]);
    for(i=[0:n-1]) translate([(i+0.5-n/2)*pitch,0])
      polygon([[-root,-1.25*m],[root,-1.25*m],[tip,m],[-tip,m]]);
  }
}
`,
  },
  {
    file: 'mcad_bearing.scad', label: '深沟球轴承', category: 'hardware', icon: 'bearing', defaultZ: 3.5,
    summary: 'MCAD 轴承系列尺寸，可输入 608、625 等型号',
    source: `use <MCAD/bearing.scad>
module mcad_bearing(model=608) {
  bearing(model=round(model),center=true);
}
`,
  },
  {
    file: 'mcad_nut_pocket.scad', label: '六角螺母孔', category: 'hole', icon: 'fastener', hole: true,
    summary: 'MCAD 公制螺母轮廓，可调螺纹公称直径与孔间隙',
    source: `use <MCAD/nuts_and_bolts.scad>
module mcad_nut_pocket(size=4, h=4, clearance=0.2) {
  linear_extrude(height=h,center=true) nutHole(round(size),tolerance=clearance,proj=1);
}
`,
  },
  {
    file: 'mcad_bolt_pocket.scad', label: '螺栓沉头孔', category: 'hole', icon: 'fastener', hole: true, defaultZ: 8.1,
    summary: 'MCAD 公制圆柱头螺栓的阶梯沉孔',
    source: `use <MCAD/nuts_and_bolts.scad>
module mcad_bolt_pocket(size=4, h=12, clearance=0.2) {
  n=round(size);
  translate([0,0,(n+clearance-h)/2]) boltHole(n,length=h,tolerance=clearance);
}
`,
  },
  {
    file: 'hex_nut.scad', label: '六角螺母包络', category: 'hardware', icon: 'fastener',
    summary: '可调对边宽、厚度和通孔，适合装配占位',
    source: `module hex_nut(flat=7, h=3.2, bore=4) {
  difference() {
    cylinder(r=flat/sqrt(3),h=h,center=true,$fn=6);
    cylinder(d=bore,h=h+0.02,center=true,$fn=48);
  }
}
`,
  },
  {
    file: 'hex_bolt.scad', label: '六角头螺栓包络', category: 'hardware', icon: 'fastener', defaultZ: 10.5,
    summary: '可调杆径、杆长与六角头尺寸，适合装配占位',
    source: `module hex_bolt(diameter=4, h=18, flat=7, head=3) {
  translate([0,0,-head/2]) cylinder(d=diameter,h=h,center=true,$fn=48);
  translate([0,0,h/2]) cylinder(r=flat/sqrt(3),h=head,center=true,$fn=6);
}
`,
  },
  {
    file: 'shaft_collar.scad', label: '开口轴环', category: 'drive', icon: 'bearing',
    summary: '带轴孔、夹紧开口及横向螺丝通孔',
    source: `module shaft_collar(outer=22, bore=8, h=9, slit=1.5, screw=3) {
  difference() {
    cylinder(d=outer,h=h,center=true,$fn=64);
    cylinder(d=bore,h=h+0.02,center=true,$fn=64);
    translate([outer/4,0,0]) cube([outer/2+0.02,slit,h+0.02],center=true);
    translate([(outer+bore)/4,0,0]) rotate([90,0,0])
      cylinder(d=screw,h=outer+0.02,center=true,$fn=36);
  }
}
`,
  },
  {
    file: 'mounting_flange.scad', label: '四孔安装法兰', category: 'struct', icon: 'plate',
    summary: '圆形法兰，可调外径、中心孔、螺丝孔及孔距圆',
    source: `module mounting_flange(outer=42, h=5, bore=12, pcd=31, hole_d=4) {
  difference() {
    cylinder(d=outer,h=h,center=true,$fn=72);
    cylinder(d=bore,h=h+0.02,center=true,$fn=64);
    for(angle=[45:90:315]) rotate([0,0,angle]) translate([pcd/2,0,0])
      cylinder(d=hole_d,h=h+0.02,center=true,$fn=36);
  }
}
`,
  },
  {
    file: 'pillow_bearing_ucp.scad', label: '立式带座轴承 UCP', category: 'hardware', icon: 'bearing',
    dimsHint: '64×18×34 mm',
    summary: '工业标准 UCP 立式轴承座包络件，含双侧长腰调节底脚、拱形轴承包箍与中心轴通孔',
    source: `module pillow_bearing_ucp(base_l=64, base_w=18, base_h=7, center_h=17, outer_d=28, bore=8, bolt_d=5.2) {
  total_h = center_h + outer_d / 2;
  translate([0, 0, -total_h / 2])
    difference() {
      union() {
        translate([-base_l / 2, -base_w / 2, 0])
          cube([base_l, base_w, base_h]);
        hull() {
          translate([-outer_d * 0.62, -base_w * 0.42, base_h - 1])
            cube([outer_d * 1.24, base_w * 0.84, 2]);
          translate([0, 0, center_h])
            rotate([90, 0, 0])
              cylinder(h=base_w * 0.84, d=outer_d, center=true, $fn=48);
        }
        translate([0, 0, center_h])
          rotate([90, 0, 0])
            cylinder(h=base_w, d=bore + 5, center=true, $fn=36);
      }
      translate([0, 0, center_h])
        rotate([90, 0, 0])
          cylinder(h=base_w + 4, d=bore, center=true, $fn=40);
      for (sx = [-1, 1])
        hull() {
          for (dx = [-2.2, 2.2])
            translate([sx * (base_l * 0.36) + dx, 0, -1])
              cylinder(h=base_h + 4, d=bolt_d, $fn=24);
        }
    }
}
`,
  },
  {
    file: 'circlip_retaining_ring.scad', label: '轴用弹性卡簧挡圈', category: 'hardware', icon: 'washer',
    dimsHint: 'Ø21/12×1.5 mm',
    summary: 'DIN 471 外卡簧弹性挡圈，含偏心月牙变截面环体、开口间隙与双卡簧钳圆孔耳',
    source: `module circlip_retaining_ring(shaft_d=12, outer_d=21, h=1.5, gap_deg=34, lug_hole=2.0) {
  sd = max(5, shaft_d);
  od = max(sd + 5, outer_d);
  hh = max(0.8, h);
  linear_extrude(height=hh, center=true, convexity=6)
    difference() {
      union() {
        translate([0, -(od - sd) * 0.1])
          circle(d=od, $fn=64);
        for (sx = [-1, 1])
          rotate([0, 0, -90 + sx * (gap_deg / 2 + 12)])
            translate([0, sd / 2 + (od - sd) * 0.22])
              circle(d=(od - sd) * 0.56, $fn=24);
      }
      circle(d=sd, $fn=56);
      polygon([[0, 0], [-od * sin(gap_deg / 2), -od], [od * sin(gap_deg / 2), -od]]);
      for (sx = [-1, 1])
        rotate([0, 0, -90 + sx * (gap_deg / 2 + 12)])
          translate([0, sd / 2 + (od - sd) * 0.22])
            circle(d=lug_hole, $fn=20);
    }
}
`,
  },
  {
    file: 'flanged_bushing.scad', label: '铜基自润滑法兰轴套', category: 'hardware', icon: 'bearing',
    dimsHint: 'Ø18/12/8×12 mm',
    summary: '无油石墨铜套带肩法兰衬套，可调轴径、外径、法兰外径、肩厚与总长',
    source: `module flanged_bushing(bore=8, outer=12, flange_d=18, flange_h=2.2, h=12) {
  hh = max(4, h);
  fh = min(hh * 0.5, max(1, flange_h));
  difference() {
    union() {
      cylinder(h=hh, d=outer, center=true, $fn=56);
      translate([0, 0, -hh / 2 + fh / 2])
        cylinder(h=fh, d=flange_d, center=true, $fn=56);
    }
    cylinder(h=hh + 2, d=bore, center=true, $fn=48);
  }
}
`,
  },
  {
    file: 'castle_slotted_nut.scad', label: '六角开槽防松螺母', category: 'hardware', icon: 'fastener',
    dimsHint: '对边17×11 mm',
    summary: 'DIN 935 开口销防松六角槽型螺母，带顶部圆台冠与 6 向开口销横穿卡槽',
    source: `module castle_slotted_nut(flat=17, h=11, bore=10, slot_w=3.0, slot_h=3.8) {
  hh = max(5, h);
  sh = min(hh * 0.45, max(1.5, slot_h));
  difference() {
    union() {
      translate([0, 0, -sh / 2])
        cylinder(r=flat / sqrt(3), h=hh - sh, center=true, $fn=6);
      translate([0, 0, (hh - sh) / 2])
        cylinder(d=flat * 0.94, h=sh, center=true, $fn=48);
    }
    cylinder(d=bore, h=hh + 2, center=true, $fn=48);
    for (ang = [0, 60, 120])
      rotate([0, 0, ang])
        translate([0, 0, hh / 2 - sh / 2 + 0.2])
          cube([flat * 1.3, slot_w, sh + 0.6], center=true);
  }
}
`,
  },
  {
    file: 'dovetail_slide_male.scad', label: '精密燕尾导轨滑块', category: 'drive', icon: 'plate',
    dimsHint: '36×44×14 mm',
    summary: '60° 机床精密燕尾导轨阳滑块座，含台面 4×M3 安装沉孔与一体成型燕尾导向榫',
    source: `module dovetail_slide_male(w=36, len=44, base_h=7, tail_w=20, tail_h=6.5, angle=60) {
  th = base_h + tail_h;
  top_w = max(6, tail_w - 2 * tail_h / tan(angle));
  difference() {
    linear_extrude(height=len, center=true, convexity=6)
      rotate([0, 0, 0])
        union() {
          translate([0, -th / 2 + base_h / 2])
            square([w, base_h], center=true);
          polygon([
            [-top_w / 2, -th / 2 + base_h - 0.1],
            [top_w / 2, -th / 2 + base_h - 0.1],
            [tail_w / 2, th / 2],
            [-tail_w / 2, th / 2]
          ]);
        }
    for (sx = [-w * 0.34, w * 0.34], sz = [-len * 0.3, len * 0.3])
      translate([sx, 0, sz])
        rotate([90, 0, 0])
          cylinder(h=th + 4, d=3.2, center=true, $fn=22);
  }
}
`,
  },
  {
    file: 'dovetail_slide_female_hole.scad', label: '燕尾导轨母槽挖孔', category: 'hole', icon: 'slot', hole: true,
    dimsHint: '20.6×6.8×48 mm 挖孔',
    summary: '带装配间隙的 60° 燕尾滑槽布尔差集挖孔模具，一键在滑台底座挖出匹配燕尾导槽',
    source: `module dovetail_slide_female_hole(len=48, tail_w=20, tail_h=6.5, angle=60, clearance=0.25) {
  tw = tail_w + clearance * 2;
  th = tail_h + clearance;
  nw = max(4, tw - 2 * th / tan(angle));
  linear_extrude(height=len, center=true)
    polygon([
      [-tw / 2, -th / 2],
      [tw / 2, -th / 2],
      [nw / 2, th / 2],
      [-nw / 2, th / 2]
    ]);
}
`,
  },
  {
    file: 'woodruff_key_seat.scad', label: '半圆键传动轴段', category: 'drive', icon: 'bearing',
    dimsHint: 'Ø16×32 mm',
    summary: 'DIN 6888 半圆键传动轴与配合半圆键组合模型，适合齿轮箱轴系定位校核',
    source: `module woodruff_key_seat(shaft_d=16, len=32, key_r=8, key_w=4, key_protrude=2.2) {
  sd = max(8, shaft_d);
  kr = max(4, key_r);
  kw = min(sd * 0.4, max(2, key_w));
  union() {
    cylinder(h=len, d=sd, center=true, $fn=56);
    translate([sd / 2 + key_protrude - kr, 0, 0])
      intersection() {
        rotate([90, 0, 0])
          cylinder(h=kw, r=kr, center=true, $fn=48);
        translate([kr / 2, 0, 0])
          cube([kr, kw + 1, kr * 2], center=true);
      }
  }
}
`,
  },
];

export const MECHANICAL_SCAD_PARTS: ScadPartFile[] = RAW_MECHANICAL_SCAD_PARTS.map((part) => ({
  ...part,
  libraryPack: 'mcad_bosl',
}));

