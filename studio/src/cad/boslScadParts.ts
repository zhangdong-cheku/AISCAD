
import type { ScadPartFile } from './scadLibrary';

function preset(file: string, label: string, category: ScadPartFile['category'], icon: ScadPartFile['icon'],
  library: string, parameters: string, body: string, summary: string, options: Partial<ScadPartFile> = {}): ScadPartFile {
  return {
    file: file + '.scad', label, category, icon, summary, libraryPack: 'mcad_bosl', ...options,
    source: `include <BOSL2/std.scad>
include <BOSL2/${library}.scad>
module ${file}(${parameters}) {
  ${body}
}
`,
  };
}

export const BOSL_SCAD_PARTS = [
  preset('bosl_ring_gear', '内齿圈', 'drive', 'gear', 'gears', 'm=1.5, teeth=40, h=8, outer=72, backlash=0.1',
    'ring_gear(mod=m, teeth=round(teeth), thickness=h, od=outer, backlash=backlash, anchor=CENTER);',
    'BOSL2 内齿圈，适合行星齿轮机构'),
  preset('bosl_herringbone', '人字齿轮', 'drive', 'gear', 'gears', 'm=1.5, teeth=24, h=10, bore=6, helix=20',
    'spur_gear(mod=m, teeth=round(teeth), thickness=h, shaft_diam=bore, helical=helix, herringbone=true, anchor=CENTER);',
    'BOSL2 双斜齿轮，可调螺旋角、模数和轴孔'),
  preset('bosl_bevel', '锥齿轮', 'drive', 'gear', 'gears', 'm=1.5, teeth=20, mate=20, face=6, bore=5, angle=90',
    'bevel_gear(mod=m, teeth=round(teeth), mate_teeth=round(mate), shaft_angle=angle, face_width=face, shaft_diam=bore, anchor=CENTER);',
    'BOSL2 交轴传动锥齿轮，可指定配对齿数及轴交角'),
  preset('bosl_socket_screw', '内六角螺钉', 'hardware', 'fastener', 'screws', 'spec="M4", h=16',
    'screw(spec, head="socket", drive="hex", length=h, anchor=CENTER);',
    'BOSL2 公制带螺纹螺钉，输入规格及长度'),
  preset('bosl_threaded_nut', '带螺纹六角螺母', 'hardware', 'fastener', 'screws', 'spec="M4"',
    'nut(spec, shape="hex", anchor=CENTER);', 'BOSL2 公制螺母，带内螺纹'),
  preset('bosl_threaded_rod', '螺纹杆', 'drive', 'gear', 'threading', 'd=8, h=30, pitch=1.25, starts=1',
    'threaded_rod(d=d, l=h, pitch=pitch, starts=round(starts), anchor=CENTER);',
    'BOSL2 可调杆径、螺距和线数的螺纹杆'),
  preset('bosl_linear_bearing', '直线轴承', 'hardware', 'bearing', 'linear_bearings', 'outer=15, bore=8, h=24',
    'linear_bearing(od=outer, id=bore, l=h, anchor=CENTER);', 'BOSL2 直线轴承装配模型'),
  preset('bosl_screw_hole', '内六角螺钉通孔', 'hole', 'fastener', 'screws', 'spec="M4", h=12',
    'screw_hole(spec, head="socket", length=h, tolerance="medium", anchor=CENTER);',
    'BOSL2 标准螺钉孔位和柱头空间', { hole: true }),
  preset('bosl_worm', '渐开线蜗杆', 'drive', 'gear', 'gears', 'm=1.5, d=18, h=26, starts=1',
    'worm(mod=m, d=d, l=h, starts=round(starts), anchor=CENTER);',
    'BOSL2 自锁减速蜗杆，可调模数、分度圆直径、长度与头数'),
  preset('bosl_crown_gear', '端面冠齿轮', 'drive', 'gear', 'gears', 'm=1.5, teeth=24, backing=3, face=5',
    'crown_gear(mod=m, teeth=round(teeth), backing=backing, face_width=face, anchor=CENTER);',
    'BOSL2 直角转向端面冠齿轮，可直接与标准直齿轮正交啮合'),
  preset('bosl_countersunk_screw', '平头沉头螺钉', 'hardware', 'fastener', 'screws', 'spec="M4", h=16',
    'screw(spec, head="flat", drive="hex", length=h, anchor=CENTER);',
    'BOSL2 ISO 10642 沉头内六角带外螺纹螺钉'),
  preset('bosl_trapezoidal_rod', 'T型梯形丝杠', 'drive', 'gear', 'threading', 'd=8, h=36, pitch=2, starts=2',
    'trapezoidal_threaded_rod(d=d, l=h, pitch=pitch, starts=round(starts), anchor=CENTER);',
    'BOSL2 T8 标准梯形传动丝杠，支持多线导程调节'),
  preset('bosl_trapezoidal_nut', '梯形丝杠六角螺母', 'hardware', 'fastener', 'threading', 'flat=14, d=8, h=12, pitch=2, starts=2',
    'trapezoidal_threaded_nut(nutwidth=flat, id=d, h=h, pitch=pitch, starts=round(starts), anchor=CENTER);',
    'BOSL2 与 T 型梯形丝杠配套的内螺纹传动螺母'),
  preset('bosl_flanged_bearing', '带法兰深沟球轴承', 'hardware', 'bearing', 'ball_bearings', 'bore=5, outer=11, h=5, flange_d=12.5, flange_h=1',
    'union() { ball_bearing(id=bore, od=outer, width=h, shield=true, flange=false, anchor=CENTER); translate([0, 0, -h/2 + flange_h/2]) tube(id=max(bore + 0.6, outer - 1.2), od=max(outer + 0.6, flange_d), h=flange_h, anchor=CENTER); }',
    'BOSL2 F685 / F608 带外挡边法兰球轴承水密装配模型'),
  preset('bosl_dovetail_tenon', 'BOSL2 燕尾榫块', 'struct', 'bracket', 'joiners', 'w=16, h=7, len=26, angle=30',
    'dovetail("male", w=w, h=h, slide=len, angle=angle, anchor=CENTER);',
    'BOSL2 模块化分体打印免螺丝拼装燕尾公榫'),
];

