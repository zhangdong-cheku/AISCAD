// ============================================================
// DN25 平焊法兰 · 可调尺寸参数（单位：mm）
// 工程基准：GB/T 9119-2010 PL DN25-PN16 RF 模板协同建模
// 坐标锚点：主体底面平贴 Z=0，XY 中心位于 [0,0]，沿 +Z 向上生长
// ============================================================
$fn = 72;

/* ---------------- 参数定义（可调尺寸变量）---------------- */
outer_d  = 115.0;   // DN25 PN16 外法兰外径，mm
bolt_pcd = 85.0;    // 螺栓孔中心圆直径，mm
pipe_bore= 34.5;    // 管体内通孔直径，mm
flange_t = 16.0;    // 法 flange 盘厚，mm
rf_d     = 64.0;    // RF 密封突面外径，mm
bolt_d    = 14.0;    // 螺栓通孔直径，mm
bolt_n    = 4;      // 螺栓孔数量
rf_h      = 2.0;    // RF 密封突面高，mm
eps       = 0.05;   // 防共面减料过深余量，mm
ov        = 0.2;    // 并联结构最小重叠量，mm
eff_rf    = min(bolt_pcd - bolt_d - 2, max(pipe_bore + 8, rf_d)); // 有效 RF 外径参考值

/* ---------------- 主模块封装 ---------------- */
module ind_flange_dn25_pn16() {
  // ---------- union()：主体法兰 + RF 密封突面（保证水密连通，RF 与法兰重叠 ov）----------
  union() {
    // 法 flange 盘：底面 Z=0，顶部 Z=flange_t，XY 中心 [0,0]
    translate([0, 0, flange_t / 2])
      cylinder(h = flange_t, d = outer_d);

    // RF 密封突面：向上延伸并重叠法兰内部，确保单一连通实体
    translate([0, 0, flange_t - rf_h + ov])
      cylinder(h = rf_h + ov, d = eff_rf);
  }

  // ---------- difference()：全部通孔/槽均超出表面 eps，防止零厚度共面残膜 ----------
  difference() {
    // 管体内通孔：从 Z=-eps 向下贯穿法兰并超出顶面，总切深 flange_t + 1 mm
    translate([0, 0, -eps])
      cylinder(h = flange_t + 1.0, d = pipe_bore);

    // 跨轴线对称布置的 4 个螺栓孔：中心圆距 bolt_pcd，深度穿透法兰并超出顶面
    start_a = 360.0 / bolt_n;
    for (i = [0 : bolt_n - 1]) {
      rotate([0, 0, start_a + i * 360.0 / bolt_n])
        translate([bolt_pcd / 2.0, 0, -eps])
          cylinder(h = flange_t + 1.0, d = bolt_d);
    }
  }
}

/* ---------------- 脚本末尾调用主模块，渲染完整 3D 实体 ---------------- */
ind_flange_dn25_pn16();
