# 更新日志 / Changelog

## 0.3.0
- 许可证升级：AISCAD 原创源代码统一更新为 **MIT + NO CLAUDE License (`MITNC-1.0`, `SPDX-License-Identifier: LicenseRef-MITNC-1.0`)**（第三方随包运行时组件各自保留其原始开源许可证）。
- 工业机器人与高精度多体物理仿真引擎升级：
  - **三维任意姿态夹爪/多指捏合引擎 (`simGrippers.ts` + `simCase.ts`)**：新增 `mode: 'pinch'` 与 `jawIds` 多指/双爪三维夹持空间质心与开合跨度自动判据（支持水平四连杆夹爪、倾斜五指灵巧手及翻转手腕在任意 3D 姿态下对动态自由刚体进行真实夹持、抬升与空间翻转，无需依赖仅限竖直向下的磁吸顶面检测）；放宽 `gapMm` 上限至 `120 mm` 并原生支持带凹槽边缘的沉孔分拣托盘（`delivered` 落位判据）。
  - **原生零偏置工业机器人执行器标准库 (`simActuatorParts.ts`)**：新增 `CYC70`（Ø70×34 mm 225:1 同轴双摆线 + 5010 FOC 关节鼓，`sx_off = 0` 严格中心同轴旋转）、`CYC52`（Ø52×23 mm 150:1 紧凑型同轴摆线关节鼓，`sx_off = 0`）与 `STS3215`（飞特 45.2×24.7×35 mm 12V 30kg·cm 双端支撑串行总线舵机）三大双模态（`stator` / `rotor`）仿真执行器及零件库一键插入件。
  - **MuJoCo 4.1.0 接触力学与多体耦合增强 (`contactGeometry.ts` + `simGraphBuilder.ts` + `mujocoModel.ts`)**：将 `rt_cycloid` 外摆线轮廓采样分辨率加密至 `0.5°`（720 顶点）并参数化开放 `out_pins / out_r / out_pin_r`（彻底消除 15~24 齿多盘少齿差摆线啮合的多边形弦高楔紧问题）；`prisms()` 扩展支持多级台阶水平面凹腔棱柱分解并向 `concaveIds` 中的全部自定义零件开放；`disabledCollisionPairs` 支持 `part::rotor` / `part::stator` 子角色精确排除，并防止未限定电机 ID 误屏蔽机架针齿壳啮合；MuJoCo 后端打通 `drive: { mode: 'servo' }` 耦合从动关节支持。
  - **移动机器人平滑跟拍与相机视角预设 (`useCadPhysicsSimulation.ts`)**：`simCase.camera` 新增 `followPartId`（AGV / 轮式双臂机器人长行程行驶水平平滑跟随）及 `azimuthDeg / elevationDeg / distanceScale` 初始仿真视角自动对焦。
- OpenSCAD 全兼容与 `.scad` 自动分割/整体兜底导入：
  - **打开 `.scad` / `.csg` 自动分割导入与失败整体兜底 (`scadConverterClient.ts` + `scadScadzConverter.ts` + `CadStudio.tsx`)**：通过文件关联双击、命令行参数、单实例转交、`Ctrl+O` 打开或拖入 `.scad` / `.csg` 文件时，免确认弹窗直接在三维工作台中执行自动分割导入并逐零件做 OpenSCAD 编译校验；若语法树拆解失败、拆出 0 零件、结构自检未过或任一子零件编译失败，自动无缝回退为整体导入（含纯二维草图的 `0.2 mm` 薄片三维预览兜底）。
  - **100% 原生 OpenSCAD 命令行直通兼容 (`Program.cs` + `OpenScadEngine.cs` + `AppInfo.cs` + `AISCAD.cmd`)**：`AISCAD.exe` / `AISCAD.cmd` 无需 `cli` 子命令即可直接执行全部 OpenSCAD 原生命令行参数（多路 `-o` 输出与 `-o -` 标准输出二进制流、`-` 标准输入管道、`--export-format` 全部格式及扩展 `glb`/`scadz`、`-D`、`-p`/`-P`、`-O`、`--enable`、`-d`、`--summary`/`--summary-file`、`--render`/`--preview`/`--camera`/`--imgsize`/`--view`/`--projection`/`--colorscheme`/`--animate`/`--animate_sharding`、`--hardwarnings`/`--check-parameters`/`--check-parameter-ranges`、`-v`/`--version`、`--info`、`-h`/`--help`/`--help-export`），内置进程内中文/Unicode 路径 ASCII 安全暂存与无软件 OpenGL 环境下的 `.png` 渲染兜底。
  - **文件关联、外部引擎自动寻址与桌面快捷方式 (`SystemIntegration.cs` + `PortablePaths.cs`)**：自动绑定当前用户下 `.scad`、`.scadz`、`.csg` 文件关联（新增 `AISCAD --associate` 与 `AISCAD --shortcut` 命令），并支持自动发现 `runtime.lock.json` 外部运行时与系统已安装 OpenSCAD 引擎；新增全兼容端到端回归套件 `tests/verify_openscad_full_compat.py`。

