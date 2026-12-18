import React from 'react';
import { BookOpen, Plus, X } from 'lucide-react';

interface OpenScadCheatSheetModalProps {
  open: boolean;
  onClose: () => void;
  onInsertSnippet: (snippet: string) => void;
}

const SECTIONS: Array<{
  title: string;
  items: Array<{ label: string; code: string; desc: string }>;
}> = [
  {
    title: '3D 基本体 (3D Primitives)',
    items: [
      { label: 'cube', code: 'cube([30, 20, 12], center = true);', desc: '长方体' },
      { label: 'sphere', code: 'sphere(r = 12, $fn = 48);', desc: '球体' },
      { label: 'cylinder', code: 'cylinder(h = 20, r = 8, center = true, $fn = 48);', desc: '圆柱 / 圆台 (r1, r2)' },
      { label: 'polyhedron', code: 'polyhedron(points=[[0,0,0],[10,0,0],[5,10,0],[5,5,10]], faces=[[0,1,2],[0,1,3],[1,2,3],[2,0,3]]);', desc: '多面体' },
    ],
  },
  {
    title: '2D 与拉伸 (2D & Extrude)',
    items: [
      { label: 'circle / square', code: 'linear_extrude(height = 10) offset(r = 2) square([30, 20], center = true);', desc: '圆角矩形拉伸' },
      { label: 'linear_extrude', code: 'linear_extrude(height = 20, twist = 90, slices = 40) square([12, 6], center = true);', desc: '线性扭转拉伸' },
      { label: 'rotate_extrude', code: 'rotate_extrude($fn = 64) translate([16, 0, 0]) circle(r = 4, $fn = 32);', desc: '旋转成型（圆环）' },
      { label: 'text', code: 'linear_extrude(2) text("OpenSCAD", size = 10, halign = "center");', desc: '3D 文字' },
      { label: 'projection', code: 'projection(cut = false) cube([20, 15, 10]);', desc: '3D 投影为 2D (导出 SVG/DXF)' },
    ],
  },
  {
    title: '布尔运算 (CSG Boolean)',
    items: [
      { label: 'union', code: 'union() {\n  cube([20, 20, 10], center = true);\n  translate([0, 0, 8]) cylinder(h = 10, r = 6, center = true);\n}', desc: '并集' },
      { label: 'difference', code: 'difference() {\n  cube([30, 20, 12], center = true);\n  cylinder(h = 20, r = 4, center = true, $fn = 40);\n}', desc: '差集（打孔/切除）' },
      { label: 'intersection', code: 'intersection() {\n  cube([20, 20, 20], center = true);\n  sphere(r = 13, $fn = 48);\n}', desc: '交集' },
      { label: 'hull', code: 'hull() {\n  translate([-15, 0, 0]) cylinder(h = 6, r = 6, $fn = 32);\n  translate([15, 0, 0]) cylinder(h = 6, r = 6, $fn = 32);\n}', desc: '凸包连接' },
      { label: 'minkowski', code: 'minkowski() {\n  cube([24, 16, 8], center = true);\n  sphere(r = 2, $fn = 24);\n}', desc: '闵可夫斯基圆角' },
    ],
  },
  {
    title: '变换与流程 (Transforms & Flow)',
    items: [
      { label: 'translate / rotate', code: 'translate([10, 0, 5]) rotate([0, 0, 45]) cube([10, 10, 10], center = true);', desc: '平移与旋转' },
      { label: 'mirror / scale', code: 'mirror([1, 0, 0]) scale([1, 1.5, 1]) cube([10, 10, 10]);', desc: '镜像与缩放' },
      { label: 'for 极轴阵列', code: 'for (a = [0 : 60 : 300])\n  rotate([0, 0, a]) translate([20, 0, 0]) cylinder(h = 8, r = 3, $fn = 24);', desc: '循环阵列' },
      { label: 'Customizer 参数', code: '/* [尺寸参数] */\nwidth = 40; // [10:1:120]\ndepth = 24; // [10:1:100]\nheight = 12; // [4:1:60]\n', desc: '生成右侧可调滑块' },
      { label: 'BOSL2 / MCAD 库', code: 'include <BOSL2/std.scad>\ncuboid([40, 24, 12], rounding = 2, $fn = 32);', desc: '调用内置 BOSL2 工程库' },
    ],
  },
];

export const OpenScadCheatSheetModal: React.FC<OpenScadCheatSheetModalProps> = ({
  open,
  onClose,
  onInsertSnippet,
}) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/45 p-4" role="dialog" aria-label="OpenSCAD 语法速查表">
      <div className="w-full max-w-4xl max-h-[85vh] rounded-lg border border-scad-border bg-white shadow-2xl flex flex-col overflow-hidden text-scad-ink">
        <div className="px-4 py-2.5 bg-scad-chrome border-b border-scad-border flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold text-sm">
            <BookOpen className="w-4 h-4 text-amber-700" />
            OpenSCAD 语法与快捷键速查表（点击片段可直接插入编辑器）
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-black/10 text-scad-muted hover:text-scad-ink"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          {SECTIONS.map((sec) => (
            <div key={sec.title} className="rounded border border-scad-border bg-scad-panel-alt p-3 space-y-2">
              <h3 className="font-bold text-amber-800 border-b border-scad-border pb-1">{sec.title}</h3>
              <div className="space-y-1.5">
                {sec.items.map((item) => (
                  <div key={item.label} className="rounded border border-scad-border bg-white p-2 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-scad-ink">
                        {item.label} <span className="font-normal text-scad-muted">· {item.desc}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          onInsertSnippet(item.code);
                          onClose();
                        }}
                        className="px-1.5 py-0.5 rounded bg-amber-100 hover:bg-amber-200 text-amber-900 font-semibold inline-flex items-center gap-0.5 text-[10.5px]"
                      >
                        <Plus className="w-3 h-3" /> 插入
                      </button>
                    </div>
                    <pre className="font-mono text-[10.5px] text-slate-700 whitespace-pre-wrap break-all bg-slate-50 rounded p-1.5">
                      {item.code}
                    </pre>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="px-4 py-2 bg-scad-chrome border-t border-scad-border text-[11px] text-scad-muted flex flex-wrap items-center gap-x-4 gap-y-1">
          <span><b>F5</b> 快速预览</span>
          <span><b>F6</b> 精确渲染</span>
          <span><b>Ctrl+S</b> 保存 .scadz</span>
          <span><b>Ctrl+O</b> 打开 .scadz/.scad</span>
          <span><b>Ctrl+1</b> 显示边线</span>
          <span><b>Ctrl+2</b> 线框模式</span>
          <span><b>Ctrl+3</b> 坐标轴</span>
          <span><b>Ctrl+4/5</b> 正交/透视</span>
          <span><b>$fn / $fa / $fs / $t</b> 特殊变量</span>
        </div>
      </div>
    </div>
  );
};
