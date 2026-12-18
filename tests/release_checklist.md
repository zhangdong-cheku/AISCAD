# AISCAD 0.2.0 发布前验收与故障注入清单

出品：墨刻具身工场 · 张工的车库 (`MOOC2.AI`)

## 一、一键自动化回归命令

在项目根目录依次执行：

```powershell
# 1. 编译前端工作台与 .NET 4.0 桌面宿主 AISCAD.exe
Set-Location studio
.\node_modules\.bin\tsc.cmd --noEmit
npm run build
Set-Location ..
powershell -ExecutionPolicy Bypass -File .\build-net4.ps1

# 2. 0.2 版品牌、关于页、本地服务鉴权、54.8MB 二进制大网格传输、<2s 取消渲染及界面验证
python -X utf8 tests/verify_02_release.py

# 3. 超大模型与 2,500 件多实例装配负载压力测试语料
node tests/stress_corpus.mjs

# 3b. 宿主高负载与可靠性：并发渲染准入/503 退避、控制面延迟、排队任务取消、全部取消无孤儿进程
python -X utf8 tests/verify_load_resilience.py

# 4. 原有几何、SCAD⇄SCADZ 转换、仿真与硬件策略回归
node tests/verify_studio.mjs
node tests/verify_scad_constants.mjs
node tests/verify_scad_scadz_converter.mjs
python -X utf8 tests/scad_converter_ui_smoke.py
python -X utf8 tests/studio_smoke.py sim fem
powershell -ExecutionPolicy Bypass -File .\tests\profiles.ps1

# 5. 生成裁剪后的 0.2 标准便携包与 Win7 兼容包
python -X utf8 tests/pack_portable.py
python -X utf8 tests/pack_portable.py --win7-compat
```

## 二、P0 防崩溃与安全项逐条核验表

| 编号 | 保护项 | 自动化/手动验收方式 | 通过标准 |
|---|---|---|---|
| P0-1 | Win32 Job Object 内存上限与进程生命周期绑定 | `verify_02_release.py` 检查 `peakMemoryMB > 0`；任务管理器强杀 `AISCAD.exe` | 无残留 `openscad.com`/`openscad.exe`/`llama-server.exe` |
| P0-2 | 二进制流 `/api/blob/<id>` 网格传输与分级上限 | `verify_02_release.py` 渲染 S1（500 球，115 万面，54.8 MB STL） | 零 Base64 序列化错误，完整校验 57,500,084 字节 |
| P0-3 | 渲染进度与 `< 2s` 取消机制 | `verify_02_release.py` 启动 S2（3,000 球）后调用 `/api/openscad/cancel` | 2 秒内中止并返回 `cancelled=true`，无孤儿进程 |
| P0-4 | 8 GB 内存调度器与空闲 AI 卸载 | `MemoryGovernor.cs` + `NanbeigeAiManager.cs` | ≤8 GB 默认不自动下模型/不并发渲染；渲染时自动释放空闲 AI |
| P0-5 | 零 HTTP 进程内通信与路径读取沙箱 | `verify_02_release.py` 检查 0 监听 TCP 端口、`--selftest-webview`、跨源拦截、读 `C:\Windows\win.ini` | 0 个监听端口；跨源/越权读写均返回 403，合法内置示例返回 200 |
| P0-6 | 请求体 256 MB 上限 | `verify_02_release.py` 发送 300 MB `Content-Length` | 立即返回 HTTP 413，宿主不分配超大缓冲 |
| P0-7 | STL 解析与大脚本拆解移入 Web Worker | `stlMesh.worker.ts`、`scadConverter.worker.ts` | 超时自动 `terminate()`，主线程不冻结 |
| P0-8 | 视口三角面预算降级与大文件编辑器保护 | `performanceProfile.ts`、`ScadEditor.tsx` | >12 万面自动跳过 `EdgesGeometry`；>240 万面采样显示；>2 MB 关闭折叠高亮 |
| P0-9 | 前端 5 秒心跳与 30 秒无响应看门狗 | `StudioHostForm.cs` + `main.tsx` | 前端主线程阻塞 >30s 时顶部弹出原生黄条，支持一键重载恢复自动备份 |
| P0-10 | 发布版默认关闭 DevTools | `WebView2NativeHost.cs` | 默认关闭 F12/DevTools，仅 `--devtools` 或 `AISCAD_DEVTOOLS=1` 时开启 |
| P0-11 | 渲染准入控制与排队任务可取消 | `verify_load_resilience.py` 16 路并发渲染 + 取消排队任务 | 超额请求返回 503 + `Retry-After`（无 500/挂起）；排队任务 <3s 取消；控制面往返 <1.5s；无孤儿进程 |

## 三、品牌、关于页与合规核验

- [x] 主程序名 `AISCAD.exe`，快捷方式 `AISCAD.lnk`，文件关联 `AISCAD.scadz` / `AISCAD.scad`（自动兼容迁移旧 `OpenSCADGreen.*`）。
- [x] `.scadz` 内部 `manifest.format` 保持 `openscad-green-scadz` 不变，新增 `generator: "AISCAD 0.2.0"`，新旧双向兼容。
- [x] 三处关于入口（工作台“帮助 → 关于 AISCAD”、轻量模式“帮助 → 关于”、`AISCAD.exe --version`）均展示「墨刻具身工场 · 张工的车库 出品 · MOOC2.AI」。
- [x] 根目录及发布包附带 `THIRD_PARTY_NOTICES.txt` 与 `licenses/README.txt`，完整声明 OpenSCAD GPL-2.0+ 及源码获取方式。
