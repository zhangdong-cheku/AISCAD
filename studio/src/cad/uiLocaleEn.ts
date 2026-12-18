/**
 * Lazy-loaded English CAD/FEM/Simulation/AI Localization Dictionary & Lossless DOM Localizer.
 * Loaded on demand ONLY when effective UI language is English (`en`), adding 0 bytes to `index-*.js`.
 */

const CJK_RE = /[\u4e00-\u9fff]/;

export const EXACT_ZH_TO_EN: Record<string, string> = {
  // Top menu bar & file menu
  '文件 (F)': 'File (F)',
  '编辑 (E)': 'Edit (E)',
  '设计 (D)': 'Design (D)',
  '视图 (V)': 'View (V)',
  '示例 (X)': 'Examples (X)',
  '语言 (L)': 'Language (L)',
  '帮助 (H)': 'Help (H)',
  '新建空白设计': 'New Blank Design',
  '打开项目 / 脚本 (.scadz / .scad)…  Ctrl+O': 'Open Project / Script (.scadz / .scad)…  Ctrl+O',
  '保存单文件项目 (.scadz)  Ctrl+S': 'Save Single-File Project (.scadz)  Ctrl+S',
  '另存为 .scadz…  Ctrl+Shift+S': 'Save As .scadz…  Ctrl+Shift+S',
  '导出设计为 .scad 文件…': 'Export Design as .scad…',
  'SCAD 多对象拆装转化器 (算法 / AI)…': 'SCAD Multi-Part Decomposer (AST / AI)…',
  '追加导入单个 .scad 元件…': 'Import .scad Component…',
  '导入 OpenSCAD 库 (.zip)…': 'Import OpenSCAD Library (.zip)…',
  '导入旧版工程 (.cad.json)…': 'Import Legacy Project (.cad.json)…',
  '存浏览器快照': 'Save Browser Snapshot',
  '更多导出格式 (3D / 工程包)': 'More Export Formats (3D / Bundle)',
  '导出 SCAD (独立单文件脚本)': 'Export SCAD (Standalone Script)',
  '导出 OpenSCAD 多文件工程包 (.zip)': 'Export OpenSCAD Project Bundle (.zip)',
  '导出 GLB (glTF 2.0 二进制)': 'Export GLB (glTF 2.0 Binary)',
  '导出 glTF (glTF 2.0 源码)': 'Export glTF (glTF 2.0 JSON)',
  '导出 STL (二进制网格)': 'Export STL (Binary Mesh)',
  '导出 STL (ASCII 文本)': 'Export STL (ASCII Text)',
  '导出 3MF (现代切片包)': 'Export 3MF (Modern Slicer Package)',
  '导出 OBJ (Wavefront)': 'Export OBJ (Wavefront)',
  '导出 PLY (多边形网格)': 'Export PLY (Polygon Mesh)',
  '导出 OFF (CGAL 网格)': 'Export OFF (CGAL Mesh)',
  '导出 AMF (增材制造 XML)': 'Export AMF (Additive XML)',
  '导出 WRL (VRML 2.0)': 'Export WRL (VRML 2.0)',
  '导出 USDZ (Apple AR 3D)': 'Export USDZ (Apple AR 3D)',
  '导出 DXF (2D CAD 投影)': 'Export DXF (2D CAD Projection)',
  '导出 SVG (2D 矢量图)': 'Export SVG (2D Vector)',
  '导出 CSG (OpenSCAD 语法树)': 'Export CSG (OpenSCAD Tree)',
  '导出兼容 .cad.json': 'Export Compatible .cad.json',
  '导出 PNG (3D 视口截图)': 'Export PNG (3D Viewport Screenshot)',
  '关联 .scadz / .scad 文件到本程序': 'Associate .scadz / .scad Files with AISCAD',
  '创建桌面快捷方式': 'Create Desktop Shortcut',
  '退出 (Exit)  Alt+F4': 'Exit  Alt+F4',

  // Edit / Design / View / Examples / Help menus
  '撤销  Ctrl+Z': 'Undo  Ctrl+Z',
  '重做  Ctrl+Y': 'Redo  Ctrl+Y',
  '复制选中零件': 'Duplicate Selected Part',
  '删除选中零件  Del': 'Delete Selected Part  Del',
  '恢复自动同步脚本': 'Restore Auto-Synced Script',
  '预览渲染 (F5)': 'Render Preview (F5)',
  '实体布尔合并 (F6)': 'Boolean Solid Union (F6)',
  '取消当前渲染': 'Cancel Current Render',
  '调参自动预览': 'Auto-Preview on Parameter Change',
  '清除渲染缓存': 'Clear Render Cache',
  'AI 智能建模 / 修复报错': 'AI Parametric Modeling / Fix Errors',
  '草图建模': '2D Sketch Extrude',
  '测量尺寸': 'Measure Dimensions',
  '平面配合': 'Planar Mate',
  '面配合': 'Face Mate',
  '同轴配合': 'Coaxial Mate',
  '运动仿真': 'Motion Simulation',
  '物理仿真': 'Physics Sim',
  '退出仿真': 'Exit Sim',
  '强度仿真': 'FEM Strength',
  '强度': 'FEM',
  '退出强度': 'Exit FEM',
  '有限元受力测试': 'FEM Stress Analysis',
  '有限元受力测试 (FEM · Labs)': 'FEM Stress Analysis (Labs)',
  '受力测试 (FEM)': 'Stress Analysis (FEM)',
  '用官方 OpenSCAD 原界面打开': 'Open in Classic OpenSCAD GUI',
  '积木零件编辑视图': 'Assembly Part Edit View',
  'OpenSCAD 实体预览': 'OpenSCAD Solid Preview',
  'OpenSCAD 实体视图 (F6)': 'OpenSCAD Solid View (F6)',
  '正交投影 (Orthogonal)': 'Orthographic Projection',
  '透视投影 (Perspective)': 'Perspective Projection',
  '显示边线 (Show Edges)': 'Show Edges',
  '显示几何边线 (Show Edges)': 'Show Geometry Edges',
  '线框模式 (Wireframe)': 'Wireframe Mode',
  '显示坐标轴与网格': 'Show Axes & Grid',
  '显示 / 隐藏坐标轴与网格': 'Toggle Axes & Grid',
  '动画时间轴 ($t)': 'Animation Timeline ($t)',
  'OpenSCAD 动画 ($t) 控制栏': 'OpenSCAD Animation ($t) Bar',
  '剖切与辅助线': 'Section Cut & Guides',
  '剖切与辅助': 'Section & Guides',
  '捕捉提示': 'Snap Hints',
  'OpenSCAD 视口配色': 'OpenSCAD Viewport Theme',
  'OpenSCAD 视口配色方案': 'OpenSCAD Viewport Color Theme',
  '左侧 3D 零件库': 'Left 3D Part Library',
  '右侧属性检查器': 'Right Property Inspector',
  '底部控制台 (Console)': 'Bottom Console',
  '重置各面板默认尺寸': 'Reset Default Panel Sizes',
  '传动示例': 'Transmission Lessons',
  '机器人示例': 'Robotics Lessons',
  'OpenSCAD 语法速查表 (Cheat Sheet)': 'OpenSCAD Syntax Cheat Sheet',
  'OpenSCAD 语法速查表': 'OpenSCAD Syntax Cheat Sheet',
  '关于 AISCAD…': 'About AISCAD…',
  '关于 AISCAD': 'About AISCAD',
  '自动跟随系统': 'Auto (System)',
  '界面语言': 'UI Language',

  // Main Toolbar & Viewport Chrome
  '建模工具': 'Modeling Toolbar',
  '切换零件库': 'Toggle Part Library',
  '切换属性面板': 'Toggle Inspector Panel',
  '项目名称': 'Project Name',
  '当前单文件项目名称（保存为 .scadz）': 'Current single-file project name (saved as .scadz)',
  '新建': 'New',
  '新建设计': 'New Design',
  '打开': 'Open',
  '打开 .scadz 单文件项目 (Ctrl+O)': 'Open .scadz / .scad Project (Ctrl+O)',
  '保存 .scadz': 'Save .scadz',
  '保存为 .scadz 单文件项目 (Ctrl+S)': 'Save as .scadz Single-File Project (Ctrl+S)',
  '导入 .scad': 'Import .scad',
  '导入外部 .scad 文件为独立 3D 元件': 'Import external .scad file as 3D component',
  '撤销 (Ctrl+Z)': 'Undo (Ctrl+Z)',
  '重做 (Ctrl+Y)': 'Redo (Ctrl+Y)',
  '预览 F5': 'Preview F5',
  '预览与布尔渲染 (F5 / F6)': 'Preview & Boolean Render (F5 / F6)',
  '正在编译渲染，点击立即取消任务': 'Compiling mesh — click to cancel immediately',
  '取消…': 'Cancel…',
  '零件': 'Parts',
  '实体': 'Solid',
  '导出 3D ▾': 'Export 3D ▾',
  '现代 3D 源格式与场景 (含材质/多部件)': 'Modern 3D Scene Formats (Materials / Multi-Part)',
  '.3MF (切片工程)': '.3MF (Slicer)',
  '经典 3D 网格格式': 'Classic 3D Mesh Formats',
  '.STL (二进制)': '.STL (Binary)',
  '.PLY (网格/点云)': '.PLY (Mesh)',
  '.PNG (视口截图)': '.PNG (Screenshot)',
  '2D 工程图与 OpenSCAD 源码': '2D Drawings & OpenSCAD Source',
  '.SVG (2D 矢量)': '.SVG (2D Vector)',
  '.CSG (语法树)': '.CSG (CSG Tree)',
  '.SCAD (纯源码)': '.SCAD (Source)',
  '示例': 'Examples',
  'AI 建模': 'AI Model',
  'AI 智能生成 / 修改 OpenSCAD 模型': 'AI Generate / Edit OpenSCAD Model',
  '速查表': 'Cheat Sheet',
  '打开 OpenSCAD 语法速查表': 'Open OpenSCAD Syntax Cheat Sheet',
  '工程工具 ▾': 'Tools ▾',
  '建模、测量与工程分析': 'Modeling, Measurement & Engineering Analysis',
  '快照、兼容存档与关于': 'Snapshots, Legacy Saves & About',
  '暂无快照，可在「文件 → 存浏览器快照」中保存': 'No snapshots yet. Save via File → Save Browser Snapshot.',
  '没有匹配的 3D 示例': 'No matching 3D examples',
  '退出仿真模式并恢复常规 CAD 建模状态': 'Exit simulation and return to CAD modeling',
  '打开机械运动仿真工作台（支持电机/舵机、齿轮连杆与时序关键帧）': 'Open mechanical motion simulation (motors, servos, gears & timeline)',
  '打开机械有限元强度仿真（施加力/压强/扭矩、应力变形云图与屈服安全系数校核）': 'Open FEM stress analysis (forces, pressure, torque, von Mises stress & safety factor)',

  // Viewport HUD, Camera & Inspector
  '拖动平移箭头 · 拖动旋转环': 'Drag arrows to move · Drag rings to rotate',
  '| 左键旋转 · 右键平移 · 滚轮缩放': '| LMB Orbit · RMB Pan · Wheel Zoom',
  '斜视': 'Iso',
  '俯视': 'Top',
  '仰视': 'Bottom',
  '前视': 'Front',
  '后视': 'Back',
  '左视': 'Left',
  '右视': 'Right',
  '等轴测斜视 (Diagonal)': 'Isometric View',
  '俯视 (Top)': 'Top View',
  '仰视 (Bottom)': 'Bottom View',
  '前视 (Front)': 'Front View',
  '后视 (Back)': 'Back View',
  '左视 (Left)': 'Left View',
  '右视 (Right)': 'Right View',
  '正交': 'Ortho',
  '透视': 'Persp',
  '缩小视图': 'Zoom Out',
  '放大视图': 'Zoom In',
  '切换透视 / 正交投影': 'Toggle Perspective / Orthographic',
  '保存 3D 视口 PNG 截图': 'Save 3D Viewport PNG Screenshot',
  '步数': 'Steps',
  '配合方式': 'Mate Mode',
  '中心对齐': 'Center Align',
  '绿色轮廓为预览。目标对象固定。': 'Green outline previews result. Target part stays fixed.',
  '检查两件干涉': 'Check Interference',
  '两件实体无可测体积交叠。': 'No measurable volume overlap between the two parts.',
  '应用配合': 'Apply Mate',
  '重选': 'Reselect',
  '取消': 'Cancel',
  '关闭': 'Close',
  '应用': 'Apply',
  '全部': 'All',
  '开': 'On',
  '关': 'Off',
  '未命名': 'Untitled',
  '未命名设计': 'Untitled Design',
  '未命名 3D 设计': 'Untitled 3D Design',
  '包络尺寸 (mm)': 'Bounding Box (mm)',
  '三角面 / 体积': 'Triangles / Volume',
  'PLA 耗材估算 (25% / 实心)': 'Est. PLA Mass (25% / Solid)',
  '工作区为空': 'Workspace Empty',
  '从左侧零件库点击/拖入元件，或导入 .scad 文件为独立元件。': 'Click or drag parts from the left library, or import a .scad file.',
  '场景对象大纲': 'Scene Object Outline',
  '对齐': 'Align',
  'XY 居中原点': 'Center XY at Origin',
  '落到工作平面': 'Drop to Workplane',
  '落到工作平面 (Z 贴底)': 'Drop to Workplane (Z=0)',
  '选择对齐目标…': 'Select align target…',
  'X 对称镜像': 'Mirror X',
  'Y 对称镜像': 'Mirror Y',
  '圆周等分数 N': 'Radial Count N',
  '阵列半径 R(mm)': 'Array Radius R (mm)',
  '外观颜色': 'Part Color',
  '搜索外壳 / 舵机 / 齿轮 / 支架…': 'Search enclosures / servos / gears / brackets…',
  '搜索示例（机械臂、机壳、齿轮…）': 'Search examples (robot arm, case, gears…)',
  '3D 元件排序': 'Sort 3D Components',
  '排序': 'Sort',
  '默认顺序': 'Default Order',
  '名称排序': 'Sort by Name',
  '打开低多边形全库': 'Browse Low-Poly Vault',
  '导入自定义模块与库 ▾': 'Import Modules & Libraries ▾',
  '加载建模库': 'Load CAD Library',
  '暂无可用模块。可在下方导入 OpenSCAD 库 ZIP。': 'No modules loaded. Import an OpenSCAD library ZIP below.',
  '未找到匹配的参数化元件。': 'No matching parametric components found.',
  '编辑代码与参数': 'Edit Code & Parameters',
  '显示对象': 'Show Part',
  '隐藏对象': 'Hide Part',
  '复制对象': 'Duplicate Part',
  '删除对象': 'Delete Part',
  '复制当前元件': 'Duplicate Current Part',
  '删除当前元件': 'Delete Current Part',
  '返回场景对象列表': 'Back to Scene Objects',
  '旋转角度归零': 'Reset Rotation to 0°',
  '转 X°': 'Rot X°',
  '转 Y°': 'Rot Y°',
  '转 Z°': 'Rot Z°',
  '选中元件的坐标轴': 'Selected Part Local Axes',
  '拖动调整左侧零件库宽度（双击重置）': 'Drag to resize left library (double-click to reset)',
  '拖动调整右侧属性面板宽度（双击重置）': 'Drag to resize right inspector (double-click to reset)',
  '拖动调整控制台高度（双击重置）': 'Drag to resize console height (double-click to reset)',
  '清空控制台': 'Clear Console',
  '隐藏控制台': 'Hide Console',
  '实训目标': 'Training Objective',
  '机构学习步骤': 'Mechanism Steps',
  '选择标准子装配体模板': 'Select Standard Subassembly Template',
  '已自动写入临时备份文件；保存时仍写入原用户文件': 'Autosaved to temporary recovery file; Ctrl+S writes to your project file',
  '查看关于 AISCAD · 墨刻具身工场 · 张工的车库 出品 · MOOC2.AI': 'About AISCAD · Produced by MOOC2.AI · ZhangGong Garage',

  // Part Library Categories & Tabs
  '3D 参数化零件库': '3D Parametric Library',
  '仿真元件库': 'Simulation Parts',
  '机器人传动': 'Robot Drives',
  '机壳面板': 'Enclosures & Panels',
  '布尔挖孔': 'Boolean Cutters',
  '▸ 更多分类与专题图库 ▾': '▸ More Categories & Packs ▾',
  '▾ 更多分类与专题图库 ▴': '▾ More Categories & Packs ▴',
  '更多分类与专题图库': 'More Categories & Packs',
  '场景与属性检查器': 'Scene & Property Inspector',
  '标准子装配体快插': 'Quick Subassembly Insert',
  '追加子装配体到场景': 'Insert Subassembly to Scene',
  '✨ 追加子装配体到场景': '✨ Insert Subassembly to Scene',
  '左键选中·右击对象打开菜单': 'Left-click to select · Right-click for context menu',
  '控制台 (Console)': 'Console',
  '清空': 'Clear',
  '网格': 'Grid',
  '边线': 'Edges',
  '线框': 'Wireframe',
  '基础几何': 'Primitives',
  '基础原语': 'Primitives',
  '紧固件': 'Fasteners',
  '紧固标准件': 'Fasteners',
  '传动件': 'Transmission',
  '传动与轴承': 'Gears & Bearings',
  '执行器': 'Actuators',
  '电机与执行器': 'Motors & Servos',
  '传感器': 'Sensors',
  '电子与传感器': 'Electronics & Sensors',
  '结构件': 'Structural',
  '结构与型材': 'Frames & Profiles',
  '机器人': 'Robotics',
  '仪器仪表': 'Instruments',
  '低多边形': 'Low-Poly',
  '自定义': 'Custom',
  '代码编辑': 'Code Editor',
  '参数面板': 'Parameters',
  '属性检查': 'Inspector',
  '对象列表': 'Objects',

  // Customizer, Sketch, Measurement & Viewport Tools
  '参数预设（随 .scadz 工程保存）': 'Parameter Presets (Saved in .scadz)',
  '未检测到顶层可定制变量': 'No top-level customizable variables found',
  '未检测到顶层可定制参数': 'No top-level customizable parameters found',
  '调整参数后自动预览': 'Auto-preview after parameter change',
  '按当前参数立即渲染 (F5)': 'Render immediately with current parameters (F5)',
  '删除此预设': 'Delete Preset',
  '新预设名称…': 'New preset name…',
  '应用第一个预设': 'Apply First Preset',
  'true (启用)': 'true (Enabled)',
  'false (关闭)': 'false (Disabled)',
  '测量工具': 'Measurement Tool',
  '清除测点': 'Clear Picks',
  '结束测量': 'Finish Measurement',
  '1 mm 网格吸附': '1 mm Grid Snap',
  '设定高度': 'Extrude Height',
  '轮廓内偏移': 'Inward Shell Offset',
  '偏移': 'Offset',
  '偏移量为边框厚度。输入 0 恢复实心。': 'Offset sets wall thickness. Enter 0 for solid extrusion.',
  '关闭草图建模': 'Close Sketch Modeling',
  '建模辅助': 'Viewport Tools',
  '剖切视图': 'Section Cut View',
  '反转保留侧': 'Flip Kept Side',
  '剖切用于查看内部。导出使用完整模型。': 'Section cut inspects internals; exports remain uncut.',
  '工作平面辅助线': 'Workplane Guide Lines',
  'X 固定': 'Fix X',
  'Y 固定': 'Fix Y',
  '添加': 'Add',
  '对齐零件': 'Align Part',
  '删除': 'Delete',
  '轴向精确移动': 'Precise Axial Move',
  '移动零件': 'Move Part',
  '先选中独立零件，再输入相对于当前位置的位移。': 'Select a part first, then enter relative offset in mm.',
  '剖切轴': 'Section Axis',
  '剖切位置（mm）': 'Section Position (mm)',
  '辅助线坐标轴': 'Guide Axis',
  '辅助线坐标（mm）': 'Guide Coordinate (mm)',
  '移动轴': 'Move Axis',
  '位移（mm）': 'Offset (mm)',

  // Part Dialog, Cheat Sheet, Polyfork & Teaching Window
  '参数化元件编辑器': 'Parametric Component Editor',
  '元件显示名称': 'Component Display Name',
  'AI 写代码': 'AI Code',
  '调用': 'Call',
  '编译详情': 'Compile Log',
  '材质配色': 'Material Color',
  '建模源码': 'OpenSCAD Source',
  '描述如何修改或重绘此参数零件（例如：增加四角 M3 安装孔与 3mm 加强筋）…': 'Describe modifications (e.g. add 4×M3 corner holes and 3mm stiffening ribs)…',
  '快速预览': 'Fast Preview',
  '精确渲染': 'Exact Render',
  '打开 .scadz/.scad': 'Open .scadz/.scad',
  '显示边线': 'Show Edges',
  '线框模式': 'Wireframe',
  '坐标轴': 'Axes',
  '正交/透视': 'Ortho/Persp',
  '特殊变量': 'Special Variables',
  'Polyfork 全库资源': 'Polyfork Asset Vault',
  '关闭 Polyfork 资源中心': 'Close Polyfork Vault',
  'Polyfork Bearer Token（可选）：': 'Polyfork Bearer Token (Optional):',
  '全部主题套件 (Kits)': 'All Theme Kits',
  '不限面数': 'Any Triangle Count',
  '≤ 600 面（极速布尔）': '≤ 600 Tris (Fast CSG)',
  '≤ 1500 面（标准打印）': '≤ 1500 Tris (Standard Print)',
  '≤ 4000 面（高细节）': '≤ 4000 Tris (High Detail)',
  '主题套件筛选': 'Filter by Kit',
  '三角面数上限': 'Max Triangles',
  '搜索名称、类别或主题（如 robot / drone / tower）...': 'Search name, class or theme (e.g. robot / drone / tower)...',
  '展开教学窗口': 'Expand Lesson Window',
  '关闭教学窗口': 'Close Lesson Window',
  '最小化教学窗口': 'Minimize Lesson Window',
  '拖动右下角调整教学窗口大小': 'Drag bottom-right corner to resize lesson window',
  '上一讲（同步切换 3D 模型与教学动画）': 'Previous Lesson (Syncs 3D model & animation)',
  '下一讲（同步切换 3D 模型与教学动画）': 'Next Lesson (Syncs 3D model & animation)',

  // SCAD <-> SCADZ Converter Modal
  '布尔减料孔/卡槽归属方式：': 'Boolean Hole / Cutout Handling:',
  '拆解间距：': 'Explode Distance:',
  '关闭转化器': 'Close Decomposer',
  '查看 / 编辑输入 .scad 源码': 'View / Edit Input .scad Source',
  '重新用 AI 拆分转化': 'Re-run AI Semantic Split',
  '可选，例如：拆分为底座、中段壳体、前端法兰盖和输出转轴 4 个独立零件…': 'Optional hint: e.g. split into base, mid-housing, front flange cap, and rotor shaft…',
  '在此粘贴或编辑需要转化为多对象的 OpenSCAD (.scad) 源码…': 'Paste or edit OpenSCAD (.scad) source to decompose into multi-part objects…',

  // AI Generator Modal
  '桌面引擎未连接': 'Desktop Host Disconnected',
  '缺失权重 · 待自动下载': 'Weights Missing · Ready to Download',
  '本地加速': 'Local Turbo',
  '内置权重已就绪': 'Bundled Weights Ready',
  '本地权重已就绪': 'Local Weights Ready',
  '离线可用': 'Offline Ready',
  '已就绪 (非 WASM)': 'Native Ready',
  '待自动部署': 'Pending Deploy',
  '本机硬件自动探测与最佳推理参数': 'Hardware Auto-Probe & Optimal Inference Plan',
  '停止引擎释放显存': 'Stop Engine & Free RAM/VRAM',
  '预热启动引擎': 'Warm Up Local Engine',
  '处理器 (CPU)': 'Processor (CPU)',
  '显卡加速 (GPU / Vulkan)': 'GPU Acceleration (Vulkan)',
  '系统内存 (RAM)': 'System Memory (RAM)',
  '未检测到独显': 'No Discrete GPU',
  '集成显卡 / 纯 CPU 模式': 'iGPU / Pure CPU Mode',
  '共享系统内存': 'Shared System RAM',
  'Vulkan 就绪': 'Vulkan Ready',
  'CPU 后端': 'CPU Backend',
  '推理参数策略：': 'Inference Profile:',
  '极速投机引擎：': 'Speculative Turbo:',
  '自动最高速 (推荐)': 'Auto Fastest (Recommended)',
  'DFlash2 块扩散 (已内置)': 'DFlash2 Block Diffusion (Ready)',
  'DFlash2 块扩散': 'DFlash2 Block Diffusion',
  'N-Gram 零开销投机': 'N-Gram Zero-Overhead',
  '直通解码': 'Direct Decoding',
  'GPU 卸载层数 (-ngl，0=纯CPU，99=全GPU)': 'GPU Offload Layers (-ngl, 0=CPU, 99=Full GPU)',
  '上下文窗口 (-c)': 'Context Window (-c)',
  '4096 (低内存省显存)': '4096 (Low RAM)',
  '8192 (标准建模)': '8192 (Standard CAD)',
  '16384 (推荐长脚本)': '16384 (Recommended)',
  '32768 (大显存深度思考)': '32768 (Large VRAM Deep Think)',
  'CPU 线程数 (-t)': 'CPU Threads (-t)',
  '双引擎代码生成后端（内置离线 3B ⇄ 可选云端/局域网大模型）': 'Dual LLM Backend (Offline Local 3B ⇄ Remote OpenAI-Compatible API)',
  '完整模型': 'Full Model',
  '参数零件': 'Part Module',
  '修改脚本': 'Edit Script',
  '思考模式切换': 'Toggle Deep Thinking',
  '自动回传修复': 'Auto Compiler Repair',
  '闭环精修': 'Closed-Loop Repair',
  '专项工艺规范：': 'Design Profile:',
  'FDM 3D打印件': 'FDM 3D Print',
  '精密机械传动': 'Precision Mechanism',
  '电子机壳/支架': 'Enclosure / Bracket',
  '多件机构/造型': 'Multi-Part Assembly',
  '预检索并预览规格书': 'Preview Synthesized Spec',
  '正在检索并合成规格书…': 'Synthesizing Modeling Spec…',
  'OpenSCAD 建模需求描述': 'OpenSCAD Modeling Prompt',
  '极速推理引擎与实时资源监控': 'Live Inference Telemetry & Resource Monitor',
  '生成速度': 'Decode Speed',
  '预热/计算中': 'Prefilling…',
  '待命': 'Standby',
  'CPU 使用率': 'CPU Usage',
  '内存占用': 'RAM Usage',
  '未驻留': 'Unloaded',
  'GPU / 显存': 'GPU / VRAM',
  '纯 CPU': 'CPU Only',
  'Vulkan 加速': 'Vulkan GPU',
  '缓存命中': 'KV Cache Hit',
  '尺寸参考': 'Dimension Reference',
  '生成的 OpenSCAD 代码': 'Generated OpenSCAD Code',
  '正在生成 OpenSCAD 参数化代码…': 'Generating parametric OpenSCAD code…',
  '编译成功，尺寸不符': 'Compiled (Dimension Mismatch)',
  'OpenSCAD 编译通过': 'Manifold Verified',
  '2-Manifold 水密实体': '2-Manifold Watertight',
  '单一连通实体 (0 悬空孤岛)': 'Single Connected Solid (0 Floating Islands)',
  '含开放边界': 'Open Boundary Edges',
  '复制': 'Copy',
  '已复制': 'Copied',
  '应用并渲染': 'Apply & Render',
  '应用草稿并编译': 'Apply Draft & Compile',

  // FEM Stress Panel & Field View
  '实验特性 (Labs)：': 'Labs Feature:',
  '分析目标范围': 'Analysis Target Scope',
  '有限元分析对象': 'FEM Target Solid',
  '整机合并实体（适合已固连单连通结构）': 'Merged Assembly Solid (Single Bonded Structure)',
  '包围端面': 'Bounding Face',
  '固定端面': 'Fixed Face',
  '受力端面': 'Loaded Face',
  '3D 局部点': '3D Local Point',
  '3D拾取': '3D Pick',
  '3D点': '3D Pt',
  '全固定 (XYZ)': 'Fixed Support (XYZ)',
  '滑动支承 (法向)': 'Roller Support (Normal)',
  '端面合力 (N)': 'Total Face Force (N)',
  '3D 局部点施力 (N)': '3D Point Force (N)',
  '法向均布压强 (MPa)': 'Uniform Normal Pressure (MPa)',
  '端面扭矩/弯矩 (N·m)': 'Face Torque / Moment (N·m)',
  '不计自重': 'No Gravity Load',
  '1G 标准自重 (−9.81 m/s²)': '1G Standard Gravity (−9.81 m/s²)',
  '3G 机动过载 (−29.43 m/s²)': '3G Maneuver Load (−29.43 m/s²)',
  '5G 冲击过载 (−49.05 m/s²)': '5G Shock Load (−49.05 m/s²)',
  '自定义加速度向量': 'Custom Acceleration Vector',
  '绕 CAD Z 轴': 'Around CAD Z-Axis',
  '绕 CAD X 轴': 'Around CAD X-Axis',
  '绕 CAD Y 轴': 'Around CAD Y-Axis',
  'X− 左端': 'X− Left',
  'X+ 右端': 'X+ Right',
  'Y− 前端': 'Y− Front',
  'Y+ 后端': 'Y+ Back',
  'Z− 底面': 'Z− Bottom',
  'Z+ 顶面': 'Z+ Top',
  '材料参考值': 'Material Preset',
  '自定义材料参数': 'Custom Material Properties',
  '网格分辨率': 'Voxel Mesh Resolution',
  '屈服强度': 'Yield Strength',
  '快速 (8 格)': 'Fast (8 div)',
  '标准 (12 格)': 'Standard (12 div)',
  '精细 (16 格)': 'Fine (16 div)',
  '高精 (20 格)': 'High (20 div)',
  '超精 (24 格)': 'Ultra (24 div)',
  '极精 (28 格)': 'Max (28 div)',
  '求解结果': 'Solver Results',
  '最大位移': 'Max Displacement',
  '最大等效应力 (von Mises)': 'Max von Mises Stress',
  '等效应力 (von Mises)': 'von Mises Stress',
  '安全系数 (SF)': 'Safety Factor (SF)',
  '第一主应力 (拉 σ₁)': '1st Principal Stress (σ₁)',
  '最大切应力 (τmax)': 'Max Shear Stress (τmax)',
  '最大拉应力 σ₁ / 切应力 τ': 'Max Tensile σ₁ / Shear τ',
  '位移大小 (|u|)': 'Displacement (|u|)',
  '等效刚度 / 应变能': 'Stiffness / Strain Energy',
  '计算说明': 'Solver Notes',
  '轴测': 'Iso',
  'XY 俯视': 'XY Top',
  'XZ 正视': 'XZ Front',
  'YZ 侧视': 'YZ Side',
  '自动放大': 'Auto Scale',
  '实际 ×1': 'True ×1',
  '原始几何': 'Undeformed',
  '删除此约束': 'Remove Constraint',
  '删除此载荷': 'Remove Load',
  '移除此载荷': 'Remove Load',
  '删除工况': 'Delete Load Case',
  '关闭有限元受力测试': 'Close FEM Stress Panel',

  // Physics & Motion Simulation Panels
  '机械物理运动仿真控制台': 'Mechanical Physics Simulation Console',
  '退出物理仿真面板并恢复建模位置': 'Exit physics simulation and restore CAD pose',
  '单步推演一帧 (1/60s)': 'Step 1 Frame (1/60s)',
  '停止仿真并恢复建模位置': 'Stop simulation and restore CAD pose',
  '按示例重设运动副和时间轴，可撤销': 'Reset joints & timeline to template defaults (undoable)',
  '无需驱动器也可直接测试重力、碰撞和连杆。': 'Test gravity, collisions & linkages directly even without actuators.',
  '恒速': 'Const Speed',
  '往复': 'Oscillate',
  '步进': 'Stepper',
  '0~180° 伺服': '0~180° Servo',
  '360° 连续转': '360° Continuous',
  '正转': 'Fwd',
  '反转': 'Rev',
  '释放': 'Free',
  '锁止': 'Lock',
  '已暂停': 'Paused',
  '倍速': 'Speed',
  '重力环境': 'Gravity',
  '重力环境预设': 'Gravity Preset',
  '地球标准 (9.81 m/s²)': 'Earth (9.81 m/s²)',
  '月球低重 (1.62 m/s²)': 'Moon (1.62 m/s²)',
  '火星重力 (3.71 m/s²)': 'Mars (3.71 m/s²)',
  '15° 斜坡等效重力': '15° Slope Gravity',
  '点击 3D 零件或在此选择…': 'Click a 3D part or select here…',
  '机架状态': 'Body Fixing',
  '地面机架': 'Ground Frame',
  '自动判定': 'Auto Detect',
  '固定机架': 'Fixed Frame',
  '取消固定机架': 'Unfix Frame',
  '自由刚体': 'Free Rigid Body',
  '传动约束': 'Gear / Coupling',
  '选择零件 A': 'Select Part A',
  '排除与 B 的碰撞': 'Exclude Collision with B',
  '碰撞零件 A': 'Collision Part A',
  '碰撞零件 B': 'Collision Part B',
  '恢复碰撞': 'Restore Collision',
  '添加机械运动副与传动连接': 'Add Mechanical Joint & Coupling',
  '关闭运动副连接器': 'Close Joint Builder',
  '删除此运动副': 'Delete Joint',
  '删除此传动耦合': 'Delete Coupling',
  '全局坐标 (CAD XYZ)': 'World Frame (CAD XYZ)',
  '随体局部坐标': 'Body-Local Frame',
  '恒定持续力': 'Constant Force',
  '正弦交变激振': 'Harmonic Excitation',
  '脉冲冲击载荷': 'Impulse Shock',
  '斜坡递增载荷': 'Ramp Load',
  '频率 Hz': 'Freq Hz',
  '相位 °': 'Phase °',
  '起始 s': 'Start s',
  '世界固定点 (原点)': 'World Anchor (Origin)',
  '刚度 N/mm': 'Stiffness N/mm',
  '阻尼 N·s/m': 'Damping N·s/m',
  '预紧力 N': 'Preload N',
  '拉压双向弹簧': 'Tension-Compression Spring',
  '仅受拉 (皮筋/拉索)': 'Tension Only (Cable/Band)',
  '仅受压 (缓冲垫)': 'Compression Only (Buffer)',
  '默认 PLA (1.25 g/cm³)': 'Default PLA (1.25 g/cm³)',
  '自定义密度/摩擦': 'Custom Density / Friction',
  '密度 g/cm³': 'Density g/cm³',
  '摩擦系数 μ': 'Friction μ',
  '恢复系数 e': 'Restitution e',
  '原长 mm (自动)': 'Rest Length mm (Auto)',
  '材质目标零件': 'Target Material Part',
  '零件物理材料预设': 'Physical Material Preset',
  '时长': 'Duration',
  '无关键帧（保持设定值）': 'No keyframes (holds setpoint)',
  '收起时间轴': 'Collapse Timeline',
  '删除关键帧': 'Delete Keyframe',
  '关键帧时间 (秒)': 'Keyframe Time (s)',
  '添加或更新关键帧': 'Add / Update Keyframe',
  '清空该轴关键帧': 'Clear Axis Keyframes',
  '移除工具': 'Remove Tool',
  '间隙 mm': 'Gap mm',
  '偏差 mm': 'Tol mm',
  '不检查落点': 'Ignore Drop Zone',
  '＋ 选择可吸附的货物': '+ Select Pickable Cargo',
  '＋ 选择实体作为吸头': '+ Select Gripper Tip Part',
  '放置目标': 'Drop Target',
  '移除货物': 'Remove Cargo',
  '添加可吸附的货物': 'Add Pickable Cargo',
  '添加电磁吸头': 'Add Magnetic Gripper',
  '恢复推荐': 'Reset Recommended',
  '峰值转速': 'Peak RPM',
  '轴向阻力': 'Axial Drag',

  // About Modal
  '用代码设计可以动起来的机器': 'Design machines that move — with parametric code',
  '墨刻具身工场 · 张工的车库 出品': 'Produced by MOOC2.AI · ZhangGong Garage',
  '（原 OpenSCAD 绿色版 2.0 的后继产品）': '(Successor to OpenSCAD Portable 2.0)',
  '运行环境与引擎': 'Environment & Engines',
  '0.2 功能成熟度与实验开关': '0.2 Feature Maturity & Labs',
  '软件光栅渲染（已自动启用 30fps 流畅保护档）': 'Software Rasterizer (30fps Smooth Guard Active)',
  '基于开源 OpenSCAD 引擎（GPL-2.0+ 许可，独立子进程/WASM 求值，非官方背书分发）': 'Powered by open-source OpenSCAD (GPL-2.0+, out-of-process / WASM evaluation, independent distribution)',
  '支持本地原生 C++ Nanbeige4.3-3B 离线进程（非 WebAssembly）及外部 OpenAI 兼容接口': 'Supports native C++ offline Nanbeige4.3-3B engine (non-WASM) and OpenAI-compatible APIs',
  '出品信息': 'Publisher & Credits',
  '运行环境': 'Runtime Environment',
  '硬件与显卡': 'Hardware & Graphics',
  '建模引擎': 'Geometry Engine',
  '物理引擎': 'Physics Engine',
  'Windows 7 前置组件提醒': 'Windows 7 Prerequisites',
  '0.2 防崩溃与防卡死保护已激活：': '0.2 Crash & Hang Guards Active:',
  '稳定核心 (GA · 默认启用)': 'Core Capabilities (GA · Enabled)',
  '公开测试特性': 'Public Beta Features',
  '实验室特性开关': 'Experimental Labs Flags',
  '有限元受力测试 (FEM 教学强度估算)': 'FEM Stress Analysis (Educational Voxel Solver)',
  '体素网格线弹性估算，仅供教学演示，不能用于实际工程校核': 'Linear-elastic voxel estimate for teaching only; not for structural certification.',
  'AI 零件尺寸联网检索': 'Online Part Dimension Lookup',
  '离线环境自动降级使用内置零件知识库': 'Automatically falls back to built-in 5,400+ part vault when offline.',
  '外部 GLB 网格转参数化 SCAD': 'GLB Mesh to Parametric OpenSCAD',
  '支持低多边形 GLB 导入转换，复杂高面数网格建议直接用 import()': 'Converts low-poly GLB meshes; use import() for high-poly scans.',
  '复制诊断信息': 'Copy Diagnostics',
  '已复制诊断': 'Diagnostics Copied',
  '导出诊断包': 'Export Diagnostic Report',
  '打开日志目录': 'Open Logs Folder',
  '第三方许可': 'Open-Source Licenses',
  '正在读取第三方许可证全文…': 'Loading third-party open-source notices…',
  '使用系统默认浏览器打开 MOOC2.AI': 'Open MOOC2.AI in Default Browser',
  '关闭关于窗口': 'Close About Dialog',
};

