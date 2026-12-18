import type { ScadPartFile, Sand3dGroupId } from './scadLibrary';

function s3dPart(
  file: string,
  label: string,
  sand3dGroup: Sand3dGroupId,
  category: NonNullable<ScadPartFile['category']>,
  icon: NonNullable<ScadPartFile['icon']>,
  dimsHint: string,
  summary: string,
  source: string,
  { local = false, ...extra }: Partial<ScadPartFile> & { local?: boolean } = {}
): ScadPartFile {
  return {
    file,
    label,
    sand3dGroup,
    category,
    icon,
    dimsHint,
    summary,
    libraryPack: 'sand3d',
    credit: local ? 'OpenWokwi 本地参数化设计' : 'Adapted from Sandflow-ai/sand3d 1.6.3 (https://github.com/Sandflow-ai/sand3d), Apache-2.0; modified OpenSCAD implementation',
    source: local ? `// Source: OpenWokwi local parametric design.\n${source}`
      : `// Source: Sandflow-ai/sand3d 1.6.3, Apache-2.0\n// https://github.com/Sandflow-ai/sand3d/tree/84c980a523adcb0474420ed4e3990681d403dce3\n// Modified: OpenSCAD reconstruction with maker-scale dimensions and printable features.\n// License: https://www.apache.org/licenses/LICENSE-2.0\n${source}`,
    ...extra,
  };
}

/**
 * 36 planned OpenSCAD reconstructions plus 18 maker extensions.
 * Uses Sandflow-ai/sand3d 1.6.3 geometry concepts (Apache-2.0); dimensions and
 * construction details are adapted, not claimed to be exact Python mesh exports.
 * Every part places its primary `module s3d_*` first for PartDialog parameter extraction
 * and produces a closed 2-manifold STL under OpenSCAD WASM 2026.10.25.
 */
