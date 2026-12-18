// ============================================================
// 10mm 石英比色皿 · 参数化科研光学器件 (OpenSCAD)
// 单位: mm | 依据 GB/T 26791 / ISO 标准比色皿 L=10mm
// 修复说明：显式定义 outer_d 并消除循环内 undefined 变量，保证编译通过。
// ============================================================
$fn = 36;

/* ---------------- 参数定义（顶部可调尺寸变量）---------------- */
path_len      = 10.0;   // 光学光程 L [mm]
outer_w       = 12.5;   // 外表面宽 W [mm]
cell_h        = 45.0;   // 总高度 H [mm]
win_t         = 1.25;   // 双面透光石英窗厚度 [mm]
side_t        = 1.25;   // 左右磨砂夹持侧壁厚 [mm]
base_t        = 1.5;    // 池底熔融厚度 [mm]
eps           = 0.05;   // 防共面减料安全余量 [mm]
ov            = 0.2;    // 并联结构最小重叠保证 [mm]
outer_d       = path_len + win_t * 2; // 光程方向外轮廓宽度 [mm]（显式定义，消除编译错误）
inner_w       = max(1.8, outer_w - side_t * 2); // 内部腔体参考宽度 [mm]

/* ---------------- 主模块：封装完整水密比色皿实体 ---------------- */
module res_cuvette_cell_10mm() {
  difference() {
    // 熔融一体矩形石英池外壁（Z=0 平贴基准，XY 中心为 [0,0]，向上 +Z）
    linear_extrude(height = cell_h)
      offset(r = 0.4)
        square([outer_w - 0.8, outer_d - 0.8], center = true);

    // 顶部敞口精密样品液腔（保留底厚 base_t，前后窗壁厚精确等于 win_t）
    translate([0, 0, base_t])
      linear_extrude(height = cell_h - base_t + 1.0)
        offset(r = 0.25)
          square([max(1.8, inner_w - 0.5), max(0.6, path_len - 0.5)], center = true);

    // 左右非通光面防滑磨砂标识竖纹（通过 difference 形成过表面通道）
    for (sx = [-1, 1], iz = [0 : 4]) {
      translate([sx * (outer_w / 2 - 0.12), 0, cell_h - 14 + iz * 2.4])
        cube([0.4, max(3, outer_d * 0.62), 0.9], center = true);
    }
  }
}

/* ---------------- 调用主模块渲染完整 3D 实体 ---------------- */
res_cuvette_cell_10mm();
