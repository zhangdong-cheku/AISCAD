<div align="center">

# AISCAD

**用代码设计可以动起来的机器**  
参数化三维 CAD 建模 · `.scadz` 多零件拆装装配 · 刚体运动与接触物理仿真 · 有限元强度分析 · 离线 AI 参数化生成

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](./LICENSE)
[![Version](https://img.shields.io/badge/Version-0.3.0-2563eb.svg)](./VERSION)
[![Platform](https://img.shields.io/badge/Platform-Windows%2010%20%2F%2011%20%7C%20Win7%20Compat-0f766e.svg)](#绿色免安装版快速开始)
[![Engine](https://img.shields.io/badge/Geometry-OpenSCAD%20Manifold-7c3aed.svg)](#系统架构)

**简体中文** | [English](./README_EN.md)

</div>

---

![AISCAD 四自由度机械臂参数化装配工作台](./docs/screenshots/01-studio-hero-zh.png)

## 项目简介

**AISCAD** 是一款面向机械结构设计、机器人具身机构开发与工程教学的开源参数化三维 CAD 与物理仿真一体化工作台（由 **墨刻具身工场 · 张工的车库 · [MOOC2.AI](https://mooc2.ai)** 出品，按 **[MIT + NO CLAUDE (MITNC-1.0)](./LICENSE)** 协议开源）。

软件采用 **零本地网络端口的进程内 WebView2 虚拟主机架构**，将原生 C++ **OpenSCAD Manifold** 高速布尔几何内核、**`.scadz` 单文件多对象可拆装工程格式**、**MuJoCo / Rapier** 机械传动与刚体动力学仿真、体素化 **有限元受力强度估算（FEM）** 以及内置离线 C++ **`Nanbeige4.3-3B` 参数化代码大模型管线** 融合在免安装绿色单目录中，双击即可运行。

---

## 核心特性

- **多零件可拆装参数化装配（`.scadz` ⇄ `.scad` 双向无损转换）**：打破传统单脚本不可选中子零件的限制，打开任意 `.scad` 自动按语法树与布尔分配律拆解为可独立点选、染色、拖拽配合与三维爆炸图拆装的零件组，亦可一键导出为 100% 标准单文件 `.scad`。
- **双内核机械运动与物理仿真**：内置 **Rapier** 刚体机构动力学与 **MuJoCo** 精密齿轮/同步带/丝杠/万向节接触传力求解器，支持旋转舵机、步进电机、磁吸执行器及关键帧时序控制。
- **有限元受力与安全系数校核（FEM）**：直接在三维视口拾取固定支座端面与载荷矢量（集中力、均布压强、扭矩、自重过载），实时查看等效应力（von Mises）、位移变形云图与屈服安全系数。
- **本地离线 AI 参数化建模与拓扑闭环自检**：内置 **5,799+ 跨领域标准机械件参数化代码库**，支持原生 C++ `llama-server`（Vulkan / AVX2 / DFlash2 加速，前缀 KV 缓存复用）与外部 OpenAI 兼容接口；自动对生成网格执行 **Manifold 编译校验、三维包络尺寸审计、悬空孤岛检测与欧拉示性数（Euler Genus）通孔贯通性校验**。
- **中英文双语自适应与实时无刷新切换**：默认自动跟随操作系统语言环境，支持在工作台顶栏、`语言 (L)` 菜单或设置页一键切换简体中文与英文界面。
- **纯净绿色便携与零端口安全宿主**：免安装、免管理员权限；启动自动绑定 `.scad` 与 `.scadz` 双击关联；不开启任何本地 TCP 监听端口，支持 256 MB 级大网格零 Base64 二进制流直传、SHA-256 自动保存去重与 30 秒无响应心跳看门狗。
- **全格式工业与三维打印导出**：支持导出 `.scadz`、`.scad`、`.stl`（二进制 / ASCII）、`.3mf`、`.glb`、`.gltf`、`.usdz`、`.obj`、`.ply`、`.off`、`.amf`、`.wrl`、`.dxf`、`.svg`、`.csg` 与高清视口截图 `.png`。

---

## 软件界面截图

### 1. 中英双语自适应界面（英文模式与万向节传动机构）
![AISCAD 英文界面与万向节机构](./docs/screenshots/02-studio-english-ui.png)

### 2. SCAD ⇄ SCADZ 多对象自动拆解与三维轴向爆炸预览
![SCAD 转 SCADZ 多对象拆解与爆炸视图](./docs/screenshots/03-scad-decomposer-exploded.png)

### 3. 刚体物理与多轴机器人时序搬运仿真
![三轴龙门搬运机器人运动物理仿真](./docs/screenshots/04-physics-motion-sim.png)

### 4. 机械有限元受力强度与应力变形云图（FEM）
![有限元受力强度与等效应力云图](./docs/screenshots/05-fem-stress-analysis.png)

### 5. 本地原生 C++ 大模型参数化建模与 5,799+ 标准件代码库
![本地离线 AI 参数化建模与标准件模板库](./docs/screenshots/06-ai-parametric-modeling.png)

---

## 绿色免安装版快速开始

本开源包已在 [`releases/`](./releases) 目录随附编译打包完成的**绿色可执行文件包**（也可在 GitHub Releases 页面下载）：

| 发布包 | 适用系统 | 说明 |
|---|---|---|
| `releases/AISCAD_v0.3.0_Win10_Win11_Portable_Lite.zip` | Windows 10 (1809+) / Windows 11 x64 | **推荐标准绿色包（约 107 MB）**：内置原生 OpenSCAD Manifold 几何引擎、`BOSL2`/`MCAD` 标准库、WebView2 加载器及原生 `llama-server` 推理运行时（GGUF 离线权重可按需一键下载或配置远程 API）。 |
| `releases/AISCAD_v0.3.0_Win7_Compat_Portable_WASM.zip` | Windows 7 SP1 / 8.1 / 轻量环境 | **超轻量兼容绿色包（约 15 MB）**：内置 WebAssembly 几何内核与完整三维装配/仿真工作台。 |

### 运行步骤
1. 使用 [`releases/SHA256SUMS.txt`](./releases/SHA256SUMS.txt) 校验压缩包完整性后，将压缩包完整解压到任意可写目录。
2. 双击运行 **`AISCAD.exe`**（首次启动自动在当前用户下绑定 `.scadz` 与 `.scad` 文件双击关联，无需管理员权限）。
3. 常用命令行参数：
   ```powershell
   AISCAD --version                             # 查看 OpenSCAD / AISCAD 版本与硬件诊断 (-v / --version)
   AISCAD --help                                # 查看全量 OpenSCAD 兼容命令行参数 (-h / --help)
   AISCAD --selftest                            # 运行几何引擎与格式自检
   AISCAD --safe-mode                           # 安全模式启动（跳过显卡探测与重型后台任务）
   AISCAD 模型.scad                             # 打开 .scad 自动分割导入（若分割失败则自动整体导入）
   AISCAD -o out.stl -D w=60 in.scad            # 100% 兼容原生 OpenSCAD 全部命令行指令与标准输入输出
   AISCAD --associate                           # 关联 .scad / .scadz / .csg 文件到 AISCAD
   AISCAD --shortcut                            # 创建 AISCAD 桌面快捷方式
   ```

---

## 系统架构

```text
AISCAD/
├── src/OpenScadGreen/       # .NET Framework 4.0 原生桌面宿主（零端口 WebView2 COM 虚拟主机、
│                            # 二进制文件流沙箱、OpenSCAD 子进程池与作业内存守护、本地 AI 进程管理）
├── studio/                  # React 18 + Three.js + Monaco + TypeScript 前端三维工作台
│   └── src/cad/             # SCAD⇄SCADZ 双向拆解器、参数定制器、MuJoCo/Rapier 仿真、体素 FEM、
│                            # 双语自适应引擎 (i18n + 懒加载词典)、AI 规格合成与欧拉亏格几何校验器
├── tests/                   # 分级自动化测试门禁（smoke / regression / stress）与 80 例留出 AI 评测集
├── docs/                    # 格式规范、模块拆解设计文档、测试报告与高清软件截图
├── releases/                # 免安装绿色可执行文件压缩包、SHA256 校验清单与版本清单
├── build.ps1                # 一键前端构建 + C# 编译 + 自动化回归测试 + 绿色包打包流水线
└── LICENSE                  # MIT + NO CLAUDE (MITNC-1.0) 许可证
```

---

## 从源码构建与测试

### 环境要求
- **操作系统**：Windows 10 (1809+) 或 Windows 11 x64
- **前端工具链**：Node.js 20+ 与 npm
- **桌面宿主编译器**：Windows 系统自带 `.NET Framework 4.0` 编译器（`C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe`，无需安装庞大 IDE）
- **自动化脚本**：Python 3.10+

### 构建命令
```powershell
# 1. 安装前端依赖并构建工作台（含 TypeScript 严格检查与 <= 700 KiB 主包预算校验）
cd studio
npm install
npm run build
cd ..

# 2. 编译 C# 原生桌面宿主 AISCAD.exe
.\build-net4.ps1

# 3. 运行一键全流程构建、分级回归测试与便携包打包
.\build.ps1 -TestTier smoke -Variant All
```

更多构建细节请参阅 [BUILD.md](./BUILD.md)，分级测试与 80 例 AI 几何评测集说明请参阅 [TESTING.md](./TESTING.md)。

---

## 开源协议与第三方致谢

- **MIT + NO CLAUDE (MITNC-1.0) 协议**：本仓库中的 AISCAD 原创源代码（`src/OpenScadGreen/` C# 桌面宿主、`studio/` 前端工作台、`.scadz` 格式与语法树拆解引擎、AI 建模规格合成与三维拓扑审计管线以及构建测试脚本）基于 **[MIT + NO CLAUDE License (MITNC-1.0)](./LICENSE)**（SPDX: `LicenseRef-MITNC-1.0`）开源。
- **第三方开源组件**：`releases/` 绿色可执行包中随附的独立第三方运行时与几何库（如以独立未修改子进程方式调用的 [OpenSCAD](https://openscad.org/) `GPL-2.0-or-later`、[llama.cpp](https://github.com/ggml-org/llama.cpp) `MIT`、[MuJoCo](https://mujoco.org/) `Apache-2.0`、[Three.js](https://threejs.org/) `MIT`、[BOSL2](https://github.com/BelfrySCAD/BOSL2) `BSD-2-Clause`、[MCAD](https://github.com/openscad/MCAD) `LGPL-2.1`）各自保留并遵循其原始开源许可证，完整许可证文本与源码获取说明见 [THIRD_PARTY_NOTICES.txt](./THIRD_PARTY_NOTICES.txt) 与 [`licenses/`](./licenses) 目录。