const PATTERN_RULES: Array<[RegExp, (...m: string[]) => string]> = [
  [/^✓\s+(.+)$/, (_, inner) => `✓ ${translateZhStringToEn(inner)}`],
  [/^快照历史 \((\d+)\)$/, (_, n) => `Snapshots (${n})`],
  [/^打开 3D 机械装配示例库 \((\d+)\)…$/, (_, n) => `Browse 3D Assembly Examples (${n})…`],
  [/^(.+)\s+\((\d+)\s*讲\)$/, (_, grp, n) => `${translateZhStringToEn(grp)} (${n} lessons)`],
  [/^(\d+)\s*件$/, (_, n) => `${n} parts`],
  [/^(\d+)\s*元件$/, (_, n) => `${n} parts`],
  [/^(\d+)\s*零件$/, (_, n) => `${n} parts`],
  [/^(\d+)\s*套$/, (_, n) => `${n} kits`],
  [/^3D 参数化零件库\s*\((\d+)\)$/, (_, n) => `3D Parametric Library (${n})`],
  [/^(\d+)\s*个对象$/, (_, n) => `${n} objects`],
  [/^已拆出\s*(\d+)\s*个对象(.*)$/, (_, n, tail) => `Decomposed ${n} parts${tail ? translateZhStringToEn(tail) : ''}`],
  [/^已生成\s*(\d+)\s*个(.*)$/, (_, n, tail) => `Generated ${n} ${translateZhStringToEn(tail)}`],
  [/^取消\s+(\d+)s$/, (_, s) => `Cancel ${s}s`],
  [/^加载内置\s*(\d*)\s*3D\s*示例装配$/, (_, n) => `Load ${n ? n + ' ' : ''}built-in 3D assembly examples`],
  [/^三角面[:：]\s*([\d,]+)$/, (_, n) => `Triangles: ${n}`],
  [/^耗时[:：]?\s*([\d.]+)\s*(ms|s)$/, (_, t, u) => `Elapsed: ${t} ${u}`],
  [/^·\s*临时已存\s+(.+)$/, (_, t) => `· Autosaved ${t}`],
  [/^(.*?)（保存为 \.scadz）$/, (_, p) => `${translateZhStringToEn(p)} (saved as .scadz)`],
];

