# AISCAD 构建与打包指南 (BUILD.md)

## 1. 环境与目录布局

- **源码仓库根目录**：轻量纯源码（Git 跟踪 `< 35 MB`，无大二进制与构建产物）。
- **外部工作与产物目录**（同盘非 OneDrive 路径 `H:\ZDDISK2027\aiscad-work`）：
  - `runtime\`：原生运行时（通过 NTFS 目录联接 `openscad2027\runtime` 链回仓库，哈希锁见 `runtime.lock.json`）。
  - `models\`：本地 `Nanbeige4.3-3B-Q4_K_M.gguf` 与 `Dflash2` 草稿权重（`PortablePaths.ExternalModelsDir` 自动探测）。
  - `releases\dist\`：便携版 `.zip`、`SHA256SUMS.txt` 与 `release.json` 输出目录。
  - `artifacts\qa-runs\`：分级自动化测试日志与 `summary.json`。
- **工具链依赖**：
  - Windows `.NET Framework 4.0` 自带编译器：`C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe`
  - Node.js `>= 20` + `npm`
  - Python `>= 3.10`（用于打包与宿主协议/几何回归测试）

## 2. 版本单一真源

根目录 `VERSION` 文件为全仓唯一版本号来源：
- `build-net4.ps1` 自动读取 `VERSION` 与当前 Git commit SHA，生成 `src/OpenScadGreen/AppInfo.Version.g.cs` 并将 `build_meta.json` 作为嵌入资源编译进 `AISCAD.exe`。
- `studio/vite.config.ts` 自动读取 `VERSION` 并注入编译期常量 `__APP_VERSION__`。
- `tests/pack_portable.py` 读取 `VERSION` 命名发布包并写入 `data/build_meta.json` 与 `release.json`。

## 3. 一键构建命令

在 PowerShell 5.1 中执行：

```powershell
# 仅构建前端与 AISCAD.exe 并跑 smoke 门禁（不打 zip）
.\build.ps1 -TestTier smoke -Variant None

# 构建 + 全量回归门禁 + 生成 Win10/11 Lite 与 Win7 兼容双发布包
.\build.ps1 -TestTier regression -Variant All
```

### 常用参数
- `-TestTier`：`none` | `smoke` | `regression` | `stress`（默认 `smoke`）
- `-Variant`：`None` | `Lite` | `Win7` | `All`（默认 `None`）
- `-MainChunkBudgetKB`：前端主入口 `studio/dist/assets/index-*.js` 体积上限门禁（默认 `700` KiB）
- `-OutDir`：自定义发布包输出路径（默认自动输出至 `H:\ZDDISK2027\aiscad-work\releases\dist`）