## 0.2.1
- 中英文双语界面自适应与实时设置：
  - 支持 `自动跟随系统 (Auto)`、`简体中文` 与 `English` 三档界面语言模式；自动识别操作系统 / 浏览器语言环境，并在工作台顶栏快捷切换器、`语言 (L)` 菜单、`关于 AISCAD` 设置页及 `--native` 轻量模式菜单中提供实时无刷新切换（持久化至 `data/settings.json` 与 `localStorage`，同步驱动原生打开/保存文件对话框、看门狗提示与窗口标题）。
  - 英文专业 CAD/仿真/有限元/AI 词典按需懒加载为独立 `uiLocaleEn` 分包（中文启动 0 字节主包膨胀，无损还原切换且严格保护 Monaco 代码编辑区不被误改）。
- 零 HTTP 进程内架构：彻底移除桌面宿主 `HttpListener` 与本地 TCP 端口占用；静态资源由 WebView2 原生虚拟主机 (`https://aiscad.local`) 直读，接口与 50+ MB 二进制大网格通过 `WebResourceRequested` + 原生 `IStream` 零拷贝传输，AI 流式输出与看门狗心跳通过 `WebMessage` 双向进程内通信。
- 宿主稳定、安全与中文/云盘加固：
  - 修复 MinGW `openscad.com` 在含中文的安装路径或中文工程目录下触发 `std::filesystem` 非法字节序列崩溃的问题（自动建立免管理员 ASCII 安全目录别名与跨卷原子替换）。
  - 冷启动防卡死：`NanbeigeAiManager` 与 `PartWebSearchService` 改为 `Lazy` 按需加载，`nvidia-smi` 改为 1.5s 异步有界读取（安全模式下跳过），彻底消除显卡驱动异常时的启动白屏挂起。
  - 安全加固：WebView2 顶层与子框架导航白名单（锁死 `https://aiscad.local`）；所有副作用接口强制校验 `POST`、`Origin` 与 `X-AISCAD-Client` 头；本地 `llama-server` 进程启动自动注入随机 `--api-key` 鉴权。
  - 零 Base64 二进制文件读写与自动保存去重：文件打开/保存/自动保存支持 `application/octet-stream` 直传（消除 8–10 倍大对象堆放大与 48 MB 上限），自动保存引入 SHA-256 内容去重；原生文件对话框读写移出 UI 线程；`MainForm` 与 `StudioHostForm` 统一共享线程安全 `AppSettings.Shared` 单例防互踩；重型渲染/导出/AI 流式接口下沉至 `LongRunning` 专用线程防 `.NET 4.0 ThreadPool` 饥饿；`NanbeigeAiManager` 启动前按实时 `AvailRamMB` 动态选档并支持端口冲突自动重试；OneDrive 目录下自动将高频临时写入分流至 `%LOCALAPPDATA%\AISCAD\volatile_*`；支持单实例命名管道文件转交与 WinForms 降级即时释放 WebView2 内存。