const SUBTERM_REPLACEMENTS: Array<[RegExp, string]> = [
  [/桌面绿色版宿主已连接/g, 'Portable Desktop Host Connected'],
  [/已清除 OpenSCAD 几何缓存/g, 'OpenSCAD geometry cache cleared'],
  [/几何渲染缓存已清空/g, 'Geometry render cache cleared'],
  [/正在编译/g, 'Compiling'],
  [/正在渲染/g, 'Rendering'],
  [/渲染完成/g, 'Render complete'],
  [/编译通过/g, 'Compile passed'],
  [/三角面/g, 'Triangles'],
  [/水密/g, 'Watertight'],
  [/体积/g, 'Volume'],
  [/表面积/g, 'Area'],
  [/耗时/g, 'Elapsed'],
  [/未命名/g, 'Untitled'],
  [/安全模式/g, 'Safe Mode'],
  [/兼容模式/g, 'Compat Mode'],
  [/引擎/g, 'Engine'],
];

export function translateZhStringToEn(raw: string): string {
  if (!raw || !CJK_RE.test(raw)) return raw;
  const leading = raw.match(/^\s*/)?.[0] ?? '';
  const trailing = raw.match(/\s*$/)?.[0] ?? '';
  const core = raw.trim();
  if (!core) return raw;

  const exact = EXACT_ZH_TO_EN[core];
  if (exact) return `${leading}${exact}${trailing}`;

  for (const [re, fn] of PATTERN_RULES) {
    const m = re.exec(core);
    if (m) {
      return `${leading}${fn(...m)}${trailing}`;
    }
  }

  // Handle compound segments separated by ` · `
  if (core.includes(' · ')) {
    const parts = core.split(' · ').map((seg) => translateZhStringToEn(seg));
    const joined = parts.join(' · ');
    if (joined !== core) return `${leading}${joined}${trailing}`;
  }

  let sub = core;
  for (const [re, rep] of SUBTERM_REPLACEMENTS) {
    sub = sub.replace(re, rep);
  }
  return sub !== core ? `${leading}${sub}${trailing}` : raw;
}

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'CODE', 'PRE', 'NOSCRIPT']);
const TRANSLATABLE_ATTRS = ['title', 'placeholder', 'aria-label'] as const;

