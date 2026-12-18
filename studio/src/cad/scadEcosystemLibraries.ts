/**
 * Comprehensive analysis and mechanical engineering knowledge index of the OpenSCAD library ecosystem.
 * Covers workspace-bundled libraries (BOSL2, MCAD, native lib/*) and major community standard libraries
 * so AI code generation can retrieve authoritative module conventions, mathematical formulas, and safe primitives.
 */

export interface OpenScadLibraryModuleEntry {
  moduleName: string;
  filePath: string;
  signature: string;
  purpose: string;
  purePrimitiveFallback: string;
}

export interface OpenScadEcosystemLibraryAnalysis {
  id: string;
  name: string;
  versionOrScope: string;
  bundledInWorkspace: boolean;
  includeSyntax: string;
  license: string;
  domains: Array<'common' | 'daily' | 'industrial' | 'agriculture' | 'research'>;
  keywords: string[];
  summary: string;
  mechanicalKnowledge: string;
  pitfallsAndRules: string[];
  keyModules: OpenScadLibraryModuleEntry[];
}

export const OPENSCAD_ECOSYSTEM_LIBRARIES: OpenScadEcosystemLibraryAnalysis[] = [
  {
    id: 'bosl2_core_attachments',
    name: 'BOSL2 核心几何与锚点装配系统 (std / shapes3d / attachments / rounding)',
    versionOrScope: 'BOSL2 v2.0 (内置于 runtime/OpenSCAD/libraries/BOSL2)',
    bundledInWorkspace: true,
    includeSyntax: 'include <BOSL2/std.scad>',
    license: 'BSD-2-Clause',
    domains: ['common', 'daily', 'industrial', 'agriculture', 'research'],
    keywords: ['bosl2', 'cuboid', 'cyl', 'tube', 'prismoid', 'anchor', 'attach', 'rounding', 'chamfer', '倒角', '圆角', '锚点'],
    summary: 'OpenSCAD 最强大的现代参数化几何库，提供带 rounding/chamfer 的 cuboid/cyl/tube/prismoid 以及 ATTACH 相对面锚点对齐系统。',
    mechanicalKnowledge:
      'BOSL2 中 cuboid([x,y,z], rounding=r, edges=...) 与 cyl(h=..., d=..., chamfer=c) 可直接生成水密边倒角/圆角；若生成纯内置无依赖代码，水平圆角一律用 linear_extrude(height=h) offset(r=r) square([w-2*r, d-2*r], center=true)，轴向倒角用两段圆锥台 cylinder(d1=..., d2=...) union 拼接。',
    pitfallsAndRules: [
      '使用任何 BOSL2 子库前必须在顶层脚本第一行写 include <BOSL2/std.scad>（不可用 use，否则缺动态特殊变量 $anchor/$spin/$orient）。',
      'rounding 半径不可超过最短边长的一半（r < min(w,d,h)/2 - 0.05），否则会触发 BOSL2 断言中止编译。',
    ],
    keyModules: [
      {
        moduleName: 'cuboid',
        filePath: 'BOSL2/shapes3d.scad',
        signature: 'cuboid([w, d, h], rounding=0, chamfer=0, anchor=CENTER)',
        purpose: '支持任意边圆角或倒角的参数化长方体',
        purePrimitiveFallback: 'linear_extrude(height=h) offset(r=r) square([w-2*r, d-2*r], center=true)',
      },
      {
        moduleName: 'cyl / tube',
        filePath: 'BOSL2/shapes3d.scad',
        signature: 'tube(h=20, od=24, id=16, ichamfer=0.5, ochamfer=0.5)',
        purpose: '带内外口倒角的精密轴套与空心圆筒',
        purePrimitiveFallback: 'difference() { cylinder(h=h, d=od); translate([0,0,-0.05]) cylinder(h=h+0.1, d=id); }',
      },
      {
        moduleName: 'offset_sweep',
        filePath: 'BOSL2/rounding.scad',
        signature: 'offset_sweep(path, height=h, bottom=os_chamfer(width=1), top=os_circle(r=2))',
        purpose: '任意 2D 轮廓拉伸并在上下端面自动生成圆角或倒角',
        purePrimitiveFallback: 'hull() 组合上下缩进 offset 截面拉伸片',
      },
    ],
  },
  {
    id: 'bosl2_gears',
    name: 'BOSL2 精密齿轮与传动库 (BOSL2/gears.scad)',
    versionOrScope: 'BOSL2 Gears (内置于 runtime/OpenSCAD/libraries/BOSL2/gears.scad)',
    bundledInWorkspace: true,
    includeSyntax: 'include <BOSL2/std.scad>\ninclude <BOSL2/gears.scad>',
    license: 'BSD-2-Clause',
    domains: ['industrial', 'agriculture', 'research'],
    keywords: ['齿轮', '直齿轮', '斜齿轮', '人字齿轮', '内齿圈', '锥齿轮', '冠齿轮', '蜗杆', '蜗轮', '齿条', 'spur_gear', 'ring_gear', 'bevel_gear', 'worm', 'rack'],
    summary: '完整渐开线轮廓啮合齿轮系：支持变位系数、螺旋角、背隙 backlash、压力角（默认 20°）计算与行星轮系中心距求解。',
    mechanicalKnowledge:
      '标准渐开线齿轮公式：分度圆直径 d = m * z；齿顶高 ha = 1.0 * m，齿根高 hf = 1.25 * m；齿顶圆 da = m * (z + 2)，齿根圆 df = m * (z - 2.5)；标准外啮合中心距 a = m * (z1 + z2) / 2；行星齿轮配齿同心条件 z_ring = z_sun + 2 * z_planet；3D打印啮合背隙建议 backlash = 0.1~0.18 mm。',
    pitfallsAndRules: [
      '齿数 z < 17（20°压力角）时注意根切，小齿数可适当限制齿根圆不小于轴孔外扩壁厚 bore_d + 3.0mm。',
      '纯原生无依赖生成直齿轮时，用 root_r 实心圆盘 union z 个 rotate([0,0,i*360/z]) 梯形截面渐开线近似齿（分度圆弧齿厚 s = PI*m/2 - backlash）。',
    ],
    keyModules: [
      {
        moduleName: 'spur_gear',
        filePath: 'BOSL2/gears.scad',
        signature: 'spur_gear(mod=2, teeth=24, thickness=8, shaft_diam=6, helical=0, herringbone=false, backlash=0.1)',
        purpose: '直齿轮、斜齿轮与人字齿轮',
        purePrimitiveFallback: 'cylinder(r=root_r) + for(i=[0:teeth-1]) rotate([0,0,i*360/teeth]) linear_extrude(thickness) polygon(...)',
      },
      {
        moduleName: 'ring_gear',
        filePath: 'BOSL2/gears.scad',
        signature: 'ring_gear(mod=1.5, teeth=48, thickness=8, backing=4, backlash=0.12)',
        purpose: '行星减速器内齿圈',
        purePrimitiveFallback: '外圆环减去内分度圆阵列梯形齿槽',
      },
      {
        moduleName: 'bevel_gear',
        filePath: 'BOSL2/gears.scad',
        signature: 'bevel_gear(mod=1.5, teeth=20, mate_teeth=20, shaft_angle=90, face_width=6, shaft_diam=5)',
        purpose: '90° 正交或任意轴交角锥齿轮',
        purePrimitiveFallback: 'linear_extrude(height=h, scale=r2/r1) 带锥度缩放齿廓圆盘',
      },
      {
        moduleName: 'worm / worm_gear',
        filePath: 'BOSL2/gears.scad',
        signature: 'worm(mod=1.5, d=18, l=28, starts=1)',
        purpose: '自锁大减速比阿基米德/渐开线蜗杆与蜗轮副',
        purePrimitiveFallback: 'linear_extrude(height=l, twist=-360*l/(PI*mod*starts)) 偏心梯形螺纹截面',
      },
    ],
  },
  {
    id: 'bosl2_screws_threading',
    name: 'BOSL2 公制/梯形/管螺纹紧固件库 (screws / metric_screws / threading / bottlecaps)',
    versionOrScope: 'BOSL2 Threading & Bottlecaps (内置)',
    bundledInWorkspace: true,
    includeSyntax: 'include <BOSL2/std.scad>\ninclude <BOSL2/screws.scad>\ninclude <BOSL2/threading.scad>',
    license: 'BSD-2-Clause',
    domains: ['common', 'daily', 'industrial', 'agriculture', 'research'],
    keywords: ['螺纹', '螺栓', '螺钉', '螺母', '丝杠', '梯形丝杠', '瓶盖', 'pco1881', 'pco1810', 'gl45', 'screw', 'nut', 'threaded_rod', 'bottlecap'],
    summary: '涵盖 ISO 公制粗细牙螺纹、Tr/T8 梯形传动丝杠、ACME 螺纹、NPT/BSP 管螺纹以及 PCO-1810/1881 饮料瓶口标准螺纹盖。',
    mechanicalKnowledge:
      'ISO 公制粗牙标准螺距 P：M2×0.4, M2.5×0.45, M3×0.5, M4×0.7, M5×0.8, M6×1.0, M8×1.25, M10×1.5, M12×1.75, M16×2.0, M20×2.5。六角对边宽 S：M3=5.5, M4=7, M5=8, M6=10, M8=13, M10=16, M12=18, M16=24；六角外接圆直径 e = S / cos(30°) = 1.1547 * S。PCO-1881 标准矿泉水瓶盖螺纹外径 27.4mm、螺距 2.7mm、盖外径约 30.5mm、高 13.5mm；GL45 实验室试剂瓶盖螺纹规格 45×3.5mm、外径 54mm。',
    pitfallsAndRules: [
      'FDM 3D打印小于 M6 的螺纹不宜直接打印真实螺旋牙，应生成攻丝底孔（d ≈ 公称直径 - 0.85*P）或六角螺母嵌槽（d = (S+0.25)/cos(30), $fn=6）。',
      'M10 以上大螺纹或瓶盖螺纹打印时需给内螺纹内径放大 +0.35~0.5mm 径向间隙。',
    ],
    keyModules: [
      {
        moduleName: 'screw / nut / screw_hole',
        filePath: 'BOSL2/screws.scad',
        signature: 'screw("M6,25", head="hex", anchor=BOTTOM)',
        purpose: 'ISO 标准螺栓、内六角螺钉、螺母及带公差安装孔',
        purePrimitiveFallback: 'cylinder(d=S/cos(30), h=k, $fn=6) + cylinder(d=d, h=L)',
      },
      {
        moduleName: 'trapezoidal_threaded_rod',
        filePath: 'BOSL2/threading.scad',
        signature: 'trapezoidal_threaded_rod(d=8, l=50, pitch=2, starts=2, thread_angle=30)',
        purpose: 'T8 / Tr12 / Tr16 30°牙型角梯形传动丝杠与螺母',
        purePrimitiveFallback: '芯轴叠加等距圆台环槽或螺旋挤压截面',
      },
      {
        moduleName: 'pco1881_cap / generic_bottle_cap',
        filePath: 'BOSL2/bottlecaps.scad',
        signature: 'pco1881_cap(wall=2, texture="ribbed")',
        purpose: '饮料瓶、农化药瓶与实验室试剂瓶标准旋盖',
        purePrimitiveFallback: '防滑外棱圆筒套壳 + 内腔阶梯止水环 + 螺旋凸棱',
      },
    ],
  },
  {
    id: 'bosl2_hardware_joiners_hinges',
    name: 'BOSL2 轴承、步进电机、铰链与免螺丝榫卯连接库 (ball_bearings / linear_bearings / nema_steppers / joiners / hinges)',
    versionOrScope: 'BOSL2 Mechanical Modules (内置)',
    bundledInWorkspace: true,
    includeSyntax: 'include <BOSL2/std.scad>\ninclude <BOSL2/joiners.scad>',
    license: 'BSD-2-Clause',
    domains: ['common', 'daily', 'industrial', 'research'],
    keywords: ['燕尾榫', '卡扣', '铰链', '活页', '轴承', '直线轴承', '步进电机', 'dovetail', 'snap_pin', 'knuckle_hinge', 'nema_stepper'],
    summary: '提供燕尾槽公母榫 dovetail、弹性插销 snap_pin、多节指接活页铰链 knuckle_hinge、NEMA 步进电机安装法兰及深沟球轴承。',
    mechanicalKnowledge:
      '模块化分体拼装设计准则：3D打印燕尾榫标准斜角 60°~75°（悬垂角 ≤30°免支撑），母槽宽度比公榫单边留 0.15~0.2mm 滑配间隙（总宽 +0.3~0.4mm）；一体打印或分体穿销活页铰链每节长度 ≥ 5mm，节间轴向间隙 0.35mm，销轴与轴套径向间隙 0.35mm。',
    pitfallsAndRules: [
      '一体打印活动铰链必须属于多连通实体（在需求中注明活动分体/铰链，避免单连通孤岛检查误判）。',
    ],
    keyModules: [
      {
        moduleName: 'dovetail',
        filePath: 'BOSL2/joiners.scad',
        signature: 'dovetail("male", w=14, h=6, slide=24, taper=2, slop=0.15)',
        purpose: '带锥度自紧的模块化燕尾公榫与母槽',
        purePrimitiveFallback: 'linear_extrude(height=slide) polygon([[-w1/2,0],[w1/2,0],[w2/2,h],[-w2/2,h]])',
      },
      {
        moduleName: 'knuckle_hinge',
        filePath: 'BOSL2/hinges.scad',
        signature: 'knuckle_hinge(length=40, segs=5, offset=4, arm_height=2, pin_diam=3)',
        purpose: '盒盖与柜门多节圆筒活页铰链',
        purePrimitiveFallback: '底叶板 + 交替分布圆筒轴套 + 中心穿销通孔',
      },
    ],
  },
  {
    id: 'mcad_official',
    name: 'MCAD 经典机械元件标准库 (MCAD/*.scad)',
    versionOrScope: 'OpenSCAD Official MCAD (内置于 runtime/OpenSCAD/libraries/MCAD)',
    bundledInWorkspace: true,
    includeSyntax: 'use <MCAD/involute_gears.scad>\nuse <MCAD/boxes.scad>\nuse <MCAD/bearing.scad>',
    license: 'LGPL-2.1',
    domains: ['common', 'industrial'],
    keywords: ['mcad', 'involute_gears', 'roundedBox', 'teardrop', 'polyhole', 'stepper', 'gridbeam', 'lego', '水滴孔'],
    summary: 'OpenSCAD 官方随附的经典机械库，包含渐开线齿轮、水滴免支撑水平孔 teardrop、高精度小圆孔 polyhole、步进电机与乐高兼容积木。',
    mechanicalKnowledge:
      'FDM 水平圆孔无支撑打印技巧（MCAD teardrop）：直径 > 8mm 的水平穿孔顶部容易塌陷，可在圆孔顶部叠加 45° 尖顶水滴角（顶部超出半径 r/cos(45°)-r = 0.414*r），既免支撑又保证圆轴顺利穿入；小孔多边形内缩补偿（polyhole）：$fn 有限时正 n 边形内切圆偏小，实际孔径应取 d_corr = d / cos(180 / n)。',
    pitfallsAndRules: [
      'MCAD/boxes.scad 中的 roundedBox([x,y,z], r, sidesonly) 在旧版用了 minkowski 或复杂球体拼合，优先用 linear_extrude + offset 替代以获得 10 倍以上 Manifold 编译速度。',
    ],
    keyModules: [
      {
        moduleName: 'gear',
        filePath: 'MCAD/involute_gears.scad',
        signature: 'gear(number_of_teeth=20, circular_pitch=180*mod, gear_thickness=8, bore_diameter=5)',
        purpose: '经典渐开线外齿轮（注意 circular_pitch 在 MCAD 中常用 mod*180 度制换算）',
        purePrimitiveFallback: '推荐直接使用无单位歧义的参数化模数齿轮模块或 BOSL2 spur_gear(mod=...)',
      },
      {
        moduleName: 'teardrop',
        filePath: 'MCAD/teardrop.scad',
        signature: 'teardrop(radius=5, length=20, angle=90)',
        purpose: 'FDM 3D打印免支撑水平穿轴水滴孔',
        purePrimitiveFallback: 'hull() { cylinder(r=r, h=L); translate([0, r*0.7, 0]) cylinder(r=r*0.3, h=L); }',
      },
    ],
  },
  {
    id: 'nopscadlib',
    name: 'NopSCADlib 创客电子硬件与紧固件百科库',
    versionOrScope: 'NopSCADlib Ecosystem Reference (机械尺寸知识已抽取内置)',
    bundledInWorkspace: false,
    includeSyntax: '// 未打包外部文件，直接按内置提取的 1:1 毫米工程图纸用原生原语建模',
    license: 'GPL-3.0 (知识规范参考)',
    domains: ['common', 'daily', 'industrial', 'research'],
    keywords: ['nopscadlib', 'pcb', 'usb', 'hdmi', 'rj45', 'sma', 'dc座', '航空插头', '微动开关', '电位器', '导轨', 'mgn12', '风扇', '4010', '8025'],
    summary: '涵盖数百种真实电子连接器、开关、散热风扇、MGN 微型导轨、皮带夹、电源模块与机箱钣金紧固件的权威尺寸表。',
    mechanicalKnowledge:
      '常用散热风扇与接口安装孔距标准：(1) 2510风扇：外框25×25mm，孔距20×20mm(M2.5)，风道孔Ø23mm；(2) 3010风扇：30×30mm，孔距24×24mm(M3)，风孔Ø28mm；(3) 4010/4020风扇：40×40mm，孔距32×32mm(M3)，风孔Ø38mm；(4) 5015涡轮/轴流风扇：50×50mm，孔距40×40mm；(5) 6025风扇：60×60mm，孔距50×50mm(M4)；(6) 8025风扇：80×80mm，孔距71.5×71.5mm(M4)；(7) 12025机箱风扇：120×120mm，孔距105×105mm(M4)。面板接口开孔：DC-022电源圆座 Ø8.2mm 或 Ø11.2mm；GX12航空插头 Ø12.2mm(带防转扁位11.2mm)；GX16航空插头 Ø16.2mm；EC11旋转编码器/RV09电位器面板孔 Ø7.2mm；KCD1船型开关面板方孔 19.4×13.0mm；SMA射频座 Ø6.5mm。',
    pitfallsAndRules: [
      '严禁写 include <NopSCADlib/...>（外部未安装会编译报错），应直接使用上述精确孔距与开窗尺寸构建原生 OpenSCAD 模型。',
    ],
    keyModules: [],
  },
  {
    id: 'bolts_iso_gb',
    name: 'BOLTS 开放零件标准尺寸库 (ISO / DIN / GB 国标紧固件与型材法兰体系)',
    versionOrScope: 'BOLTS Standard Tables (已全量吸收进内置 5000+ 模板库)',
    bundledInWorkspace: false,
    includeSyntax: '// 标准参数已合入内置零件模板库',
    license: 'LGPL-2.1+ / Public Domain Data',
    domains: ['common', 'industrial', 'agriculture', 'research'],
    keywords: ['gb', '国标', 'iso', 'din', '法兰', '轴承', '螺栓', '型钢', '管件', 'dn15', 'dn20', 'dn25', 'dn32', 'dn40', 'dn50', 'dn65', 'dn80', 'dn100'],
    summary: '结构化的国际/国家工业标准件几何尺寸数据库，覆盖螺栓、螺母、垫圈、轴承、管法兰、铝型材与钢结构截面。',
    mechanicalKnowledge:
      'GB/T 9119 PN16 板式平焊管法兰核心尺寸(外径D / 螺栓孔中心圆K / 螺栓孔径L×数量n / 管通孔B / 法兰厚C mm)：DN15(95 / 65 / 14×4 / 22 / 14)；DN20(105 / 75 / 14×4 / 27.5 / 16)；DN25(115 / 85 / 14×4 / 34.5 / 16)；DN32(140 / 100 / 18×4 / 43.5 / 18)；DN40(150 / 110 / 18×4 / 49.5 / 18)；DN50(165 / 125 / 18×4 / 61.5 / 20)；DN65(185 / 145 / 18×4 / 77.5 / 20)；DN80(200 / 160 / 18×8 / 90.5 / 20)；DN100(220 / 180 / 18×8 / 116 / 22)；DN125(250 / 210 / 18×8 / 141.5 / 22)；DN150(285 / 240 / 22×8 / 170.5 / 24)；DN200(340 / 295 / 22×12 / 221.5 / 26)。',
    pitfallsAndRules: [
      '法兰螺栓孔圆周分布角度必须严格对称，4孔与8孔常采用跨轴线均布（起始角 45° 或 22.5°）以避开管道正上方和正下方焊缝干涉。',
    ],
    keyModules: [],
  },
  {
    id: 'gridfinity_ecosystem',
    name: 'Gridfinity 模块化桌面与车间收纳系统规范',
    versionOrScope: 'Zack Freedman Gridfinity Spec v1.2 (尺寸规范已内置)',
    bundledInWorkspace: false,
    includeSyntax: '// 原生参数化 Gridfinity 标准格尺寸直接生成',
    license: 'MIT',
    domains: ['daily', 'industrial', 'research'],
    keywords: ['gridfinity', '收纳盒', '分格盒', '零件盒', '抽屉收纳', '工具盘', '磁吸底座'],
    summary: '全球最流行的 3D打印模块化工具与零件收纳网格标准：水平网格周期 42.0mm，高度单位 1U = 7.0mm。',
    mechanicalKnowledge:
      'Gridfinity 核心尺寸规范：水平单格跨距 pitch = 42.0mm；储物盒外轮廓单格尺寸 41.5×41.5mm（预留 0.5mm 插拔间隙），外四角圆角 R = 3.75mm；高度总高 H = N_u * 7.0 + 4.4mm（含顶部 4.4mm 堆叠定位唇口）；底部嵌合台高 4.75mm（带 45° 导向斜角）；底部四角磁铁沉孔直径 Ø6.15mm × 深 2.2mm（距单格中心 ±13.0mm）。',
    pitfallsAndRules: [
      '多格盒（如 2×3 格）外宽为 2*42 - 0.5 = 83.5mm，但底部定位脚必须是 2×3 个独立的 42mm 周期凸台矩阵，才能落入标准底板网格！',
    ],
    keyModules: [],
  },
  {
    id: 'yapp_enclosure_ecosystem',
    name: 'YAPP_Box 参数化印刷电路板上下分体外壳设计规范',
    versionOrScope: 'Yet Another Parametric Projectbox Spec (知识已内置)',
    bundledInWorkspace: false,
    includeSyntax: '// 原生圆角差集壳体 + 止口唇边 + 空心支撑柱实现',
    license: 'MIT',
    domains: ['daily', 'industrial', 'agriculture', 'research'],
    keywords: ['yapp', '外壳', '上下壳', '分体外壳', '卡扣盒', '防水盒', '接线盒', '仪表壳', '止口'],
    summary: '专为电子 PCB 设计的高可靠性外壳工程规范，涵盖上下盖公母止口（Lip/Ridge）、空心定位铜柱、面板开窗与侧耳挂脚。',
    mechanicalKnowledge:
      '电子机壳工程黄金参数：PCB 四周到内壁单边间隙 slack = 1.0~1.5mm；壳体壁厚 wall = 2.4mm（便携设备）~ 3.2mm（工业户外）；上下壳合缝止口高度 lip_h = 2.0~2.5mm，壁厚各取 wall/2 - 0.15mm（合缝径向间隙 0.3mm）；PCB 支撑柱外径 d_post = d_screw * 2.2（M2.5/M3 取 Ø5.8~6.5mm），根部加 Ø8mm×1.5mm 锥台过渡防折断。',
    pitfallsAndRules: [
      '挖内腔时必须 translate([0, 0, floor_t])，严禁从 z=0 起挖导致底板被掏穿成无底方框！',
    ],
    keyModules: [],
  },
  {
    id: 'dotscad_roundanything',
    name: 'dotSCAD & Round-Anything 参数曲面与圆角多边形算法库',
    versionOrScope: 'dotSCAD / Round-Anything Pattern Library',
    bundledInWorkspace: false,
    includeSyntax: '// 使用 OpenSCAD 原生 offset(r=...) / rotate_extrude / hull / 列表推导实现',
    license: 'MIT / LGPL-3.0',
    domains: ['daily', 'industrial', 'research'],
    keywords: ['圆角多边形', '蜂窝', '镂空', '网格', '散热网', '螺旋', '莫比乌斯', '花瓶', 'polyround', 'honeycomb', 'voronoi'],
    summary: '提供 2D 任意顶点独立圆角 polyRound、正六边形蜂窝通风网孔阵 honeycomb、路径扫掠与参数晶格结构。',
    mechanicalKnowledge:
      '正六边形蜂窝轻量化散热网格公式：六边形外接圆直径 d_cell（使用 circle(d=d_cell, $fn=6)），筋壁宽 rib_w，水平列距 dx = (d_cell * cos(30°) + rib_w) * cos(30°) 或标准错位排布：节距 p = d_cell * cos(30°) + rib_w，行距 dy = p * sin(60°)，奇偶行水平错位 p / 2！用 linear_extrude 一次拉伸整个 2D 蜂窝孔阵性能比 3D 循环快 20 倍。',
    pitfallsAndRules: [
      '镂空网孔阵优先在 2D 层做 difference() { square(...); for(...) circle($fn=6); } 再统一 linear_extrude，显著加快 Manifold 布尔运算。',
    ],
    keyModules: [],
  },
  {
    id: 'optomech_labware_standards',
    name: '科研光学平台 (Thorlabs/Newport) 与生命科学实验耗材 (SBS/ISO) 机械标准体系',
    versionOrScope: 'OptoMechanics & SBS ANSI/SLAS 1-2004 Standards (已内置)',
    bundledInWorkspace: false,
    includeSyntax: '// 标准光学与实验室耗材毫米尺寸已内置',
    license: 'Standard Specification',
    domains: ['research'],
    keywords: ['光学面包板', '透镜架', '镜架', '接杆', 'sm1', 'sm05', '笼式系统', '离心管', 'pcr', '96孔板', '比色皿', '培养皿', '电泳梳', 'kf法兰', '微流控'],
    summary: '光学平台 M6×25mm 阵列、SM05/SM1/SM2 透镜套筒、30mm/60mm 笼式孔距、ANSI/SLAS 微孔板以及 KF 高真空法兰标准。',
    mechanicalKnowledge:
      '科研仪器核心标准尺寸：(1) 公制光学平台：M6螺孔（通孔取Ø6.4mm），正交网格间距严格 25.0mm，首孔距边 12.5mm 或 25.0mm；(2) 标准圆光学元件：0.5寸=Ø12.7mm(卡槽Ø13.0mm，挡肩Ø11.4mm)，1寸=Ø25.4mm(卡槽Ø25.7mm，通光挡肩Ø23.4mm，30mm笼式四杆间距30.0×30.0mm Ø6.1mm)，2寸=Ø50.8mm(60mm笼式间距60.0×60.0mm)；(3) 光学接杆：常用 Ø12.7mm(0.5寸) 接杆配 Ø13.0mm 导向孔及侧面 M4/M6 锁紧顶丝；(4) 标准比色皿：外截面 12.5×12.5×45mm（插槽内腔取 12.85×12.85mm），光束中心距槽底高 8.5mm 或 15.0mm；(5) 离心管架孔径：0.2mL PCR管 Ø6.6mm(96孔板间距9.0mm，外形127.76×85.48mm)，1.5/2.0mL EP管 Ø11.3mm，15mL离心管 Ø17.5mm，50mL离心管 Ø30.5mm；(6) 高真空 KF 法兰外径与15°卡箍斜边：KF10/16 外径 30.0mm(O圈槽Ø17.2)，KF25 外径 40.0mm(O圈槽Ø26.2)，KF40 外径 55.0mm(O圈槽Ø41.2)，KF50 外径 75.0mm(O圈槽Ø52.5)。',
    pitfallsAndRules: [
      '透镜座和轴承座一样，必须在轴向一侧保留比元件外径小 1.6~2.5mm 的环形限位挡肩（Retaining Lip），严禁做成光秃秃直通大孔导致镜片滑脱！',
    ],
    keyModules: [],
  },
  {
    id: 'agri_irrigation_machinery_standards',
    name: '现代农业节水灌溉 (GB/T 13663 PE管)、水培设施与农机排种器标准体系',
    versionOrScope: 'Agricultural Engineering & Irrigation Standards (已内置)',
    bundledInWorkspace: false,
    includeSyntax: '// 标准农业管件、定植篮、温室卡箍与排种盘参数已内置',
    license: 'Standard Specification',
    domains: ['agriculture'],
    keywords: ['滴灌', '微喷', '文丘里', '水肥', '过滤器', '定植篮', '水培', '温室', '卡箍', '拱棚', '排种盘', '排种器', '无人机喷杆', '果径分级', '饲喂槽'],
    summary: '涵盖 PE/PVC 灌溉管倒刺与快接尺寸、无土栽培 NFT 定植篮系列、温室大棚圆管卡具、精密播种机排种盘与果蔬分级量规。',
    mechanicalKnowledge:
      '现代农业工程标准尺寸：(1) 软管倒刺接头：4/7毛管（内径4mm，倒刺最大径5.2mm，通流孔2.6mm），8/11毛管（内径8mm，倒刺9.6mm），PE16管（内径13.6~14mm，倒刺15.4mm），PE20管（内径17.2mm，倒刺18.8mm），PE25管（内径21.4mm，倒刺23.0mm），PE32管（内径28.0mm，倒刺29.8mm）；每个接头设 2~3 级锥形防脱倒刺环；(2) 水培定植篮型号按开孔直径命名：32#(上沿Ø45/开孔Ø32/高45)、40#、50#(上沿Ø68/上筒Ø50/下底Ø35/高52)、60#、70#、80#、100#、110#，侧壁均布宽3.5~5mm竖向透根长槽；(3) 温室镀锌拱管公称外径：Ø20、Ø22、Ø25、Ø32、Ø42、Ø48mm；(4) 精密排种器圆盘：常见外径 Ø140~Ø240mm，盘厚 3.0~4.5mm，吸种/充种孔分度圆距外缘 14~20mm（玉米吸孔 Ø4.2~4.8mm / 型孔 Ø11.5mm，大豆吸孔 Ø3.5~4.0mm，油菜/蔬菜微孔 Ø1.2~1.8mm）。',
    pitfallsAndRules: [
      '倒刺管道接头（直通/三通/弯头）必须先 union 所有外管体与倒刺锥环，最后在同一个 difference() 中一次性挖穿所有内部相交水道，严禁先各自挖空再 union（否则交叉口会被另一根管壁堵死不通水）！',
    ],
    keyModules: [],
  },
  {
    id: 'openscad_green_native_libs',
    name: 'AISCAD 工作台内置仿真与机械辅助模块库 (lib/*.scad)',
    versionOrScope: 'Built-in Workspace Libraries (/work/lib/*.scad)',
    bundledInWorkspace: true,
    includeSyntax: 'use <lib/servos_motors.scad>\nuse <lib/sim_actuators.scad>\nuse <lib/ai_mech_helpers.scad>',
    license: 'Apache-2.0 / MIT',
    domains: ['common', 'daily', 'industrial', 'agriculture', 'research'],
    keywords: ['sim_electric_motor', 'sim_servo_actuator', 'std_servo_body', 'sg90_body', 'nema17_cutout', 'ai_mech_helpers'],
    summary: '工作台原生预载的高速水密机械辅助特征库与物理仿真电机/舵机标准安装孔位库。',
    mechanicalKnowledge:
      '支持在任意脚本中通过 use <lib/servos_motors.scad> 调用 std_servo_cutout / nema17_cutout，或使用原生内置参数化母版直接生成无外部依赖的独立 .scad 代码。',
    pitfallsAndRules: [
      '默认单文件输出优先采用零外部依赖的原生 OpenSCAD 代码，确保导出的 .scad 在任何官方 OpenSCAD 环境中直接双击即可编译渲染。',
    ],
    keyModules: [],
  },
];

export function retrieveEcosystemLibraryGuidance(
  query: string,
  maxItems = 2
): OpenScadEcosystemLibraryAnalysis[] {
  const lower = (query || '').toLowerCase();
  if (!lower.trim()) return [];
  const scored: Array<{ lib: OpenScadEcosystemLibraryAnalysis; score: number }> = [];

  for (const lib of OPENSCAD_ECOSYSTEM_LIBRARIES) {
    let score = 0;
    for (const kw of lib.keywords) {
      const k = kw.toLowerCase();
      if (lower.includes(k)) {
        score += k.length >= 3 ? 6 : 3;
      }
    }
    if (score > 0) {
      scored.push({ lib, score });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, maxItems).map((x) => x.lib);
}