- 前端体积与渲染流畅度：
  - 将 `2.88 MB` 的 `polyforkScadParts` 巨石拆分为 42 个按单零件懒加载模块（`polyforkParts/pf_*.ts`），拆出 `scadScadzAi` 与 `scadzArchiveCore` 彻底消除 `scadzProject` ↔ `scadScadzConverter` 循环依赖，并切断 `GLTF/USDZExporter`、`mcadSources`、`simGraphBuilder`、`cadExamples` / `transmissionCadExamples` / `exampleCurriculum`、`cadExporters`、剖切/测量/2D 草图面板与阵列几何操作的静态导入链，将主入口 `index-*.js` 从 `1,272.3 KiB` 进一步压降至 **`685.0 KiB`**（gzip `219.3 kB`，纳入 `<= 700 KiB` 构建门禁）。
  - 3D 视口悬停/几何推断与 10Hz 物理仿真遥测迁移至 `useSyncExternalStore` 叶子组件订阅；面板分隔条拖拽改为直接驱动 CSS 变量（拖拽全程 0 次 React 重渲染，松手一次性提交）；窗口最小化/隐藏（`visibilitychange`）时自动暂停 `requestAnimationFrame` 绘制循环；60Hz 力箭头引入 `ArrowHelper` 对象池并保护 Three.js 共享几何体不被误销毁；多零件装配引入 `MeshStandardMaterial` 与 `LineBasicMaterial` 材质池复用；修复 `$t` 动画播放循环，改为等待每帧编译完成后顺序推进。
- 本地 AI 前缀 KV 缓存、预热与几何闭环加固：
  - 系统提示词重构为跨 `scene` / `part` / `edit` / 模板模式 100% 恒定前缀（动态规范下沉至用户提示段），配合 `llama-server --cache-reuse 64`、`--slot-save-path` 与 `POST /api/ai/warmup` 弹窗打开后台预热，实现跨请求与跨修复轮次的零重复计算 KV 复用；实时遥测新增 `promptTokens`、`cachedTokens`、`predictedTokens` 与 `lastPromptTokPerSec`。
  - 新增按任务复杂度的自适应思考调度（`resolveTaskThinking`：居中平板、高置信已验证母版与直接编译行修复免除冗余 `<think>` 消耗，复杂自由零件/支架保留深度思考）、慢速 CPU 自适应紧凑提示（`lastPromptTokPerSec < 55` 或无 AVX2 自动裁剪检索上下文）、截断自动降级恢复、重复草稿升温重试，以及 `compilerVerified` / `geometryVerified` 双重校验分离。
  - 收紧编译后 STL 包络尺寸审计容差（从 `38% / 8 mm` 收紧至 `12% / 2 mm`，纯净回转体 `8% / 1.2 mm`），生产校验器新增基于欧拉示性数的三维拓扑亏格（Euler genus）通孔贯通性审计与并列 `union()+difference()` 诊断；修复内置模板库查询长度膨胀与裸数字噪音分，增加专用硬件生态词锁定（防止通用自定义尺寸支架/壳体被 NEMA17/面包板等标准件参数污染）；扩充至 **80 个** 留出（held-out）7 大品类黄金用例集 `tests/ai_eval/cases.jsonl` 与 `tests/run_ai_eval.mjs`。