let observer: MutationObserver | null = null;
let isActive = false;
let isApplying = false;

const origTextMap = new WeakMap<Text, string>();
const lastEnTextMap = new WeakMap<Text, string>();
const trackedTextNodes = new Set<Text>();

const origAttrMap = new WeakMap<Element, Record<string, string>>();
const lastEnAttrMap = new WeakMap<Element, Record<string, string>>();
const trackedElements = new Set<Element>();

function shouldSkipElement(el: Element | null): boolean {
  let cur: Element | null = el;
  while (cur) {
    if (SKIP_TAGS.has(cur.tagName)) return true;
    if (cur instanceof HTMLElement) {
      if (cur.dataset.noI18n !== undefined) return true;
      if (cur.isContentEditable) return true;
      const cls = cur.className;
      if (typeof cls === 'string' && cls.includes('monaco-editor')) return true;
    }
    cur = cur.parentElement;
  }
  return false;
}

function localizeTextNode(node: Text): void {
  if (shouldSkipElement(node.parentElement)) return;
  const cur = node.data;
  if (!cur) return;

  const prevEn = lastEnTextMap.get(node);
  if (prevEn !== undefined && cur === prevEn) return;

  // Either untouched original text or React dynamically updated this node with fresh Chinese text
  if (!CJK_RE.test(cur)) return;
  const en = translateZhStringToEn(cur);
  if (en === cur) return;

  origTextMap.set(node, cur);
  lastEnTextMap.set(node, en);
  trackedTextNodes.add(node);
  node.data = en;
}