export const SAND3D_SCAD_PARTS: ScadPartFile[] = [
  // =========================================================================
  // Group 1: 型材与曲面基元 (profile_solid · 6 款)
  // =========================================================================
  s3dPart(
    's3d_dome_cap.scad',
    '球冠圆顶座',
    'profile_solid',
    'struct',
    'rounded-box',
    'Ø38×17.5 mm',
    'Sand3D solids.dome 球冠薄壳圆顶罩（带底部止口直边，可调弦径、拱高与壁厚）',
    `// Sand3D solids.dome 球冠圆顶薄壳座 (Apache-2.0)
module s3d_dome_cap(d=38, h=14, wall=2.6, rim_h=3.5) {
  a = max(4, d / 2);
  hh = min(a * 0.98, max(2.5, h));
  rh = max(1, rim_h);
  w = min(a * 0.4, max(0.8, wall));
  sr = (a * a + hh * hh) / (2 * hh);
  total_h = hh + rh;
  translate([0, 0, -total_h / 2])
    difference() {
      union() {
        cylinder(h=rh, r=a, $fn=48);
        translate([0, 0, rh])
          intersection() {
            translate([0, 0, hh - sr]) sphere(r=sr, $fn=48);
            cylinder(h=hh + 1, r=a + 1, $fn=48);
          }
      }
      if (w < a - 1) {
        translate([0, 0, -0.5])
          cylinder(h=rh + 0.6, r=max(1, a - w), $fn=44);
        translate([0, 0, rh - 0.05])
          intersection() {
            translate([0, 0, hh - sr]) sphere(r=max(1, sr - w), $fn=44);
            cylinder(h=hh + 1, r=a + 1, $fn=44);
          }
      }
    }
}
`
  ),

  s3dPart(
    's3d_wedge_prism.scad',
    '对称斜楔台',
    'profile_solid',
    'struct',
    'bracket',
    '42×28×18 mm',
    'Sand3D solids.wedge 参数化四棱斜楔台（可独立控制底面与顶面长宽形成锥台或楔块）',
    `// Sand3D solids.wedge 四棱对称锥楔台 (Apache-2.0)
use <lib/sand3d_primitives.scad>

module s3d_wedge_prism(w=42, d=28, h=18, top_w=18, top_d=14) {
  bw = max(4, w);
  bd = max(4, d);
  tw = max(1, top_w);
  td = max(1, top_d);
  hh = max(2, h);
  s3d_loft_rings([
    [[-bw/2, -bd/2, -hh/2], [bw/2, -bd/2, -hh/2], [bw/2, bd/2, -hh/2], [-bw/2, bd/2, -hh/2]],
    [[-tw/2, -td/2,  hh/2], [tw/2, -td/2,  hh/2], [tw/2, td/2,  hh/2], [-tw/2, td/2,  hh/2]]
  ]);
}
`
  ),

  s3dPart(
    's3d_superellipse_block.scad',
    '超椭圆圆方台',
    'profile_solid',
    'enclosure',
    'rounded-box',
    '44×32×16 mm',
    'Sand3D profile.superellipse 连续曲率圆方壳体（可调超椭圆指数 n_exp、拔模锥度与壁厚）',
    `// Sand3D profile.superellipse 连续G2曲率超椭圆壳体 (Apache-2.0)
use <lib/sand3d_primitives.scad>

module s3d_superellipse_block(w=44, d=32, h=16, n_exp=3.8, taper=0.88, wall=2.6) {
  bw = max(8, w);
  bd = max(8, d);
  hh = max(3, h);
  tp = min(1.25, max(0.35, taper));
  wl = min(min(bw, bd) * 0.3, max(0, wall));
  difference() {
    s3d_loft_rings([
      s3d_ring_se(bw, bd, n_exp, -hh / 2, 0, 0, 0, 44),
      s3d_ring_se(bw * tp, bd * tp, n_exp, hh / 2, 0, 0, 0, 44)
    ]);
    if (wl >= 0.8) {
      translate([0, 0, wl])
        s3d_loft_rings([
          s3d_ring_se(max(2, bw - wl * 2), max(2, bd - wl * 2), n_exp, -hh / 2, 0, 0, 0, 40),
          s3d_ring_se(max(2, bw * tp - wl * 2), max(2, bd * tp - wl * 2), n_exp, hh / 2 + 1, 0, 0, 0, 40)
        ]);
    }
  }
}
`
  ),

  s3dPart(
    's3d_dented_cushion.scad',
    '压窝曲面垫块',
    'profile_solid',
    'enclosure',
    'foot',
    '46×36×14 mm',
    'Sand3D edit.dent 柔顺曲面压窝垫（顶面按大半径球面内凹过渡，适合拇指按压位与防滑软垫）',
    `// Sand3D edit.dent 顶面柔顺球面压窝超椭圆垫块 (Apache-2.0)
use <lib/sand3d_primitives.scad>

module s3d_dented_cushion(w=46, d=36, h=14, dent_depth=3.6, corner_n=3.6) {
  bw = max(10, w);
  bd = max(10, d);
  hh = max(4, h);
  dd = min(hh * 0.55, max(0.4, dent_depth));
  span = min(bw, bd) * 0.42;
  sr = (span * span + dd * dd) / (2 * dd);
  difference() {
    s3d_loft_rings([
      s3d_ring_se(bw, bd, corner_n, -hh / 2, 0, 0, 0, 44),
      s3d_ring_se(bw * 0.96, bd * 0.96, corner_n, hh / 2 - 2, 0, 0, 0, 44),
      s3d_ring_se(bw * 0.88, bd * 0.88, corner_n, hh / 2, 0, 0, 0, 44)
    ]);
    translate([0, 0, hh / 2 + sr - dd])
      scale([bw / min(bw, bd), bd / min(bw, bd), 1])
        sphere(r=sr, $fn=48);
  }
}
`
  ),

  s3dPart(
    's3d_helix_coil.scad',
    '螺旋弹簧线圈',
    'profile_solid',
    'drive',
    'tube',
    'Ø27.4×33.4 mm',
    'Sand3D solids.helix 三维空间螺旋圆管弹簧（按中径、线径、螺距与圈数精确扫掠闭合流形）',
    `// Sand3D solids.helix 空间螺旋弹簧线圈 (Apache-2.0)
use <lib/sand3d_primitives.scad>

module s3d_helix_coil(coil_d=24, wire_d=3.4, pitch=7.5, turns=4) {
  rc = max(3, coil_d / 2);
  rw = min(rc * 0.45, max(0.6, wire_d / 2));
  nt = min(10, max(1, turns));
  pt = max(rw * 2.25, pitch);
  total_h = nt * pt;
  steps = max(24, round(nt * 20));
  path = [
    for (i = [0 : steps])
      let(
        t = i / steps,
        ang = t * nt * 360,
        z = -total_h / 2 + t * total_h
      )
      [rc * cos(ang), rc * sin(ang), z]
  ];
  s3d_tube_sweep(path, rw=rw, segs=14);
}
`
  ),

  s3dPart(
    's3d_revolved_cup.scad',
    '回转阶梯薄壁杯',
    'profile_solid',
    'enclosure',
    'tube',
    'Ø38×36 mm',
    'Sand3D solids.revolve + shell 车削阶梯杯体（含底座圈足、外扩杯壁与上沿加强唇口）',
    `// Sand3D solids.revolve + shell 回转薄壁阶梯器皿杯 (Apache-2.0)
module s3d_revolved_cup(base_d=26, top_d=38, h=36, wall=2.4, foot_h=4) {
  rb = max(5, base_d / 2);
  rt = max(6, top_d / 2);
  hh = max(10, h);
  fh = min(hh * 0.3, max(1.5, foot_h));
  wl = min(min(rb, rt) * 0.4, max(1.0, wall));
  lip_h = 2.4;
  translate([0, 0, -hh / 2])
    difference() {
      union() {
        cylinder(h=fh, r1=rb * 0.88, r2=rb, $fn=52);
        translate([0, 0, fh - 0.1])
          cylinder(h=hh - fh + 0.1, r1=rb, r2=rt, $fn=52);
        translate([0, 0, hh - lip_h])
          cylinder(h=lip_h, r=rt + wl * 0.4, $fn=52);
      }
      translate([0, 0, fh + wl])
        cylinder(h=hh - fh - wl + 2, r1=max(1.5, rb - wl), r2=max(1.5, rt - wl), $fn=48);
    }
}
`
  ),

  // =========================================================================
  // Group 2: 传动与车削特征 (drive_turned · 7 款)
  // =========================================================================
  s3dPart(
    's3d_involute_gear.scad',
    'Sand3D 渐开线齿轮',
    'drive_turned',
    'drive',
    'gear',
    '模数1.8 · 20齿',
    'Sand3D parts/gear.py 标准基圆渐开线直齿轮（含压力角啮合齿廓、加厚凸台轮毂与键槽轴孔）',
    `// Sand3D parts/gear.py 真实渐开线齿廓直齿轮 (Apache-2.0)
use <lib/sand3d_primitives.scad>

module s3d_involute_gear(m=1.8, teeth=20, h=8, bore=5, pressure_deg=20, hub_d=14, hub_h=4) {
  gh = max(2, h);
  hh = max(0, hub_h);
  total_h = gh + hh;
  bd = max(1.5, bore);
  hd = max(bd + 3, hub_d);
  difference() {
    union() {
      translate([0, 0, -hh / 2])
        s3d_involute_gear_body(m=m, teeth=teeth, h=gh, pressure_deg=pressure_deg);
      if (hh > 0.2) {
        translate([0, 0, gh / 2])
          cylinder(h=hh, r=hd / 2, center=true, $fn=40);
      }
    }
    cylinder(h=total_h * 2 + 4, r=bd / 2, center=true, $fn=32);
    // D 型防滑平键凸槽或锁紧顶丝孔
    if (hh >= 3) {
      translate([hd / 4, 0, gh / 2])
        rotate([0, 90, 0])
          cylinder(h=hd, r=1.4, center=true, $fn=18);
    }
  }
}
`
  ),

  s3dPart(
    's3d_bevel_gear.scad',
    '交轴锥齿轮',
    'drive_turned',
    'drive',
    'gear',
    '模数1.8 · 18齿',
    'Sand3D A12 Gear Train 交轴换向锥齿轮（沿分度锥缩比挤压渐开线齿形，配背部支撑凸台）',
    `// Sand3D gallery A12 交轴传动锥齿轮 (Apache-2.0)
use <lib/sand3d_primitives.scad>

module s3d_bevel_gear(m=1.8, teeth=18, face_w=7, cone_deg=45, bore=5, hub_h=4) {
  fw = max(2.5, face_w);
  hh = max(0, hub_h);
  ca = min(70, max(20, cone_deg));
  rp = max(0.6, m) * max(8, round(teeth)) / 2;
  scale_top = max(0.32, (rp - fw * sin(ca)) / rp);
  bd = max(1.6, bore);
  difference() {
    union() {
      translate([0, 0, hh / 2])
        linear_extrude(height=fw, center=true, scale=scale_top, convexity=8)
          s3d_involute_gear_2d(m=m, teeth=teeth, pressure_deg=20);
      if (hh > 0.2) {
        translate([0, 0, -fw / 2])
          cylinder(h=hh, r=max(bd / 2 + 2.5, rp * 0.55), center=true, $fn=40);
      }
    }
    cylinder(h=(fw + hh) * 2 + 6, r=bd / 2, center=true, $fn=32);
  }
}
`
  ),

  s3dPart(
    's3d_diamond_knurl.scad',
    '菱形交叉滚花握柄',
    'drive_turned',
    'hardware',
    'tube',
    'Ø24×30 mm',
    'Sand3D parts/turned.py knurl("diamond") 正反螺旋交叉菱形滚花套筒握柄，适合手拧螺母与调焦环',
    `// Sand3D parts/turned.py 菱形交叉滚花握柄套筒 (Apache-2.0)
use <lib/sand3d_primitives.scad>

module s3d_diamond_knurl(d=24, h=30, bore=6, pitch=3.2, knurl_depth=0.75, chamfer=1.4) {
  od = max(8, d);
  hh = max(6, h);
  bd = min(od - 4, max(0, bore));
  difference() {
    s3d_diamond_knurl_solid(d=od, h=hh, pitch=pitch, depth=knurl_depth, chamfer=chamfer);
    if (bd > 0.4) {
      cylinder(h=hh + 4, r=bd / 2, center=true, $fn=36);
    }
  }
}
`
  ),

  s3dPart(
    's3d_straight_knurl.scad',
    '直纹滚花旋钮柱',
    'drive_turned',
    'hardware',
    'standoff',
    'Ø26×22 mm',
    'Sand3D parts/turned.py knurl("straight") 直齿防滑仪表调节旋钮（含底部刻度光环阶梯与中心轴孔）',
    `// Sand3D parts/turned.py 直纹滚花刻度旋钮柱 (Apache-2.0)
module s3d_straight_knurl(d=26, h=18, bore=6, ridges=28, knurl_depth=0.85, collar_h=4) {
  rad = max(5, d / 2);
  kh = max(4, h);
  ch = max(0, collar_h);
  total_h = kh + ch;
  nr = max(10, min(72, round(ridges)));
  kd = min(rad * 0.2, max(0.2, knurl_depth));
  bd = min(rad * 1.4, max(0, bore));
  pts = [
    for (i = [0 : nr * 2 - 1])
      let(
        a = 360 * i / (nr * 2),
        rr = (i % 2 == 0) ? rad : rad - kd
      )
      [rr * cos(a), rr * sin(a)]
  ];
  difference() {
    union() {
      translate([0, 0, ch / 2])
        linear_extrude(height=kh, center=true, convexity=6)
          polygon(points=pts);
      if (ch > 0.2) {
        translate([0, 0, -kh / 2])
          cylinder(h=ch, r=rad + 1.2, center=true, $fn=48);
      }
    }
    if (bd > 0.4) {
      translate([0, 0, -2])
        cylinder(h=total_h, r=bd / 2, center=true, $fn=32);
    }
    // 顶部方向指示刻线槽
    translate([rad * 0.42, 0, total_h / 2])
      cube([rad * 0.65, 1.6, 2.2], center=true);
  }
}
`
  ),

  s3dPart(
    's3d_iso_thread_rod.scad',
    'ISO 60° 外螺纹柱',
    'drive_turned',
    'hardware',
    'fastener',
    'M12×36 mm',
    'Sand3D parts/turned.py thread 标准 ISO 60° 外螺纹螺杆/螺栓（可选六角螺头、中空通孔与左右旋向）',
    `// Sand3D parts/turned.py ISO 60度外螺纹杆/六角头螺栓 (Apache-2.0)
use <lib/sand3d_primitives.scad>

module s3d_iso_thread_rod(d=12, h=30, pitch=1.75, bore=0, left_hand=0, head_h=6) {
  od = max(5, d);
  sh = max(8, h);
  hh = max(0, head_h);
  total_h = sh + hh;
  bd = min(od * 0.55, max(0, bore));
  difference() {
    union() {
      translate([0, 0, hh / 2])
        s3d_iso_thread_solid(d=od, h=sh, pitch=pitch, left_hand=left_hand);
      if (hh > 0.4) {
        translate([0, 0, -sh / 2])
          cylinder(h=hh, r=od * 0.92, center=true, $fn=6);
      }
    }
    if (bd > 0.5) {
      cylinder(h=total_h * 2 + 6, r=bd / 2, center=true, $fn=28);
    }
  }
}
`
  ),

  s3dPart(
    's3d_flanged_sleeve.scad',
    '阶梯法兰长轴套',
    'drive_turned',
    'drive',
    'bearing',
    'Ø36×32 mm',
    'Sand3D CAD 基准件 f28 车削三级阶梯法兰长导套（含底座大法兰、定位台阶与精密导向薄壁筒）',
    `// Sand3D quickstart f28 车削三级阶梯法兰轴套 (Apache-2.0)
module s3d_flanged_sleeve(flange_d=36, flange_h=4, step_d=22, sleeve_d=15, bore=9, h=32) {
  fd = max(14, flange_d);
  fh = max(2, flange_h);
  th = max(fh + 6, h);
  sd = min(fd - 2, max(8, step_d));
  sld = min(sd - 1.5, max(6, sleeve_d));
  bd = min(sld - 2.0, max(2, bore));
  step_h = min((th - fh) * 0.45, fh * 1.5);
  difference() {
    union() {
      translate([0, 0, -th / 2 + fh / 2])
        cylinder(h=fh, r=fd / 2, center=true, $fn=52);
      translate([0, 0, -th / 2 + fh + step_h / 2 - 0.1])
        cylinder(h=step_h + 0.2, r=sd / 2, center=true, $fn=48);
      cylinder(h=th, r=sld / 2, center=true, $fn=44);
    }
    cylinder(h=th + 4, r=bd / 2, center=true, $fn=36);
    for (a = [0, 90, 180, 270]) {
      rotate([0, 0, a])
        translate([(fd + sd) / 4, 0, -th / 2 + fh / 2])
          cylinder(h=fh + 4, r=1.75, center=true, $fn=22);
    }
  }
}
`
  ),

  s3dPart(
    's3d_pillow_block.scad',
    '传动立式轴承座',
    'drive_turned',
    'drive',
    'bearing',
    '64×18×34 mm',
    'Sand3D A12 Gear Train 机械传动立式轴承支座（拱形加强肩台 + 中心轴承孔 + 双侧腰圆安装耳）',
    `// Sand3D gallery A12 立式传动轴承支座 (Apache-2.0)
module s3d_pillow_block(base_w=64, base_d=18, center_h=20, bore=12, bolt_span=48, bolt_d=4.2) {
  bw = max(36, base_w);
  bd = max(8, base_d);
  ch = max(12, center_h);
  br = max(2.5, bore / 2);
  outer_r = br + 5.5;
  base_t = 6;
  total_h = ch + outer_r;
  translate([0, 0, -total_h / 2])
    difference() {
      union() {
        // 圆角安装底脚
        hull() {
          for (sx = [-1, 1])
            translate([sx * (bw / 2 - bd / 2), 0, base_t / 2])
              cylinder(h=base_t, r=bd / 2, center=true, $fn=32);
        }
        // 中部轴承立拱机身
        hull() {
          translate([0, 0, base_t / 2])
            cube([outer_r * 2 + 8, bd, base_t], center=true);
          translate([0, 0, ch])
            rotate([90, 0, 0])
              cylinder(h=bd, r=outer_r, center=true, $fn=44);
        }
      }
      // 轴承安装通孔
      translate([0, 0, ch])
        rotate([90, 0, 0])
          cylinder(h=bd + 4, r=br, center=true, $fn=40);
      // 顶部注油微孔
      translate([0, 0, ch + outer_r / 2 + 1])
        cylinder(h=outer_r + 4, r=1.4, center=true, $fn=18);
      // 两侧底板紧固螺栓孔
      for (sx = [-1, 1]) {
        translate([sx * (min(bw - bd, bolt_span) / 2), 0, base_t / 2])
          cylinder(h=base_t + 4, r=max(1.2, bolt_d / 2), center=true, $fn=24);
      }
    }
}
`
  ),

  // =========================================================================
  // Group 3: 支架与基准机械件 (bracket_cad · 8 款)
  // =========================================================================
  s3dPart(
    's3d_fillet_bracket.scad',
    '圆角四孔安装板',
    'bracket_cad',
    'struct',
    'plate',
    '64×42×5 mm',
    'Sand3D docs/examples/bracket.py 圆角倒棱四孔安装基准底板（含四角沉头导角螺丝孔阵）',
    `// Sand3D docs/examples/bracket.py 圆角倒棱四孔安装板 (Apache-2.0)
use <lib/sand3d_primitives.scad>

module s3d_fillet_bracket(w=64, d=42, thickness=5, corner_r=6, hole_d=4.2, span_x=46, span_y=26) {
  bw = max(18, w);
  bd = max(14, d);
  th = max(2, thickness);
  hd = max(1.6, hole_d);
  sx_v = min(bw - hd - 4, max(6, span_x));
  sy_v = min(bd - hd - 4, max(6, span_y));
  difference() {
    hull() {
      translate([0, 0, -0.6])
        linear_extrude(height=th - 1.2, center=true)
          s3d_rounded_rect_2d(bw, bd, corner_r);
      translate([0, 0, th / 2 - 0.3])
        linear_extrude(height=0.6, center=true)
          s3d_rounded_rect_2d(bw - 1.6, bd - 1.6, max(1, corner_r - 0.8));
      translate([0, 0, -th / 2 + 0.3])
        linear_extrude(height=0.6, center=true)
          s3d_rounded_rect_2d(bw, bd, corner_r);
    }
    for (ix = [-1, 1], iy = [-1, 1]) {
      translate([ix * sx_v / 2, iy * sy_v / 2, 0]) {
        cylinder(h=th + 4, r=hd / 2, center=true, $fn=28);
        translate([0, 0, th / 2 - 0.7])
          cylinder(h=1.8, r1=hd / 2, r2=hd * 0.85, center=true, $fn=28);
      }
    }
  }
}
`
  ),

  s3dPart(
    's3d_peg_hook_rack.scad',
    '多柱双端钩挂架',
    'bracket_cad',
    'struct',
    'bracket',
    '86×24×22 mm',
    'Sand3D docs/examples/rack.py 多挂柱壁挂理线工具架（中部上翘圆柱挂栓 + 左右镜像下弯挂钩 + 沉孔）',
    `// Sand3D docs/examples/rack.py 多柱双端弯钩壁挂架 (Apache-2.0)
use <lib/sand3d_primitives.scad>

module s3d_peg_hook_rack(w=86, h=22, thickness=5, pegs=4, peg_len=18, peg_d=5.5, hook_drop=10) {
  bw = max(44, w);
  bh = max(14, h);
  th = max(3, thickness);
  np = max(2, min(8, round(pegs)));
  pl = max(8, peg_len);
  pr = max(1.8, peg_d / 2);
  hd = max(5, hook_drop);
  difference() {
    union() {
      // 圆角背板
      rotate([90, 0, 0])
        linear_extrude(height=th, center=true)
          s3d_rounded_rect_2d(bw, bh, 4);
      // 中部斜上翘防脱挂柱阵列
      for (i = [0 : np - 1]) {
        px = (i - (np - 1) / 2) * ((bw - 28) / max(1, np - 1));
        translate([px, -th / 2, 1])
          rotate([78, 0, 0]) {
            cylinder(h=pl, r=pr, $fn=24);
            translate([0, 0, pl]) sphere(r=pr * 1.18, $fn=22);
          }
      }
      // 左右两端镜像 J 型下弯挂钩
      for (sx = [-1, 1]) {
        translate([sx * (bw / 2 - 7), 0, 0]) {
          hull() {
            translate([0, -th / 2, -2]) sphere(r=pr, $fn=20);
            translate([0, -th / 2 - 8, -hd]) sphere(r=pr, $fn=20);
          }
          hull() {
            translate([0, -th / 2 - 8, -hd]) sphere(r=pr, $fn=20);
            translate([0, -th / 2 - 13, -hd + 5]) sphere(r=pr * 1.05, $fn=20);
          }
        }
      }
    }
    // 左右壁挂安装螺丝通孔
    for (sx = [-1, 1]) {
      translate([sx * (bw / 2 - 15), 0, bh * 0.22])
        rotate([90, 0, 0])
          cylinder(h=th + 6, r=2.0, center=true, $fn=22);
    }
  }
}
`
  ),

  s3dPart(
    's3d_gusset_tube_plate.scad',
    '斜肋加固立管座',
    'bracket_cad',
    'struct',
    'standoff',
    '54×54×35 mm',
    'Sand3D CAD 基准件 f29 方转圆过渡底板立管座（带双侧三角加强斜肋板与四角安装孔）',
    `// Sand3D quickstart f29 斜肋加固立管法兰支座 (Apache-2.0)
use <lib/sand3d_primitives.scad>

module s3d_gusset_tube_plate(plate_w=54, plate_t=5, tube_od=20, tube_id=12, tube_h=30, rib_t=4) {
  pw = max(28, plate_w);
  pt = max(3, plate_t);
  rod = min(pw * 0.36, max(6, tube_od / 2));
  rid = min(rod - 2, max(2, tube_id / 2));
  th = max(12, tube_h);
  rt = min(rod * 1.2, max(2, rib_t));
  total_h = pt + th;
  translate([0, 0, -total_h / 2])
    difference() {
      union() {
        // 圆角方底板
        translate([0, 0, pt / 2])
          linear_extrude(height=pt, center=true)
            s3d_rounded_rect_2d(pw, pw, 6);
        // 中心导向立管
        translate([0, 0, (pt + th) / 2])
          cylinder(h=pt + th, r=rod, center=true, $fn=44);
        // X 向双侧三角斜向加强肋
        for (sx = [-1, 1]) {
          hull() {
            translate([sx * (rod - 1), 0, pt + th * 0.78])
              cube([2, rt, 2], center=true);
            translate([sx * (pw / 2 - 5), 0, pt])
              cube([4, rt, 1.6], center=true);
            translate([sx * (rod - 1), 0, pt])
              cube([2, rt, 1.6], center=true);
          }
        }
      }
      // 中心贯穿通孔
      translate([0, 0, (pt + th) / 2])
        cylinder(h=pt + th + 6, r=rid, center=true, $fn=36);
      // 四角安装孔
      for (sx = [-1, 1], sy = [-1, 1]) {
        translate([sx * (pw / 2 - 8), sy * (pw / 2 - 8), pt / 2])
          cylinder(h=pt + 4, r=2.1, center=true, $fn=24);
      }
    }
}
`
  ),

  s3dPart(
    's3d_knurled_wall_flange.scad',
    '锥杯滚花墙面法兰',
    'bracket_cad',
    'struct',
    'washer',
    'Ø52×20.5 mm',
    'Sand3D CAD 基准件 f26 锥形毂台滚花法兰座（圆盘螺栓法兰 + 锥形承托碗 + 顶缘防滑齿冠）',
    `// Sand3D quickstart f26 锥杯齿冠滚花墙面法兰座 (Apache-2.0)
module s3d_knurled_wall_flange(flange_d=52, flange_t=4.5, cup_d=28, cup_h=16, bore=12, bolt_d=4.0) {
  fd = max(28, flange_d);
  ft = max(2.5, flange_t);
  cd = min(fd - 8, max(14, cup_d));
  ch = max(8, cup_h);
  bd = min(cd - 4, max(4, bore));
  total_h = ft + ch;
  n_crown = 24;
  translate([0, 0, -total_h / 2])
    difference() {
      union() {
        // 墙面圆盘法兰
        cylinder(h=ft, r=fd / 2, $fn=56);
        // 锥台碗体
        translate([0, 0, ft - 0.2])
          cylinder(h=ch + 0.2, r1=cd * 0.62, r2=cd / 2, $fn=48);
        // 顶部滚花齿冠圈
        translate([0, 0, ft + ch - 4])
          for (i = [0 : n_crown - 1])
            rotate([0, 0, i * 360 / n_crown])
              translate([cd / 2, 0, 2])
                cube([1.6, 1.8, 4], center=true);
      }
      // 中心阶梯内孔
      translate([0, 0, -1])
        cylinder(h=total_h + 4, r=bd / 2, $fn=36);
      translate([0, 0, ft + ch * 0.35])
        cylinder(h=ch, r1=bd / 2, r2=(cd - 4.5) / 2, $fn=42);
      // 法兰四均布螺栓孔
      for (a = [45, 135, 225, 315]) {
        rotate([0, 0, a])
          translate([(fd / 2 + cd * 0.62) / 2, 0, -1])
            cylinder(h=ft + 4, r=max(1.2, bolt_d / 2), $fn=22);
      }
    }
}
`
  ),

  s3dPart(
    's3d_notched_ring.scad',
    '外周分度槽卡环',
    'bracket_cad',
    'hardware',
    'washer',
    'Ø44×8 mm',
    'Sand3D CAD 基准件 f03 外周均布分度卡槽定位环（适合钩形扳手锁紧螺母、编码盘与轴承压盖）',
    `// Sand3D quickstart f03 外周均布分度槽倒角锁紧环 (Apache-2.0)
module s3d_notched_ring(outer_d=44, inner_d=24, h=8, notches=8, notch_w=4.5, notch_depth=3.5) {
  ro = max(12, outer_d / 2);
  ri = min(ro - 3, max(3, inner_d / 2));
  hh = max(2.5, h);
  nn = max(3, min(24, round(notches)));
  nw = max(1.5, notch_w);
  nd = min(ro - ri - 1.5, max(1, notch_depth));
  ch = min(hh * 0.22, 1.2);
  difference() {
    hull() {
      cylinder(h=hh - ch * 2, r=ro, center=true, $fn=60);
      cylinder(h=hh, r=ro - ch, center=true, $fn=60);
    }
    cylinder(h=hh + 4, r=ri, center=true, $fn=48);
    for (i = [0 : nn - 1]) {
      rotate([0, 0, i * 360 / nn])
        translate([ro, 0, 0])
          cube([nd * 2, nw, hh + 4], center=true);
    }
  }
}
`
  ),

  s3dPart(
    's3d_window_frame_plate.scad',
    '圆角视窗导槽框板',
    'bracket_cad',
    'enclosure',
    'plate',
    '58×48×8 mm',
    'Sand3D CAD 基准件 f11 仪器观察窗压框板（圆角玻璃嵌槽阶梯视窗 + 四角沉孔 + 侧边密封导槽）',
    `// Sand3D quickstart f11 圆角视窗密封导槽框板 (Apache-2.0)
use <lib/sand3d_primitives.scad>

module s3d_window_frame_plate(w=58, d=48, h=8, win_w=32, win_d=22, corner_r=5, hole_d=3.6, groove=2.2) {
  bw = max(24, w);
  bd = max(20, d);
  hh = max(4, h);
  ww = min(bw - 12, max(8, win_w));
  wd = min(bd - 12, max(8, win_d));
  gv = min(hh * 0.35, max(0.8, groove));
  difference() {
    linear_extrude(height=hh, center=true, convexity=6)
      s3d_rounded_rect_2d(bw, bd, corner_r);
    // 中心贯穿视窗
    linear_extrude(height=hh + 4, center=true)
      s3d_rounded_rect_2d(ww, wd, max(1.5, corner_r * 0.6));
    // 上表面亚克力镜片承托止口台阶
    translate([0, 0, hh / 2 - gv / 2 + 0.1])
      linear_extrude(height=gv + 0.2, center=true)
        s3d_rounded_rect_2d(ww + 4.4, wd + 4.4, max(2, corner_r * 0.75));
    // 左右外侧卡槽
    for (sx = [-1, 1]) {
      translate([sx * bw / 2, 0, 0])
        cube([gv * 1.8, bd * 0.56, gv * 1.5], center=true);
    }
    // 四角螺丝孔
    for (sx = [-1, 1], sy = [-1, 1]) {
      translate([sx * (bw / 2 - 6.5), sy * (bd / 2 - 6.5), 0])
        cylinder(h=hh + 4, r=max(1.1, hole_d / 2), center=true, $fn=24);
    }
  }
}
`
  ),

  s3dPart(
    's3d_twisted_loft_cover.scad',
    '扭转渐变肋槽罩壳',
    'bracket_cad',
    'enclosure',
    'rounded-box',
    '44×34×28 mm',
    'Sand3D CAD 基准件 f25 多截面扭转收缩放样防护罩（底部带十字安装耳翼与对向定位卡槽）',
    `// Sand3D quickstart f25 多截面扭转收缩放样罩壳 (Apache-2.0)
use <lib/sand3d_primitives.scad>

module s3d_twisted_loft_cover(base_w=44, base_d=34, h=28, twist_deg=22, taper_ratio=0.68, wall=2.8) {
  bw = max(18, base_w);
  bd = max(16, base_d);
  hh = max(10, h);
  tp = min(1.0, max(0.35, taper_ratio));
  wl = min(min(bw, bd) * 0.22, max(1.4, wall));
  steps = 8;
  outer_rings = [
    for (i = [0 : steps])
      let(
        t = i / steps,
        s = 1 - (1 - tp) * t,
        z = -hh / 2 + t * hh
      )
      s3d_ring_se(bw * s, bd * s, 3.6, z, 0, 0, twist_deg * t, 36)
  ];
  inner_rings = [
    for (i = [0 : steps])
      let(
        t = i / steps,
        s = 1 - (1 - tp) * t,
        z = -hh / 2 - 1 + t * (hh - wl + 1)
      )
      s3d_ring_se(max(4, bw * s - wl * 2), max(4, bd * s - wl * 2), 3.6, z, 0, 0, twist_deg * t, 32)
  ];
  difference() {
    union() {
      s3d_loft_rings(outer_rings);
      // 底部安装外翻裙边
      translate([0, 0, -hh / 2 + 2])
        linear_extrude(height=4, center=true)
          s3d_rounded_rect_2d(bw + 10, bd + 6, 4);
    }
    s3d_loft_rings(inner_rings);
    for (sx = [-1, 1]) {
      translate([sx * (bw / 2 + 2.5), 0, -hh / 2 + 2])
        cylinder(h=10, r=1.8, center=true, $fn=20);
    }
  }
}
`
  ),

  s3dPart(
    's3d_bent_wire_hoop.scad',
    '圆角折弯线材护环',
    'bracket_cad',
    'wiring',
    'tube',
    '52×34×22 mm',
    'Sand3D solids.wire 空间三维圆角折弯金属防护栏杆/理线导环（带底部双安装法兰脚座）',
    `// Sand3D solids.wire 空间圆角折弯线材护环与导框 (Apache-2.0)
use <lib/sand3d_primitives.scad>

module s3d_bent_wire_hoop(w=52, d=34, wire_d=4.0, bend_r=7, rise_h=18) {
  hw = max(12, w / 2);
  hd = max(8, d / 2);
  rw = max(1.0, wire_d / 2);
  br = min(min(hw, hd) - 2, max(2, bend_r));
  rh = max(6, rise_h);
  z0 = -rh / 2;
  z1 = rh / 2;
  // 构造平滑圆角拱门折弯路径（左后脚 -> 左上角 -> 前横梁 -> 右上角 -> 右后脚）
  path = concat(
    [[-hw + br, hd, z0], [-hw + br, hd * 0.4, z0 + rh * 0.45]],
    [for (i = [0 : 4])
      let(a = 180 + 90 * i / 4)
      [-hw + br + br * cos(a), -hd + br + br * sin(a), z1 - (4 - i) * 0.6]
    ],
    [for (i = [0 : 4])
      let(a = 270 + 90 * i / 4)
      [hw - br + br * cos(a), -hd + br + br * sin(a), z1 - i * 0.6]
    ],
    [[hw - br, hd * 0.4, z0 + rh * 0.45], [hw - br, hd, z0]]
  );
  union() {
    s3d_tube_sweep(path, rw=rw, segs=14);
    for (sx = [-1, 1]) {
      translate([sx * (hw - br), hd, z0 + 1.5])
        difference() {
          cylinder(h=3, r=rw * 2.4, center=true, $fn=24);
          translate([sx * rw * 1.3, 0, 0])
            cylinder(h=6, r=1.4, center=true, $fn=16);
        }
    }
  }
}
`
  ),

  // =========================================================================
  // Group 4: 精密机构与外设组件 (mechanism · 6 款)
  // =========================================================================
  s3dPart(
    's3d_xyz_carriage_plate.scad',
    'XYZ 十字滑台滑块座',
    'mechanism',
    'actuator',
    'plate',
    '56×48×18 mm',
    'Sand3D gallery A7 Linear Stage 精密光轴丝杠十字滑台滑块座（双直线轴承导向孔 + 中央丝杠螺母座 + 台面阵列螺孔）',
    `// Sand3D gallery A7 精密光轴丝杠滑台滑块座 (Apache-2.0)
use <lib/sand3d_primitives.scad>

module s3d_xyz_carriage_plate(w=56, d=48, h=18, rail_span=34, rod_d=8.2, nut_bore=10.5) {
  bw = max(36, w);
  bd = max(24, d);
  hh = max(12, h);
  rs = min(bd - 12, max(16, rail_span));
  rd = max(3, rod_d);
  nb = max(4, nut_bore);
  difference() {
    union() {
      // 顶层安装平台板
      translate([0, 0, hh / 2 - 3])
        linear_extrude(height=6, center=true)
          s3d_rounded_rect_2d(bw, bd, 4);
      // 下层双光轴轴承抱箍块与中央丝杠座凸台
      for (sy = [-1, 1]) {
        translate([0, sy * rs / 2, -2])
          cube([bw - 6, rd + 7, hh - 4], center=true);
      }
      translate([0, 0, -2])
        cube([bw * 0.55, nb + 8, hh - 4], center=true);
    }
    // 双平行光轴直线轴承通道 (沿 X 轴)
    for (sy = [-1, 1]) {
      translate([0, sy * rs / 2, -2.5])
        rotate([0, 90, 0])
          cylinder(h=bw + 6, r=rd / 2, center=true, $fn=32);
    }
    // 中央 T8 丝杠铜螺母通孔与法兰沉孔
    translate([0, 0, -2.5])
      rotate([0, 90, 0])
        cylinder(h=bw + 6, r=nb / 2, center=true, $fn=32);
    // 顶面 4×M3 负载连接螺孔阵
    for (sx = [-1, 1], sy = [-1, 1]) {
      translate([sx * (bw / 2 - 9), sy * (rs / 2), hh / 2 - 3])
        cylinder(h=10, r=1.65, center=true, $fn=20);
    }
  }
}
`
  ),

  s3dPart(
    's3d_trunnion_yoke.scad',
    '耳轴 U 型云台叉架',
    'mechanism',
    'struct',
    'bracket',
    '64×20×43 mm',
    'Sand3D gallery A8 Tripod Clamp 三脚架/俯仰云台耳轴 U 型叉架（圆弧耳顶 + 同轴旋转销孔 + 底部方位回转孔）',
    `// Sand3D gallery A8 俯仰耳轴 U 型云台叉架 (Apache-2.0)
use <lib/sand3d_primitives.scad>

module s3d_trunnion_yoke(span_w=54, arm_h=38, depth=20, wall=5, pivot_d=6.2, base_bore=6.2) {
  sp = max(24, span_w);
  ah = max(20, arm_h);
  dp = max(12, depth);
  wl = max(3, wall);
  total_w = sp + wl * 2;
  total_h = ah + wl;
  translate([0, 0, -total_h / 2])
    difference() {
      union() {
        // 底部横梁与中心回转圆台
        translate([0, 0, wl / 2])
          linear_extrude(height=wl, center=true)
            s3d_rounded_rect_2d(total_w, dp, 4);
        cylinder(h=wl + 3, r=dp * 0.55, $fn=36);
        // 左右双立臂（带顶部半圆耳头）
        for (sx = [-1, 1]) {
          translate([sx * (sp / 2 + wl / 2), 0, 0])
            hull() {
              translate([0, 0, wl / 2])
                cube([wl, dp, wl], center=true);
              translate([0, 0, total_h - dp / 2])
                rotate([0, 90, 0])
                  cylinder(h=wl, r=dp / 2, center=true, $fn=36);
            }
        }
      }
      // 俯仰同轴旋转销轴通孔
      translate([0, 0, total_h - dp / 2])
        rotate([0, 90, 0])
          cylinder(h=total_w + 8, r=max(1.5, pivot_d / 2), center=true, $fn=28);
      // 底部中心方位旋转紧固螺栓孔
      translate([0, 0, -1])
        cylinder(h=wl + 8, r=max(1.5, base_bore / 2), $fn=28);
    }
}
`
  ),

  s3dPart(
    's3d_sculpted_keycap.scad',
    '三截面人体工学键帽',
    'mechanism',
    'enclosure',
    'rounded-box',
    '18.2×18.2×11.5 mm',
    'Sand3D gallery A4 Keyboard 机械键盘三截面超椭圆放样键帽（含顶部球面指腹凹槽与 MX 十字轴芯立柱）',
    `// Sand3D gallery A4 三截面放样机械键盘键帽 + MX 十字轴柱 (Apache-2.0)
use <lib/sand3d_primitives.scad>

module s3d_sculpted_keycap(base_w=18.2, base_d=18.2, h=11.5, top_scoop=1.8, wall=1.5, stem_cross=4.1) {
  bw = max(12, base_w);
  bd = max(12, base_d);
  hh = max(7, h);
  sc = min(hh * 0.3, max(0.4, top_scoop));
  wl = min(2.4, max(1.0, wall));
  cr = max(3.6, stem_cross);
  sr = (bw * bw * 0.4 + sc * sc) / (2 * sc);
  difference() {
    s3d_loft_rings([
      s3d_ring_se(bw, bd, 4.2, -hh / 2, 0, 0, 0, 36),
      s3d_ring_se(bw * 0.88, bd * 0.86, 3.8, 0, 0, 0.4, 0, 36),
      s3d_ring_se(bw * 0.74, bd * 0.72, 3.4, hh / 2, 0, 0.8, 0, 36)
    ]);
    // 顶部指腹圆柱/球面下凹弧
    translate([0, 0.8, hh / 2 + sr - sc])
      rotate([0, 90, 0])
        cylinder(h=bw * 2, r=sr, center=true, $fn=48);
    // 底部键帽内腔掏空
    s3d_loft_rings([
      s3d_ring_se(bw - wl * 2, bd - wl * 2, 4.0, -hh / 2 - 0.8, 0, 0, 0, 32),
      s3d_ring_se(bw * 0.74 - wl * 2, bd * 0.72 - wl * 2, 3.4, hh / 2 - sc - wl - 0.6, 0, 0.8, 0, 32)
    ]);
  }
  // 中央 Cherry MX 兼容十字轴套立柱
  stem_h = hh - sc - wl - 0.4;
  translate([0, 0, -hh / 2 + stem_h / 2 + 0.3])
    difference() {
      cylinder(h=stem_h, r=2.85, center=true, $fn=28);
      translate([0, 0, -0.8]) {
        cube([cr, 1.25, stem_h], center=true);
        cube([1.25, cr, stem_h], center=true);
      }
    }
}
`
  ),

  s3dPart(
    's3d_skateboard_deck.scad',
    '翘头圆弧滑板底板',
    'mechanism',
    'struct',
    'plate',
    '96×26×8.5 mm',
    'Sand3D gallery A5 Skateboard 双端上翘圆头滑板甲板/履带雪橇底板（含前后桥架 4 孔安装位）',
    `// Sand3D gallery A5 双端上翘滑板/雪橇甲板结构件 (Apache-2.0)
module s3d_skateboard_deck(length=96, w=26, thickness=3.6, kick_len=18, kick_deg=18, mount_span=54) {
  ll = max(56, length);
  bw = max(16, w);
  th = max(2.2, thickness);
  kl = min(ll * 0.28, max(8, kick_len));
  kd = min(35, max(5, kick_deg));
  flat_l = ll - kl * 2;
  ms = min(flat_l - 8, max(20, mount_span));
  difference() {
    union() {
      // 中段平直板面
      cube([flat_l, bw, th], center=true);
      // 左右双端圆头翘尾过渡
      for (sx = [-1, 1]) {
        hull() {
          translate([sx * (flat_l / 2 - 1), 0, 0])
            cube([2, bw, th], center=true);
          translate([sx * (flat_l / 2 + (kl - bw / 2) * cos(kd)), 0, (kl - bw / 2) * sin(kd)])
            rotate([0, -sx * kd, 0])
              cylinder(h=th, r=bw / 2, center=true, $fn=36);
        }
      }
    }
    // 前后轮架 (Trucks) 2×4 安装螺孔阵
    for (sx = [-1, 1], ix = [-1, 1], iy = [-1, 1]) {
      translate([sx * ms / 2 + ix * 3.5, iy * 5.0, 0])
        cylinder(h=th * 4, r=1.25, center=true, $fn=18);
    }
  }
}
`
  ),

  s3dPart(
    's3d_binocular_barrel.scad',
    '望远镜放样双联镜筒',
    'mechanism',
    'sensor',
    'sensor',
    '60×28×52 mm',
    'Sand3D gallery A9 Binoculars 渐缩双联光学镜头护筒（含铰接中桥调焦毂与物镜/目镜阶梯内腔）',
    `// Sand3D gallery A9 双联渐缩光学镜筒壳体 (Apache-2.0)
use <lib/sand3d_primitives.scad>

module s3d_binocular_barrel(obj_d=26, eye_d=18, length=52, bridge_span=32, wall=2.2) {
  ro = max(8, obj_d / 2);
  re = min(ro, max(6, eye_d / 2));
  ll = max(24, length);
  bs = max(ro * 2 + 2, bridge_span);
  wl = min(re * 0.35, max(1.2, wall));
  difference() {
    union() {
      // 左右双光学锥筒
      for (sx = [-1, 1]) {
        translate([sx * bs / 2, 0, 0]) {
          cylinder(h=ll, r1=ro, r2=re, center=true, $fn=44);
          // 物镜端防撞胶圈凸环与目镜眼罩环
          translate([0, 0, -ll / 2 + 3])
            cylinder(h=6, r=ro + 1.2, center=true, $fn=44);
          translate([0, 0, ll / 2 - 2.5])
            cylinder(h=5, r=re + 1.0, center=true, $fn=40);
        }
      }
      // 中央双铰接桥板与调焦滚轮毂
      hull() {
        for (sx = [-1, 1])
          translate([sx * bs / 2, 0, 0])
            cylinder(h=ll * 0.42, r=re * 0.55, center=true, $fn=28);
      }
      cylinder(h=ll * 0.62, r=5.5, center=true, $fn=32);
    }
    // 左右光学通光阶梯孔与中央转轴孔
    for (sx = [-1, 1]) {
      translate([sx * bs / 2, 0, 0])
        cylinder(h=ll + 4, r1=max(2, ro - wl), r2=max(2, re - wl), center=true, $fn=40);
    }
    cylinder(h=ll + 6, r=2.0, center=true, $fn=22);
  }
}
`
  ),

  s3dPart(
    's3d_ribbed_bottle_cap.scad',
    '防滑竖纹视窗旋盖',
    'mechanism',
    'enclosure',
    'washer',
    'Ø34×16 mm',
    'Sand3D gallery A11 Pill Bottle 防滑竖棱旋盖罩（外周均布防滑凸棱 + 顶盖剂量观察扇窗 + 内止口膛腔）',
    `// Sand3D gallery A11 防滑竖棱旋盖罩 (Apache-2.0)
module s3d_ribbed_bottle_cap(d=34, h=16, wall=2.4, ribs=24, rib_depth=0.9, window_w=12) {
  rad = max(10, d / 2);
  hh = max(8, h);
  wl = min(rad * 0.3, max(1.2, wall));
  nr = max(8, min(48, round(ribs)));
  rd = min(2.2, max(0.3, rib_depth));
  ww = min(rad * 1.1, max(4, window_w));
  difference() {
    union() {
      cylinder(h=hh, r=rad, center=true, $fn=56);
      for (i = [0 : nr - 1]) {
        rotate([0, 0, i * 360 / nr])
          translate([rad, 0, -1])
            cylinder(h=hh - 2, r=rd, center=true, $fn=12);
      }
    }
    // 内部旋合瓶口盲腔
    translate([0, 0, -wl])
      cylinder(h=hh, r=rad - wl, center=true, $fn=52);
    // 顶盖偏心观察小窗
    translate([rad * 0.36, 0, hh / 2])
      cube([rad * 0.52, ww, wl * 3], center=true);
  }
}
`
  ),

  // =========================================================================
  // Group 5: 日用器物与工业造型 (daily_design · 7 款)
  // =========================================================================
  s3dPart(
    's3d_table_lamp_shade.scad',
    '回转灯座与锥形灯罩',
    'daily_design',
    'enclosure',
    'sensor',
    'Ø46×58 mm',
    'Sand3D docs/examples/lamp.py 现代桌面台灯总成（车削曲面配重灯座 + 纤细灯杆 + 镂空支撑十字架锥形薄壁灯罩）',
    `// Sand3D docs/examples/lamp.py 回转灯座与薄壁锥形灯罩 (Apache-2.0)
module s3d_table_lamp_shade(base_d=30, shade_bot_d=46, shade_top_d=24, total_h=58, wall=2.2) {
  rb = max(10, base_d / 2);
  rsb = max(14, shade_bot_d / 2);
  rst = min(rsb - 2, max(8, shade_top_d / 2));
  th = max(36, total_h);
  wl = min(4, max(1.4, wall));
  shade_h = th * 0.42;
  translate([0, 0, -th / 2])
    union() {
      // 回转阶梯圆润灯座 + 中轴灯杆
      rotate_extrude($fn=48)
        polygon(points=[
          [0, 0], [rb, 0], [rb, 3], [rb * 0.72, 6.5],
          [3.2, 9], [2.6, th - shade_h * 0.45], [0, th - shade_h * 0.45]
        ]);
      // 薄壁锥台灯罩
      translate([0, 0, th - shade_h])
        difference() {
          cylinder(h=shade_h, r1=rsb, r2=rst, $fn=52);
          translate([0, 0, -1])
            cylinder(h=shade_h + 2, r1=max(3, rsb - wl), r2=max(3, rst - wl), $fn=48);
        }
      // 灯罩内部十字支架环 (Spider Harp)
      translate([0, 0, th - shade_h * 0.5]) {
        cylinder(h=3, r=5.5, center=true, $fn=28);
        for (a = [0, 90])
          rotate([0, 0, a])
            cube([(rsb + rst) - wl, 2.4, 2.4], center=true);
      }
    }
}
`
  ),

  s3dPart(
    's3d_tapered_chair.scad',
    '锥腿铆扣靠背椅',
    'daily_design',
    'struct',
    'foot',
    '38×38×56 mm',
    'Sand3D docs/examples/chair.py 现代家具比例模型（超椭圆圆角座垫 + 四根外撇锥形椅腿 + 弧面铆扣靠背）',
    `// Sand3D docs/examples/chair.py 外撇锥腿铆扣靠背椅 (Apache-2.0)
use <lib/sand3d_primitives.scad>

module s3d_tapered_chair(seat_w=38, seat_d=36, seat_h=28, back_h=28, leg_d=4.5) {
  sw = max(22, seat_w);
  sd = max(22, seat_d);
  sh = max(16, seat_h);
  bh = max(16, back_h);
  lr = max(1.4, leg_d / 2);
  total_h = sh + bh;
  translate([0, 0, -total_h / 2])
    union() {
      // 超椭圆座垫板
      translate([0, 0, sh])
        s3d_loft_rings([
          s3d_ring_se(sw, sd, 3.8, -2.5, 0, 0, 0, 36),
          s3d_ring_se(sw * 0.96, sd * 0.96, 3.8, 2.5, 0, 0, 0, 36)
        ]);
      // 四根外撇锥形椅腿
      for (sx = [-1, 1], sy = [-1, 1]) {
        hull() {
          translate([sx * (sw * 0.34), sy * (sd * 0.34), sh - 1])
            sphere(r=lr, $fn=18);
          translate([sx * (sw * 0.43), sy * (sd * 0.43), lr * 0.7])
            sphere(r=lr * 0.68, $fn=18);
        }
      }
      // 后侧双靠背立柱 + 靠背软包板与装饰铆扣
      for (sx = [-1, 1]) {
        hull() {
          translate([sx * (sw * 0.34), sd * 0.36, sh])
            sphere(r=lr * 0.92, $fn=18);
          translate([sx * (sw * 0.34), sd * 0.44, sh + bh - 4])
            sphere(r=lr * 0.8, $fn=18);
        }
      }
      translate([0, sd * 0.41, sh + bh * 0.65])
        rotate([82, 0, 0]) {
          linear_extrude(height=4.2, center=true)
            s3d_rounded_rect_2d(sw * 0.88, bh * 0.56, 4);
          for (bx = [-sw * 0.22, 0, sw * 0.22])
            translate([bx, 0, 2.2])
              sphere(r=1.6, $fn=16);
        }
    }
}
`
  ),

  s3dPart(
    's3d_tufted_backrest.scad',
    '菱格拉扣软包靠背',
    'daily_design',
    'enclosure',
    'rounded-box',
    '56×12×38 mm',
    'Sand3D programs/tufted_chair.py 切斯特菲尔德菱格拉扣软包面板（行列深窝压痕 + 纽扣圆球阵列）',
    `// Sand3D programs/tufted_chair.py 菱格拉扣软包面板 (Apache-2.0)
use <lib/sand3d_primitives.scad>

module s3d_tufted_backrest(w=56, h=38, thickness=12, cols=3, rows=2, tuft_depth=2.8) {
  bw = max(28, w);
  bh = max(22, h);
  th = max(6, thickness);
  nc = max(1, min(6, round(cols)));
  nr = max(1, min(4, round(rows)));
  td = min(th * 0.35, max(0.8, tuft_depth));
  pitch_x = (bw - 16) / max(1, nc);
  pitch_y = (bh - 14) / max(1, nr);
  union() {
    difference() {
      s3d_loft_rings([
        s3d_ring_se(bw, bh, 4.2, -th / 2, 0, 0, 0, 40),
        s3d_ring_se(bw * 0.98, bh * 0.98, 4.0, th / 2 - 2.2, 0, 0, 0, 40),
        s3d_ring_se(bw * 0.90, bh * 0.90, 3.6, th / 2, 0, 0, 0, 40)
      ]);
      // 拉扣压窝球坑阵列
      for (r_i = [0 : nr - 1], c_i = [0 : nc - 1]) {
        tx = (c_i - (nc - 1) / 2) * pitch_x;
        ty = (r_i - (nr - 1) / 2) * pitch_y;
        translate([tx, ty, th / 2 + 2.2 - td])
          sphere(r=4.2, $fn=24);
      }
    }
    // 窝底装饰包扣圆珠
    for (r_i = [0 : nr - 1], c_i = [0 : nc - 1]) {
      tx = (c_i - (nc - 1) / 2) * pitch_x;
      ty = (r_i - (nr - 1) / 2) * pitch_y;
      translate([tx, ty, th / 2 - td - 0.6])
        sphere(r=1.8, $fn=20);
    }
  }
}
`
  ),

  s3dPart(
    's3d_ergonomic_spoon.scad',
    '放样手柄汤匙',
    'daily_design',
    'enclosure',
    'foot',
    '88×22×10 mm',
    'Sand3D programs/cutlery.py 多截面超椭圆渐变弧形手柄 + 椭球薄壳勺碗一体化放样汤匙',
    `// Sand3D programs/cutlery.py 多截面放样人体工学汤匙 (Apache-2.0)
use <lib/sand3d_primitives.scad>

module s3d_ergonomic_spoon(handle_len=56, bowl_len=32, bowl_w=22, bowl_depth=6.5, thickness=2.6) {
  hl = max(30, handle_len);
  bl = max(18, bowl_len);
  bw = max(12, bowl_w);
  bd = max(3.5, bowl_depth);
  th = max(1.6, thickness);
  total_l = hl + bl;
  // 沿 X 轴排布：左端勺柄尾 -> 颈部收腰 -> 右端椭球勺碗
  translate([-total_l / 2 + hl * 0.55, 0, 0])
    union() {
      // 5 截面弧形渐变超椭圆手柄
      rotate([0, 90, 0])
        s3d_loft_rings([
          s3d_ring_se(th * 1.2, bw * 0.48, 2.6, -hl * 0.55, -1.2, 0, 0, 24),
          s3d_ring_se(th * 1.15, bw * 0.36, 2.8, -hl * 0.2, 0.8, 0, 0, 24),
          s3d_ring_se(th * 1.1, bw * 0.25, 3.0, hl * 0.18, 1.5, 0, 0, 24),
          s3d_ring_se(th * 1.2, bw * 0.34, 2.8, hl * 0.45, -0.5, 0, 0, 24)
        ]);
      // 椭球薄壳勺碗
      translate([hl * 0.45 + bl * 0.44, 0, bd * 0.35])
        difference() {
          scale([bl / 2, bw / 2, bd])
            sphere(r=1, $fn=40);
          translate([0, 0, th * 0.85])
            scale([max(2, bl / 2 - th), max(2, bw / 2 - th), bd])
              sphere(r=1, $fn=36);
          translate([0, 0, bd + 2])
            cube([bl + 6, bw + 6, bd * 2 + 4], center=true);
        }
    }
}
`
  ),

  s3dPart(
    's3d_curved_fork.scad',
    '弧面四齿餐叉',
    'daily_design',
    'enclosure',
    'foot',
    '84×18×9 mm',
    'Sand3D programs/cutlery.py 多截面放样手柄 + 曲面叉肩 + 可调齿数锥尖餐叉',
    `// Sand3D programs/cutlery.py 多截面放样弧面多齿餐叉 (Apache-2.0)
use <lib/sand3d_primitives.scad>

module s3d_curved_fork(handle_len=54, head_len=30, head_w=18, tines=4, thickness=2.6) {
  hl = max(30, handle_len);
  fl = max(18, head_len);
  fw = max(12, head_w);
  nt = max(2, min(6, round(tines)));
  th = max(1.6, thickness);
  slot_w = fw / (nt * 2 - 1);
  total_l = hl + fl;
  translate([-total_l / 2 + hl * 0.55, 0, 0])
    union() {
      // 弧形放样手柄
      rotate([0, 90, 0])
        s3d_loft_rings([
          s3d_ring_se(th * 1.2, fw * 0.55, 2.6, -hl * 0.55, -1.0, 0, 0, 24),
          s3d_ring_se(th * 1.1, fw * 0.34, 2.8, 0, 1.0, 0, 0, 24),
          s3d_ring_se(th * 1.15, fw * 0.42, 3.0, hl * 0.45, -0.4, 0, 0, 24)
        ]);
      // 叉头曲面掌板与多齿开槽
      translate([hl * 0.45 + fl * 0.48, 0, -0.6])
        rotate([0, -5, 0])
          difference() {
            hull() {
              translate([-fl * 0.45, 0, 0])
                cube([4, fw * 0.44, th], center=true);
              translate([-fl * 0.22, 0, -0.5])
                cube([6, fw, th], center=true);
              translate([fl * 0.46, 0, 0.8])
                cube([3, fw * 0.88, th * 0.72], center=true);
            }
            for (i = [0 : nt - 2]) {
              sy = ((i + 0.5) - (nt - 1) / 2) * (fw * 0.82 / max(1, nt - 1));
              translate([fl * 0.12, sy, 0])
                cube([fl * 0.76, slot_w * 0.85, th * 4], center=true);
            }
          }
    }
}
`
  ),

  s3dPart(
    's3d_washer_porthole_cab.scad',
    '滚筒洗衣机舷窗机壳',
    'daily_design',
    'enclosure',
    'rounded-box',
    '46×44×58 mm',
    'Sand3D programs/washing_machine.py 滚筒洗衣机微缩工业造型壳体（含顶部控制面板旋钮、皂粉盒槽与前置凸环舷窗门）',
    `// Sand3D programs/washing_machine.py 滚筒洗衣机舷窗机壳 (Apache-2.0)
use <lib/sand3d_primitives.scad>

module s3d_washer_porthole_cab(w=46, d=42, h=58, door_d=28, drum_depth=16, corner_r=3.5) {
  bw = max(30, w);
  bd = max(26, d);
  bh = max(38, h);
  dd = min(bw * 0.74, max(16, door_d));
  dp = min(bd * 0.65, max(6, drum_depth));
  difference() {
    union() {
      // 圆角箱体主壳
      linear_extrude(height=bh, center=true, convexity=6)
        s3d_rounded_rect_2d(bw, bd, corner_r);
      // 前置圆形观察舷窗门框与右侧门把手凸块
      translate([0, -bd / 2 - 1.6, -bh * 0.06])
        rotate([90, 0, 0]) {
          cylinder(h=3.6, r=dd / 2, center=true, $fn=48);
          translate([dd * 0.40, 0, 0.5])
            cube([3.2, 8, 4.2], center=true);
        }
      // 右上模式选择旋钮
      translate([bw * 0.25, -bd / 2 - 1.5, bh * 0.36])
        rotate([90, 0, 0])
          cylinder(h=3.2, r=3.6, center=true, $fn=28);
    }
    // 内滚筒深窝与舷窗玻璃凹腔
    translate([0, -bd / 2 + dp / 2 - 2, -bh * 0.06])
      rotate([90, 0, 0])
        cylinder(h=dp + 4, r=dd * 0.36, center=true, $fn=44);
    // 顶部控制栏分界横槽与左上洗涤剂抽屉微槽
    translate([0, -bd / 2, bh * 0.25])
      cube([bw + 2, 2.2, 1.2], center=true);
    translate([-bw * 0.24, -bd / 2, bh * 0.36])
      cube([bw * 0.34, 2.4, 5.5], center=true);
  }
}
`
  ),

  s3dPart(
    's3d_weight_stack_plate.scad',
    '配重片导向选针座',
    'daily_design',
    'hardware',
    'plate',
    '68×30×14.5 mm',
    'Sand3D programs/weight_stack.py 力量器械配重片组件（含双侧光杆导向衬套凸环、中央吊杆孔与侧面插销选重孔）',
    `// Sand3D programs/weight_stack.py 器械配重块与导向衬套座 (Apache-2.0)
use <lib/sand3d_primitives.scad>

module s3d_weight_stack_plate(w=68, d=30, h=12, rod_span=42, rod_bore=10.5, pin_bore=8.5) {
  bw = max(42, w);
  bd = max(20, d);
  hh = max(6, h);
  rs = min(bw - 18, max(22, rod_span));
  rb = max(3, rod_bore / 2);
  pb = max(2.5, pin_bore / 2);
  difference() {
    union() {
      linear_extrude(height=hh, center=true, convexity=6)
        s3d_rounded_rect_2d(bw, bd, 5);
      // 顶面双导向胶垫防撞凸环
      for (sx = [-1, 1]) {
        translate([sx * rs / 2, 0, hh / 2 + 1.2])
          cylinder(h=2.6, r=rb + 2.8, center=true, $fn=32);
      }
    }
    // 左右竖直导向杆通孔 + 中央选择杆通孔
    for (sx = [-1, 1]) {
      translate([sx * rs / 2, 0, 0])
        cylinder(h=hh + 8, r=rb, center=true, $fn=32);
    }
    cylinder(h=hh + 8, r=pb * 1.15, center=true, $fn=32);
    // 前后横穿插销选重圆槽孔
    rotate([90, 0, 0])
      cylinder(h=bd + 6, r=min(hh * 0.34, pb * 0.8), center=true, $fn=24);
  }
}
`
  ),

  // =========================================================================
  // Group 6: 沉孔与腔槽布尔工具 (boolean_feature · 2 款 · hole: true)
  // =========================================================================
  s3dPart(
    's3d_cbore_csk_hole.scad',
    '沉头/柱头复合螺孔模',
    'boolean_feature',
    'hole',
    'hole-cylinder',
    'Ø9/8.5/4.4×22 mm 挖孔',
    'Sand3D edit.hole(cbore+csk) 复合螺栓布尔挖孔工具（上部柱头沉孔 + 锥面过渡沉头导角 + 下部通孔）',
    `// Sand3D edit.hole 柱头沉孔 + 锥形沉头导角复合布尔挖孔模 (Apache-2.0)
module s3d_cbore_csk_hole(shaft_d=4.4, h=22, cbore_d=8.5, cbore_h=4.2, csk_d=9.0, csk_h=2.4) {
  sd = max(1.6, shaft_d);
  th = max(8, h);
  cbd = max(sd + 1.5, cbore_d);
  cbh = min(th * 0.5, max(0, cbore_h));
  ckd = max(cbd, csk_d);
  ckh = min(th * 0.35, max(0.5, csk_h));
  union() {
    cylinder(h=th, r=sd / 2, center=true, $fn=32);
    if (cbh > 0.1) {
      translate([0, 0, th / 2 - cbh / 2])
        cylinder(h=cbh, r=cbd / 2, center=true, $fn=36);
    }
    translate([0, 0, th / 2 - cbh - ckh / 2 + 0.05])
      cylinder(h=ckh + 0.1, r1=sd / 2, r2=ckd / 2, center=true, $fn=36);
  }
}
`,
    { hole: true }
  ),

  s3dPart(
    's3d_rounded_pocket_hole.scad',
    '圆角矩形盲槽挖孔模',
    'boolean_feature',
    'hole',
    'slot',
    '34×22×10 mm 腔槽',
    'Sand3D edit.pocket 铣削式圆角矩形腔槽布尔挖孔模（含槽底平滑斜角过渡，一键掏空电路电池仓或收纳槽）',
    `// Sand3D edit.pocket 铣削圆角矩形带底倒角盲槽挖孔模 (Apache-2.0)
use <lib/sand3d_primitives.scad>

module s3d_rounded_pocket_hole(w=34, d=22, depth=10, corner_r=4.5, floor_chamfer=1.5) {
  bw = max(8, w);
  bd = max(8, d);
  dp = max(2, depth);
  fc = min(dp * 0.45, min(min(bw, bd) * 0.25, max(0.2, floor_chamfer)));
  hull() {
    translate([0, 0, fc / 2])
      linear_extrude(height=dp - fc, center=true)
        s3d_rounded_rect_2d(bw, bd, corner_r);
    translate([0, 0, -dp / 2 + 0.25])
      linear_extrude(height=0.5, center=true)
        s3d_rounded_rect_2d(max(2, bw - fc * 2), max(2, bd - fc * 2), max(0.8, corner_r - fc * 0.6));
  }
}
`,
    { hole: true }
  ),

  // =========================================================================
  // Sand3D 进阶扩展包（+12 款：六大分组每组新增 2 款，合计 48 款）
  // =========================================================================
  s3dPart(
    's3d_ogive_nose_cone.scad',
    '尖拱气动整流鼻锥',
    'profile_solid',
    'enclosure',
    'rounded-box',
    'Ø38×56 mm',
    'Sand3D solids.revolve 切线尖拱曲线气动整流罩/航模火箭头锥（带卡口止口肩阶与内腔减重）',
    `// Sand3D solids.revolve 切线尖拱气动鼻锥 (Apache-2.0)
use <lib/sand3d_primitives.scad>

module s3d_ogive_nose_cone(base_d=38, cone_h=46, shoulder_h=10, wall=2.4) {
  r = max(10, base_d / 2);
  l = max(20, cone_h);
  sh = max(4, shoulder_h);
  wl = min(r * 0.35, max(1.6, wall));
  rho = (r * r + l * l) / (2 * r);
  total_h = l + sh;
  steps = 16;
  outer_rings = concat(
    [
      s3d_ring_circle(r - wl * 0.85, -sh, 36),
      s3d_ring_circle(r - wl * 0.85, -0.2, 36),
      s3d_ring_circle(r, 0, 36)
    ],
    [for (i = [1 : steps])
      let(
        z = l * i / steps,
        rx = max(1.0, sqrt(max(0, rho * rho - z * z)) + r - rho)
      )
      s3d_ring_circle(rx, z, 36)
    ]
  );
  translate([0, 0, -total_h / 2 + sh])
    difference() {
      s3d_loft_rings(outer_rings);
      translate([0, 0, -sh - 1])
        cylinder(h=sh + l * 0.68, r1=max(2, r - wl * 1.9), r2=2.0, $fn=32);
    }
}
`
  ),

  s3dPart(
    's3d_corrugated_bellows.scad',
    '多层波纹伸缩防尘套',
    'profile_solid',
    'struct',
    'tube',
    'Ø36×42 mm',
    'Sand3D solids.loft 多波峰正弦折皱防尘护套管（含上下平口抱箍端颈，适合丝杠与光轴防尘建模）',
    `// Sand3D solids.loft 丝杠光轴波纹防尘套管 (Apache-2.0)
use <lib/sand3d_primitives.scad>

module s3d_corrugated_bellows(outer_d=36, inner_d=24, h=42, waves=5, wall=2.2) {
  ro = max(12, outer_d / 2);
  ri = min(ro - 3, max(7, inner_d / 2));
  hh = max(18, h);
  wv = max(2, round(waves));
  wl = min(ri - 2, max(1.4, wall));
  steps = wv * 4;
  outer_rings = [
    for (i = [0 : steps])
      let(
        t = i / steps,
        rad = (i == 0 || i == steps) ? (ro + ri) * 0.5 : (ri + (ro - ri) * (0.5 - 0.5 * cos(360 * wv * t)))
      )
      s3d_ring_circle(rad, -hh / 2 + t * hh, 36)
  ];
  difference() {
    s3d_loft_rings(outer_rings);
    cylinder(h=hh + 4, r=max(2, ri - wl), center=true, $fn=36);
  }
}
`
  ),

  s3dPart(
    's3d_geneva_wheel.scad',
    '马耳他十字间歇槽轮',
    'drive_turned',
    'drive',
    'gear',
    'Ø54×9 mm',
    'Sand3D gallery 经典马耳他十字间歇分度槽轮（6 工位径向拨销滑槽 + 半月锁止止动弧与轴毂）',
    `// Sand3D 马耳他十字间歇分度槽轮机构 (Apache-2.0)
module s3d_geneva_wheel(outer_d=54, h=7, slots=6, pin_w=5.2, lock_r=14, bore_d=6.0) {
  od = max(36, outer_d);
  hh = max(4, h);
  n = max(4, min(10, round(slots)));
  pw = min(od * 0.16, max(3.0, pin_w));
  lr = min(od * 0.34, max(7, lock_r));
  difference() {
    union() {
      cylinder(h=hh, d=od, center=true, $fn=72);
      cylinder(h=hh + 4, d=bore_d + 8, center=true, $fn=40);
    }
    cylinder(h=hh + 8, d=bore_d, center=true, $fn=32);
    for (i = [0 : n - 1]) {
      // 径向拨销圆头导向槽
      rotate([0, 0, i * 360 / n])
        hull() {
          translate([od * 0.22, 0, 0])
            cylinder(h=hh + 4, d=pw, center=true, $fn=24);
          translate([od * 0.54, 0, 0])
            cylinder(h=hh + 4, d=pw, center=true, $fn=24);
        }
      // 相邻槽间外凸锁止止动月牙缺口
      rotate([0, 0, (i + 0.5) * 360 / n])
        translate([od / 2 + lr * 0.38, 0, 0])
          cylinder(h=hh + 4, r=lr, center=true, $fn=40);
    }
  }
}
`
  ),

  s3dPart(
    's3d_timing_tooth_pulley.scad',
    '双挡边同步齿形带轮',
    'drive_turned',
    'drive',
    'gear',
    'Ø34×18 mm',
    'Sand3D 车削+分度铣齿双挡边同步带轮（带上下挡圈、梯形齿廓、凸台锁紧毂与横向顶丝孔）',
    `// Sand3D 双挡边同步齿形传动带轮 (Apache-2.0)
module s3d_timing_tooth_pulley(teeth=28, belt_w=8, hub_d=16, hub_h=6, bore_d=5.0) {
  nt = max(14, round(teeth));
  pitch_r = nt * 2.0 / (2 * PI) * 1.45;
  bw = max(5, belt_w);
  hh = max(4, hub_h);
  flange_h = 1.6;
  total_h = bw + flange_h * 2 + hh;
  translate([0, 0, -total_h / 2])
    difference() {
      union() {
        // 下挡圈 + 顶挡圈
        cylinder(h=flange_h, r=pitch_r + 2.2, $fn=56);
        translate([0, 0, flange_h + bw])
          cylinder(h=flange_h, r=pitch_r + 2.2, $fn=56);
        // 齿圈芯体
        translate([0, 0, flange_h - 0.1])
          cylinder(h=bw + 0.2, r=pitch_r, $fn=56);
        // 顶丝锁紧轴毂
        translate([0, 0, flange_h * 2 + bw - 0.2])
          cylinder(h=hh + 0.2, d=max(bore_d + 6, hub_d), $fn=44);
      }
      // 圆周齿槽切口
      for (i = [0 : nt - 1])
        rotate([0, 0, i * 360 / nt])
          translate([pitch_r + 0.2, 0, flange_h + bw / 2])
            cylinder(h=bw + 0.1, r=0.95, center=true, $fn=14);
      // 中心轴通孔与横向 M3 顶丝孔
      translate([0, 0, -1])
        cylinder(h=total_h + 2, d=bore_d, $fn=32);
      translate([0, 0, flange_h * 2 + bw + hh * 0.5])
        rotate([0, 90, 0])
          cylinder(h=hub_d + 6, d=3.0, $fn=20);
    }
}
`
  ),

  s3dPart(
    's3d_c_channel_clamp.scad',
    '重型 C 字桌面夹钳架',
    'bracket_cad',
    'struct',
    'bracket',
    '46×58×20 mm',
    'Sand3D CAD 工装夹具 C 字型桌面/台沿加厚夹持背架，含腹板加强圆角、顶压螺杆螺纹孔与背板拓展安装孔',
    `// Sand3D 重型 C 字形台面工装夹具背架 (Apache-2.0)
use <lib/sand3d_primitives.scad>

module s3d_c_channel_clamp(throat_d=28, jaw_gap=32, arm_t=11, width=20, screw_d=6.2) {
  td = max(16, throat_d);
  jg = max(16, jaw_gap);
  at = max(8, arm_t);
  w = max(12, width);
  ow = td + at;
  oh = jg + at * 2;
  difference() {
    linear_extrude(height=w, center=true, convexity=6)
      difference() {
        s3d_rounded_rect_2d(ow, oh, 5);
        translate([at / 2 + 2, 0])
          s3d_rounded_rect_2d(td + 4, jg, 3.5);
      }
    // 下颚夹紧丝杆通孔
    translate([ow / 2 - td * 0.42, -oh / 2 + at / 2, 0])
      rotate([90, 0, 0])
        cylinder(h=at + 6, d=screw_d, center=true, $fn=28);
    // 背脊拓展 M4 安装通孔
    for (sy = [-jg * 0.25, jg * 0.25])
      translate([-ow / 2 + at / 2, sy, 0])
        rotate([0, 90, 0])
          cylinder(h=at + 6, d=4.2, center=true, $fn=22);
  }
}
`
  ),

  s3dPart(
    's3d_swivel_caster_yoke.scad',
    '偏心万向脚轮前叉架',
    'bracket_cad',
    'drive',
    'bracket',
    '44×38×42 mm',
    'Sand3D 移动底盘偏置随动万向轮双臂前叉支架，含四孔回转顶板、后掠偏心双叉臂与横穿轮轴孔',
    `// Sand3D 偏心随动万向轮双叉臂支架 (Apache-2.0)
use <lib/sand3d_primitives.scad>

module s3d_swivel_caster_yoke(plate_w=42, fork_gap=18, drop_h=34, offset_x=11, axle_d=5.2) {
  pw = max(32, plate_w);
  fg = max(12, fork_gap);
  dh = max(24, drop_h);
  ox = max(4, offset_x);
  arm_t = 4.2;
  total_h = dh + 6;
  translate([0, 0, -total_h / 2])
    difference() {
      union() {
        // 顶部四孔安装旋转法兰板
        translate([0, 0, dh + 3])
          linear_extrude(height=5, center=true)
            s3d_rounded_rect_2d(pw, pw * 0.86, 5);
        // 双侧偏心后掠前叉耳板
        for (sy = [-1, 1])
          translate([0, sy * (fg / 2 + arm_t / 2), 0])
            hull() {
              translate([-4, 0, dh + 1])
                cube([18, arm_t, 3], center=true);
              translate([ox, 0, 8])
                rotate([90, 0, 0])
                  cylinder(h=arm_t, d=15, center=true, $fn=28);
            }
      }
      // 轮轴横穿孔
      translate([ox, 0, 8])
        rotate([90, 0, 0])
          cylinder(h=fg + arm_t * 4, d=axle_d, center=true, $fn=24);
      // 顶板 4×M4 固定孔与中心立轴孔
      translate([0, 0, dh + 3]) {
        cylinder(h=12, d=6.2, center=true, $fn=24);
        for (sx = [-1, 1], sy = [-1, 1])
          translate([sx * pw * 0.34, sy * pw * 0.28, 0])
            cylinder(h=12, d=4.2, center=true, $fn=20);
      }
    }
}
`
  ),

  s3dPart(
    's3d_oldham_coupling_disc.scad',
    '十字滑块联轴器中盘',
    'mechanism',
    'drive',
    'gear',
    'Ø32×13 mm',
    'Sand3D Oldham 十字滑块挠性联轴器中心浮动滑盘，上下端面正交 90° 精密导向凸榫自动补偿两轴径向偏差',
    `// Sand3D Oldham 正交双凸榫十字滑块联轴器中盘 (Apache-2.0)
module s3d_oldham_coupling_disc(disc_d=32, body_h=7, tenon_w=7.5, tenon_h=3.0, bore_d=8.5) {
  dd = max(20, disc_d);
  bh = max(4, body_h);
  tw = min(dd * 0.32, max(4, tenon_w));
  th = max(2, tenon_h);
  difference() {
    union() {
      cylinder(h=bh, d=dd, center=true, $fn=64);
      intersection() {
        cylinder(h=bh + th * 2 + 1, d=dd, center=true, $fn=64);
        union() {
          translate([0, 0, (bh + th) / 2 - 0.1])
            cube([dd + 2, tw, th + 0.2], center=true);
          translate([0, 0, -(bh + th) / 2 + 0.1])
            cube([tw, dd + 2, th + 0.2], center=true);
        }
      }
    }
    cylinder(h=bh + th * 2 + 4, d=bore_d, center=true, $fn=36);
  }
}
`
  ),

  s3dPart(
    's3d_flexure_hinge_stage.scad',
    '柔性铰链微位移平台',
    'mechanism',
    'actuator',
    'plate',
    '52×44×10 mm',
    'Sand3D 平行四杆圆弧切口一体化柔性铰链（Compliant Mechanism）纳米/微米无间隙弹性导向微动台',
    `// Sand3D 一体式双平行梁圆弧切口柔性铰链微动平台 (Apache-2.0)
use <lib/sand3d_primitives.scad>

module s3d_flexure_hinge_stage(w=52, d=44, h=10, web_t=1.2, notch_r=2.6) {
  bw = max(40, w);
  bd = max(34, d);
  hh = max(5, h);
  wt = min(2.4, max(0.8, web_t));
  nr = min(4.0, max(1.6, notch_r));
  beam_t = wt + nr * 2;
  difference() {
    linear_extrude(height=hh, center=true, convexity=8)
      s3d_rounded_rect_2d(bw, bd, 4);
    // 内部三窗口镂空形成上下两根平行导向柔顺梁与中央动平台
    translate([0, 0, 0])
      cube([bw * 0.44, bd - beam_t * 2 - 10, hh + 2], center=true);
    for (sx = [-1, 1])
      translate([sx * bw * 0.3, 0, 0])
        cube([bw * 0.12, bd - beam_t * 2 - 4, hh + 2], center=true);
    // 四处双侧半圆柔性铰链缩颈缺口
    for (sy = [-1, 1], sx = [-bw * 0.24, bw * 0.24]) {
      y_beam = sy * (bd / 2 - beam_t / 2 - 2);
      for (side = [-1, 1])
        translate([sx, y_beam + side * (wt / 2 + nr), 0])
          cylinder(h=hh + 2, r=nr, center=true, $fn=24);
    }
    // 边框固定孔与中央动子台面螺孔
    for (sx = [-1, 1])
      translate([sx * (bw * 0.42), 0, 0])
        cylinder(h=hh + 2, d=3.2, center=true, $fn=20);
    cylinder(h=hh + 2, d=3.2, center=true, $fn=20);
  }
}
`
  ),

  s3dPart(
    's3d_ribbed_planter_pot.scad',
    '螺旋棱纹自滤水花盆',
    'daily_design',
    'enclosure',
    'rounded-box',
    'Ø58×48 mm',
    'Sand3D 日常器物扭转星棱波纹多肉花盆/收纳笔筒，采用参数化扭转放样外表面并自带盆底滤水透气孔',
    `// Sand3D 螺旋星棱波纹桌面花盆与笔筒 (Apache-2.0)
use <lib/sand3d_primitives.scad>

module s3d_ribbed_planter_pot(top_d=58, bot_d=40, h=48, ribs=16, twist_deg=36, wall=2.8) {
  rt = max(20, top_d / 2);
  rb = min(rt, max(14, bot_d / 2));
  hh = max(24, h);
  nr = max(8, round(ribs));
  wl = min(rb * 0.25, max(1.8, wall));
  pts = nr * 4;
  steps = 10;
  outer_rings = [
    for (s = [0 : steps])
      let(
        t = s / steps,
        r_mid = rb + (rt - rb) * t,
        tw = twist_deg * t,
        z = -hh / 2 + t * hh
      )
      [for (i = [0 : pts - 1])
        let(
          ang = 360 * i / pts,
          rr = r_mid + 1.4 * cos(nr * ang)
        )
        [rr * cos(ang + tw), rr * sin(ang + tw), z]
      ]
  ];
  difference() {
    s3d_loft_rings(outer_rings);
    translate([0, 0, wl])
      cylinder(h=hh, r1=max(4, rb - wl), r2=max(6, rt - wl), center=true, $fn=48);
    // 盆底中央滤水孔
    translate([0, 0, -hh / 2])
      cylinder(h=wl * 4, d=7, center=true, $fn=24);
  }
}
`
  ),

  s3dPart(
    's3d_phone_desk_cradle.scad',
    '人体工学走线手机架',
    'daily_design',
    'struct',
    'bracket',
    '66×72×58 mm',
    'Sand3D 桌面一体折弯圆角手机/HMI 串口屏斜置支架，自带前挡防滑托唇与底部 Type-C 充电线穿线窗口',
    `// Sand3D 桌面斜置充电走线手机与触控屏支架 (Apache-2.0)
module s3d_phone_desk_cradle(width=66, base_d=72, back_h=58, thick=5.0, cable_slot_w=18) {
  w = max(44, width);
  bd = max(48, base_d);
  bh = max(40, back_h);
  t = max(3.6, thick);
  cw = min(w * 0.45, max(12, cable_slot_w));
  difference() {
    rotate([90, 0, 90])
      linear_extrude(height=w, center=true, convexity=8)
        offset(r=t / 2, $fn=24)
          union() {
            // 底部防倾支撑脚
            polygon([[-bd / 2 + 3, -bh / 2 + t / 2], [bd / 2 - 4, -bh / 2 + t / 2], [bd / 2 - 4, -bh / 2 + t * 0.7], [-bd / 2 + 3, -bh / 2 + t * 0.7]]);
            // 斜撑立柱 + 65° 靠背 + 前托勾唇
            polygon([[-bd * 0.12, -bh / 2 + t / 2], [-bd * 0.12 + 0.8, -bh / 2 + t / 2], [-bd * 0.34 + 0.8, bh / 2 - 4], [-bd * 0.34, bh / 2 - 4]]);
            polygon([[-bd * 0.12, -bh / 2 + t / 2], [bd * 0.28, -bh * 0.16], [bd * 0.28, -bh * 0.16 + 0.8], [-bd * 0.12, -bh / 2 + t / 2 + 0.8]]);
            polygon([[bd * 0.28, -bh * 0.16], [bd * 0.36, -bh * 0.02], [bd * 0.35, -bh * 0.02 + 0.6], [bd * 0.27, -bh * 0.16 + 0.6]]);
          }
    // 前托唇底部充电数据线穿线口
    translate([w * 0.0, bd * 0.28, -bh * 0.12])
      cube([cw, 24, 26], center=true);
  }
}
`
  ),

  s3dPart(
    's3d_hex_nut_trap_hole.scad',
    '侧向滑入防转螺母槽',
    'boolean_feature',
    'hole',
    'slot',
    'M3/M4 侧插槽 挖孔',
    'Sand3D 3D 打印结构件经典「侧插六角螺母防转暗槽 + 穿心螺杆孔」布尔差集模具，无需热熔螺母即可实现高强度盲接',
    `// Sand3D 侧向滑入式嵌入式六角螺母暗槽布尔挖孔模 (Apache-2.0)
module s3d_hex_nut_trap_hole(bolt_d=3.3, nut_flat=5.7, nut_h=2.7, side_len=14, shaft_h=22) {
  bd = max(2.0, bolt_d);
  nf = max(bd + 1.6, nut_flat);
  nh = max(1.6, nut_h);
  sl = max(nf, side_len);
  sh = max(8, shaft_h);
  nr = nf / sqrt(3);
  union() {
    cylinder(h=sh, d=bd, center=true, $fn=28);
    hull() {
      cylinder(h=nh, r=nr, center=true, $fn=6);
      translate([sl, 0, 0])
        cube([0.4, nf, nh], center=true);
    }
  }
}
`,
    { hole: true }
  ),

  s3dPart(
    's3d_keyway_bore_hole.scad',
    '带平键槽传动轴孔模',
    'boolean_feature',
    'hole',
    'hole-cylinder',
    'Ø10+3mm键槽 挖孔',
    'Sand3D DIN 6885 传动轮毂「圆轴内孔 + 矩形平键槽」一体式布尔差集挖孔工具，一键为任意齿轮或带轮开出防打滑键槽孔',
    `// Sand3D DIN 6885 带矩形平键槽传动轴孔布尔挖孔模 (Apache-2.0)
module s3d_keyway_bore_hole(bore_d=10.2, h=20, key_w=3.2, key_depth=1.6) {
  bd = max(4, bore_d);
  hh = max(4, h);
  kw = min(bd * 0.5, max(1.5, key_w));
  kd = max(0.8, key_depth);
  union() {
    cylinder(h=hh, d=bd, center=true, $fn=48);
    translate([bd / 2 + kd / 2 - 0.4, 0, 0])
      cube([kd + 0.8, kw, hh], center=true);
  }
}
`,
    { hole: true }
  ),

  s3dPart(
    's3d_hex_round_reducer.scad', '六角转圆异径套', 'profile_solid', 'struct', 'tube',
    '约 Ø42×24 mm', '六角外壁过渡至圆形端口，带锥形贯通孔，用于风道或软管转接。',
    `module s3d_hex_round_reducer(flat=36, top_dia=26, h=24, wall=2.4) {
  bottom = max(10, flat);
  top = max(8, top_dia);
  length = max(8, h);
  t = min(max(1, wall), min(bottom, top) / 4);
  difference() {
    hull() {
      cylinder(h=2, d=bottom / cos(30), $fn=6);
      translate([0, 0, length-2]) cylinder(h=2, d=top, $fn=48);
    }
    hull() {
      translate([0, 0, -0.1]) cylinder(h=2.1, d=(bottom-2*t) / cos(30), $fn=6);
      translate([0, 0, length-2]) cylinder(h=2.1, d=top-2*t, $fn=48);
    }
  }
}`,
    { local: true, defaultZ: 0 },
  ),
  s3dPart(
    's3d_eccentric_cam.scad', '偏心调节凸轮', 'drive_turned', 'drive', 'washer',
    'Ø32×9 mm', '轴孔偏离轮心，旋转可调整限位位置。适合轻载夹具和机械行程演示。',
    `module s3d_eccentric_cam(outer_d=32, bore_d=6.2, h=9, offset_x=5, chamfer=0.8) {
  d = max(12, outer_d);
  t = max(3, h);
  b = min(max(2, bore_d), d-6);
  c = min(max(0.2, chamfer), t/3, 1.5);
  limit = (d-b)/2-c-1;
  dx = min(limit, max(-limit, offset_x));
  difference() {
    rotate_extrude($fn=64)
      polygon([[0,0], [d/2-c,0], [d/2,c], [d/2,t-c], [d/2-c,t], [0,t]]);
    translate([dx, 0, -0.1]) cylinder(h=t+0.2, d=b, $fn=40);
  }
}`,
    { local: true, defaultZ: 0 },
  ),
  s3dPart(
    's3d_pcb_corner_saddle.scad', '电路板转角托座', 'bracket_cad', 'struct', 'bracket',
    '30×30×8 mm', '两侧挡边定位板角，安装孔在两条支臂上。四角分开放置即可适配不同板宽。',
    `module s3d_pcb_corner_saddle(leg=30, arm_t=10, base_t=3, lip_h=5, hole_d=3.2) {
  l = max(18, leg);
  arm = min(l*0.55, max(7, arm_t));
  base = max(2, base_t);
  lip = max(2, lip_h);
  hole = min(arm-4, max(2, hole_d));
  translate([-l/2, -l/2, 0]) difference() {
    union() {
      cube([l, arm, base]);
      cube([arm, l, base]);
      cube([l, 2, base+lip]);
      cube([2, l, base+lip]);
    }
    for (p = [[l-arm/2, (arm+2)/2], [(arm+2)/2, l-arm/2]])
      translate([p.x, p.y, -0.1]) cylinder(h=base+0.2, d=hole, $fn=32);
  }
}`,
    { local: true, defaultZ: 0 },
  ),
  s3dPart(
    's3d_v_groove_fixture.scad', '圆杆 V 槽定位块', 'mechanism', 'struct', 'bracket',
    '42×34×16 mm', '90° 贯通 V 槽对中圆棒，两侧通孔固定到夹具底板。',
    `module s3d_v_groove_fixture(w=42, d=34, h=16, groove_h=8, bolt_d=4.2) {
  width = max(24, w);
  depth = max(18, d);
  height = max(8, h);
  bolt = min(max(2, bolt_d), width/6);
  groove = min(max(2, groove_h), height-3, width/2-bolt-4);
  difference() {
    translate([-width/2, -depth/2, 0]) cube([width, depth, height]);
    translate([0, 0, height+2]) rotate([0, 45, 0])
      cube([sqrt(2)*(groove+2), depth+0.2, sqrt(2)*(groove+2)], center=true);
    for (side = [-1, 1])
      translate([side*(width/2-bolt/2-2), 0, -0.1]) cylinder(h=height+0.2, d=bolt, $fn=36);
  }
}`,
    { local: true, defaultZ: 0 },
  ),
  s3dPart(
    's3d_label_card_stand.scad', '斜槽标签卡座', 'daily_design', 'struct', 'plate',
    '54×26×13 mm', '后仰插槽适合桌面零件标签、标尺卡片或薄亚克力标牌。',
    `module s3d_label_card_stand(w=54, d=26, h=13, slot_w=2.2, groove_h=7, angle=15) {
  width = max(18, w);
  depth = max(14, d);
  height = max(6, h);
  slot = min(depth/4, max(0.8, slot_w));
  tilt = min(25, max(0, angle));
  groove = min(height-3, (depth/2-slot)/max(0.01, tan(tilt)), max(2, groove_h));
  difference() {
    hull() for (x = [-1,1], y = [-1,1])
      translate([x*(width/2-2), y*(depth/2-2), 0]) cylinder(r=2, h=height, $fn=24);
    translate([-width/2-0.1, 0, height-groove]) rotate([-tilt,0,0])
      translate([0, -slot/2, 0]) cube([width+0.2, slot, groove*2]);
  }
}`,
    { local: true, defaultZ: 0 },
  ),
  s3dPart(
    's3d_teardrop_bore_hole.scad', '水平水滴形自支撑孔模', 'boolean_feature', 'hole', 'hole-cylinder',
    'Ø8×24 mm 挖孔', '沿 Y 轴开孔，孔顶用与圆弧相切的 45° 斜面收尖，减少横向孔顶部的支撑需求。',
    `module s3d_teardrop_bore_hole(bore_d=8, l=24) {
  r = max(1.5, bore_d/2);
  rotate([90,0,0]) linear_extrude(height=max(3,l), center=true)
    hull() {
      circle(r=r, $fn=64);
      polygon([[-r/sqrt(2), r/sqrt(2)], [r/sqrt(2), r/sqrt(2)], [0, r*sqrt(2)]]);
    }
}`,
    { local: true, hole: true },
  ),
];


