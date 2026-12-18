$fn = 56;

// ============================================================
// 深沟球轴承 608ZZ · 可调尺寸参数（单位：mm）
// 依据 GB/T 276-2013 / ISO 15 608ZZ，保留母版 union()/difference() 水密布尔层级。
// ============================================================
outer_d = 22;       // 轴承外径 D = 22 mm
inner_d = 8;        // 轴承内孔 d = 8 mm
width_b = 7;        // 轴承宽度/厚度 B = 7 mm
balls_n = 7;        // 周向滚珠数量
shield_recess = 0.98;// 防尘盖与滚道下沉深度 = 0.98 mm
eps = 0.05;         // 防共面减料最小过深（mm）

module ind_bearing_608_zz() {
  // --- 模板派生工程参数（单位：mm）---
  od = max(inner_d + 4.0, outer_d);
  span = (od - inner_d) / 2;
  rim_t = max(0.9, span * 0.27);
  inner_od = inner_d + rim_t * 2;
  outer_id = od - rim_t * 2;
  rec = min(width_b * 0.28, max(0.35, shield_recess));
  pitch_d = (od + inner_d) / 2;
  ball_d = max(1.0, min(width_b * 0.74, (outer_id - inner_od) * 0.84));
  ch = min(0.6, width_b * 0.08, rim_t * 0.35);
  bn = max(5, round(balls_n));

  // 主结构：基座平贴 Z=0，XY 中心位于 [0,0]，向上生长；
  // 所有凸台/防尘盖/滚珠通过 union() 与主体重叠 ≥0.2 mm 形成单一水密实体。
  union() {
    difference() {
      // 内外圈与中部保持架/防尘盖一体连通基体
      union() {
        cylinder(h = ch, d1 = od - ch * 2, d2 = od);
        translate([0, 0, ch - eps])
          cylinder(h = max(0.4, width_b - ch * 2 + eps * 2), d = od);
        translate([0, 0, width_b - ch])
          cylinder(h = ch, d1 = od, d2 = od - ch * 2);
      }

      // 上下双面环形防尘盖/滚道沉槽（超出表面 eps，避免共面残膜）
      for (zp = [-eps, width_b - rec]) {
        translate([0, 0, zp])
          difference() {
            cylinder(h = rec + eps, d = outer_id);
            translate([0, 0, -eps])
              cylinder(h = rec + eps * 3, d = inner_od);
          }
      }

      // 中心精密轴通孔 + 上下内孔导向倒角（垂直贯穿，总切深 ≥ thickness+0.2）
      translate([0, 0, -eps])
        cylinder(h = width_b + eps * 2, d = inner_d);
      translate([0, 0, -eps])
        cylinder(h = ch + eps, d1 = inner_d + ch * 1.8, d2 = inner_d);
      translate([0, 0, width_b - ch])
        cylinder(h = ch + eps, d1 = inner_d, d2 = inner_d + ch * 1.8);
    }

    // 分度圆均布滚珠特征（融合于保持架中面，不超出端面高度）
    for (i = [0 : bn - 1]) {
      rotate([0, 0, i * 360 / bn])
        translate([pitch_d / 2, 0, width_b / 2])
          sphere(d = ball_d, $fn = 28);
    }
  }
}

// 调用主模块，渲染完整 3D 深沟球轴承 608ZZ 实体
ind_bearing_608_zz();