function localizeElementAttrs(el: Element): void {
  if (shouldSkipElement(el)) return;
  let origRec = origAttrMap.get(el);
  let enRec = lastEnAttrMap.get(el);

  for (const attr of TRANSLATABLE_ATTRS) {
    const val = el.getAttribute(attr);
    if (!val) continue;
    if (enRec && enRec[attr] === val) continue;
    if (!CJK_RE.test(val)) continue;
    const en = translateZhStringToEn(val);
    if (en === val) continue;

    if (!origRec) {
      origRec = {};
      origAttrMap.set(el, origRec);
    }
    if (!enRec) {
      enRec = {};
      lastEnAttrMap.set(el, enRec);
    }
    origRec[attr] = val;
    enRec[attr] = en;
    trackedElements.add(el);
    el.setAttribute(attr, en);
  }
}

function walkAndLocalize(root: Node): void {
  if (root.nodeType === Node.TEXT_NODE) {
    localizeTextNode(root as Text);
    return;
  }
  if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) {
    return;
  }
  if (root.nodeType === Node.ELEMENT_NODE) {
    const el = root as Element;
    if (shouldSkipElement(el)) return;
    localizeElementAttrs(el);
  }

  const walker = document.createTreeWalker(
    root,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT
  );
  let cur: Node | null = walker.nextNode();
  while (cur) {
    if (cur.nodeType === Node.TEXT_NODE) {
      localizeTextNode(cur as Text);
    } else if (cur.nodeType === Node.ELEMENT_NODE) {
      localizeElementAttrs(cur as Element);
    }
    cur = walker.nextNode();
  }
}