- 工程底座与发布瘦身：引入根目录唯一 `VERSION` 真源、编译期嵌入 `build_meta.json`、`runtime.lock.json` 二进制 SHA-256 锁定清单、`BUILD.md` / `TESTING.md` 规范文档（内部设计稿归档至 `docs/`）、一键 `build.ps1`、分级测试运行器 `tests/run.ps1`、`tests/verify_021_optimizations.py` 及三路径（ASCII / 中文含空格 / 深层目录）解压安装端到端回归 `tests/verify_package_install.py`；精简冗余 DLL 与非力学版课件后，标准 Lite 包体积从 `123.1 MB` 降至 `106.0 MB`（Win7 兼容包从 `24.5 MB` 降至 `15.0 MB`）。
- 极限性能（前期累积）：
  - 消除 F5 渲染后主线程重复同步执行 `analyzeStlTelemetry` 造成的秒级卡顿与数百 MB 字符串垃圾回收；在 Web Worker 单遍解析中预计算包围盒、精确体积/表面积与零字符串 TypedArray 开放寻址拓扑审计（50 万面主线程阻塞从 `2,658 ms / 655 MB` 降至 `0 ms`，全量拓扑审计提速 `8.3×`）。
  - 多零件装配引入共享 GPU `BufferGeometry` 与 `EdgesGeometry` 池化（结合 `FinalizationRegistry` 自动释放显存），并对缺失零件按签名去重后 4 路并行编译、节流合并 React 刷新。
  - 7 个重型弹窗（AI 生成器、转换器、零件编辑器、Polyfork 库、关于页、速查表、教学窗口）改为按需懒加载并拆分 `three` / `react` vendor 包，主入口 JS 体积从 `2,262 kB` 降至 `1,297 kB`（缩减 `42.7%`）。
  - C# 冷启动将注册表文件关联移至后台线程并仅在路径变更时广播 `SHChangeNotify`；OpenSCAD Manifold 进程在 ≥4 线程 CPU 上保持 `Normal` 优先级以跑满 P-Core，高配机器解锁 3 路并发；`StlMesh.Load` 改为单遍 100 KB 分块直读（提速 `2.5×`），GLB 导出改为 64 KB 分块流式写出避免大对象堆双倍分配。
- 高负载与可靠性：原生渲染加入准入控制，超额请求返回 503 + Retry-After，前端自动退避重试；长耗时接口独立配额；排队任务可秒级取消；修复引擎启动异常时并发闸门泄漏；超时/繁忙不再回退界面线程 WASM；`crash.log` 2 MB 轮转与限流；文件替换自动重试。
- 新增自检与回归：`AISCAD.exe --selftest-webview`、`tests/verify_load_resilience.py`、`tests/inproc_host_harness.py`。
- SCAD → SCADZ 转化可靠性与通用性：
  - 兜底保护：拆解内部异常或任一零件未通过结构自检（括号/字符串/注释配平、入口模块存在、用户模块与函数依赖齐全）时，自动退回整体封装，不再中断转换或输出损坏工程；缺失依赖、无效入口等输入错误仍照常报错。
  - 语法不完整的脚本（未闭合括号、字符串、块注释，多余右括号）原样保留并在摘要中给出行号，不再被切成错误零件。
  - `!` 根修饰符：顶层唯一的 `!` 语句作为整个场景；嵌套或多个 `!` 整体保留，不再拆出实际不渲染的零件。
  - 重新打开导出的 `.scad` 时校验 `@scadz-part` 标记与装配语句是否一致；手工移动、增删语句后不再按过期标记还原而丢失修改。
  - 通用拆解：内联 `children(); mirror(...) children();` 等多实例包装模块（变换参数按定义处作用域折算为常量）；嵌套 `for` 在实例总数预算内逐层展开，并精确检查循环变量遮蔽；`rotate`/`mirror`/`color`/非零 `scale` 包裹的顶层差集参与布尔分配；位姿提取支持 `translate(v=...)`、`rotate(a=...)` 与标量 `rotate(z)`。
  - 新增 `tests/verify_scad_fuzz_corpus.mjs`（126 个语言特性用例、135 组参数组合，逐一做 OpenSCAD 几何对照）与 `tests/probe_scad_converter_reliability.mjs`（大文件、深层嵌套、畸形输入）。

## 0.2.0
- 品牌升级为 AISCAD（原 OpenSCAD 绿色版 2.0 后继），兼容旧 `.scadz` 与旧文件关联迁移。
- 安全与稳定：本地环回鉴权、路径沙箱、Job Object 内存上限、<2s 渲染取消、二进制大网格传输、前端看门狗。
- 精简发布包：移除未使用的 llama.cpp 工具与 Mesa 软件 GL。
- 发布合规：补全 EULA、隐私说明、GPL/Apache/MIT 许可证全文、SHA256 校验清单。