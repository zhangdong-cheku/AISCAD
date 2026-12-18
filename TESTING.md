# AISCAD 自动化测试与评测指南 (TESTING.md)

## 1. 分级测试入口

所有测试套件统一登记在 `tests/suites.json`，通过 `tests/run.ps1` 分级执行，测试产物统一写入 `$env:AISCAD_QA_DIR`（默认 `H:\ZDDISK2027\aiscad-work\artifacts\qa-runs\<version>_<timestamp>`）：

```powershell
# T0 快速冒烟（约 20s：TS 类型检查、CLI/WebView2 自检、核心几何/常量/FEM/AI 硬件档位、AI 留出语料门禁）
.\tests\run.ps1 -Tier smoke

# T1 发布回归（约 2 分钟：含 T0 + SCAD<->SCADZ 双向等价、126 项语法模糊语料、零 HTTP 安全沙箱、0.2.1 二进制协议、UI 冒烟）
.\tests\run.ps1 -Tier regression

# T2 高负载压力与安装包多路径验收（含并发准入压测、2500 件装配体语料、纯净/中文/空格/长路径解压自检）
.\tests\run.ps1 -Tier stress

# 单独运行指定套件
.\tests\run.ps1 -Suite verify-021-optimizations
```

## 2. 本地 AI 留出评测集 (`tests/ai_eval/cases.jsonl`)

评测集覆盖平板孔阵、回转衬套、支架角码、模板库标准件、自由外壳阀块、故障脚本修复、多部件组合等类别，所有题目均不出现在系统提示词中，并通过原生 OpenSCAD Manifold 编译 + 欧拉亏格（`genus = 1 - (V - E + F)/2`）+ 包围盒 + 体积区间做确定性机器断言：

```powershell
# 确定性黄金语料、欧拉亏格、生产尺寸审计器与静态系统前缀恒定性校验
node tests/run_ai_eval.mjs --verify-corpus

# 驱动真实生产 TypeScript generateScadCode + C# StudioServer + llama-server 端到端评测
node tests/run_ai_eval.mjs --live --stratified --limit 12 --out H:\ZDDISK2027\aiscad-work\artifacts\ai_eval_live.json
```