export function activateEnglishDomLocalizer(): void {
  if (typeof document === 'undefined' || !document.body) return;
  isApplying = true;
  try {
    walkAndLocalize(document.body);
  } finally {
    isApplying = false;
  }

  if (!observer) {
    observer = new MutationObserver((mutations) => {
      if (!isActive || isApplying) return;
      isApplying = true;
      try {
        for (const m of mutations) {
          if (m.type === 'characterData' && m.target.nodeType === Node.TEXT_NODE) {
            localizeTextNode(m.target as Text);
          } else if (m.type === 'attributes' && m.target.nodeType === Node.ELEMENT_NODE) {
            localizeElementAttrs(m.target as Element);
          } else if (m.type === 'childList') {
            m.addedNodes.forEach((n) => walkAndLocalize(n));
          }
        }
      } finally {
        isApplying = false;
      }
    });
  }

  if (!isActive) {
    isActive = true;
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: [...TRANSLATABLE_ATTRS],
    });
  }
}

export function deactivateEnglishDomLocalizer(): void {
  isActive = false;
  if (observer) {
    observer.disconnect();
  }
  isApplying = true;
  try {
    for (const node of trackedTextNodes) {
      const orig = origTextMap.get(node);
      const lastEn = lastEnTextMap.get(node);
      if (orig !== undefined && (lastEn === undefined || node.data === lastEn)) {
        node.data = orig;
      }
      lastEnTextMap.delete(node);
    }
    trackedTextNodes.clear();

    for (const el of trackedElements) {
      const origRec = origAttrMap.get(el);
      const enRec = lastEnAttrMap.get(el);
      if (origRec) {
        for (const attr of TRANSLATABLE_ATTRS) {
          if (origRec[attr] !== undefined && (!enRec || el.getAttribute(attr) === enRec[attr])) {
            el.setAttribute(attr, origRec[attr]);
          }
        }
      }
      lastEnAttrMap.delete(el);
    }
    trackedElements.clear();
  } finally {
    isApplying = false;
  }
}
