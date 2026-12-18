# SCAD 转 SCADZ 的模块化拆解与验证

默认选择 `smart`。先看原脚本实际生成的装配，再按独立的模块调用拆件。要把一组特征永远当作一个零件，可以用 `atomicModules` 指定边界。只有模块定义的零件库，可用 `entryModules` 明确要提取哪些入口。

本次 [50 套逐项清单](SCADZ_50套验证/验证清单.md) 提供每套工程的下载链接、依赖数、实体数、切削体数和对照方式。原始 SCAD 未改动。

## 六个指定文件的复现

下表的数量是默认参数下的可选对象数。变化前后即使数量相同，独立编译、对象名称或几何也可能不同。六套均通过 OpenSCAD 求值后的几何树对照，119 个对象全部单独导出了有体积的 STL。

| 文件 | 修复前 | 修复后 | 主要问题及处理 |
|---|---:|---:|---|
| DOG_V100.scad | 18 | 18 | 保留舵机等重复实例及其变换，按实例验证零件源文件和重装结果。 |
| 整机_家庭助老机器人.scad | 21 | 18 | 按装配层级停止展开，保留驱动组件、减速组件的内部结构。 |
| MOOC2_TWOF - 副本.scad | 1 | 10 | 正确处理 `is_undef`、逻辑短路、库开关和外部舵机依赖，找到实际装配入口。 |
| 小墨_PETG_升降电机双排八孔版 - 副本.scad | 38 | 43 | 修复局部定义被搬到非法语法位置的问题，保留作用域，展开可独立调用的子装配。 |
| ESP32_S3_WROOM.scad | 1 | 13 | 选择有效分支，保留元件实例，避免把注释掉的调用当作摄像头名称。 |
| md300_parts.scad | 2 | 17 | 排除辅助模块、空占位和默认关闭的电池仓，按公开的零件入口提取。 |

`md300_parts.scad` 是零件库，没有顶层整机调用。测试基准显式调用了 17 个公开的 `part_*` 入口，清单在 [验证脚本](tests/verify_scad_assemblies.mjs) 的 `md300` 常量中。它们保留各自原点，可能重叠，转换器不会补造镜像零件或猜测装配位置。查看整机布局请打开 [md300_assembly.scadz](SCADZ_50套验证/md300_assembly.scadz)，该装配默认启用 12 个对象。

## 建模和调用示例

推荐一个零件一个模块，孔、倒角、凸包等特征放在零件内部。装配层只做实例化、变换和条件选择。用 `include` 加载尺寸或确实要执行的场景，用 `use` 引入模块和函数。示例使用两个外部文件，输出两件带孔支座。

```ts
import { scadToScadz, decomposeScadToDisassemblableDesign } from './cad/scadzProject'

const main = `
  include <config/dims.scad>
  use <parts/mount.scad>
  part_mount(width);
  translate([pitch, 0, 0]) part_mount(width);
`
const options = {
  fileName: 'pair.scad',
  granularity: 'smart' as const,
  strictDependencies: true,
  atomicModules: ['part_mount'],
  scadFiles: {
    'config/dims.scad': 'width = 18; pitch = 32;',
    'parts/mount.scad': `
      module part_mount(w = 16) {
        difference() {
          cube([w, 12, 4], center = true);
          cylinder(d = 4, h = 6, center = true, $fn = 32);
        }
      }
      part_mount(); // 该文件单独打开时的演示，use 不执行
    `,
  },
}
const result = decomposeScadToDisassemblableDesign(main, options)
console.log(result.summary, result.partSummaries)
const project = scadToScadz(main, options) // Uint8Array，按二进制保存为 pair.scadz
```

导入路径以 `studio/src` 下的调用文件为例。`decomposeScadToDisassemblableDesign` 用于检查方案，直接打包时只需调用 `scadToScadz` 一次。

| 场景 | 设置和边界 |
|---|---|
| 批量转换 | 提供 `scadFiles` 或同步回调 `resolveInclude(path)`，建议开启 `strictDependencies: true`。路径相对于入口文件所在目录，子文件内的 `../` 和 `./` 先按子文件目录归一化。映射表优先，回调可返回源码或空值。 |
| 依赖异常 | 严格模式遇到缺失、循环或超过 24 层的源码引用会抛出错误并列出引用链。宽松模式可保留未解析的引用并跳过已检测到的循环，迁移前应检查 `result.summary` 和导出文件。 |
| 选择零件库入口 | `entryModules: ['part_base', 'part_cover']` 覆盖自动场景选择。模块须可直接无参调用。有必填参数时，先写一个无参模块调用目标模块并传入参数。 |
| 拆得太细或太粗 | `atomicModules: ['gearbox']` 保护指定模块。`fine` 尝试更多可分支，`single` 整体封装。自动拆解的 `maxParts` 默认 64，可设 1 至 80，超量的实体合并保留。 |
| 孔与减料 | 默认 `holeMode: 'baked_in_parts'`。只有整个场景是一个可分配的差集时，才允许把切削体设为全局孔。多实体可用 `detachable_holes` 分离切削体。单实体加孔的顶层差集在预算内会自动分成一件实体和若干切削体，需整体移动时可用 `single`。 |
| 外部资源 | `resolveAssetPath` 可改写 STL、DXF、SVG 等资源路径。严格依赖检查针对 SCAD 源码，外部二进制资源仍需自行随项目提供。 |

## 拆解顺序与保守边界

1. **解析依赖和入口。** 缓存文件内容，区分路径相同的复用和不同目录下的同名文件。`use` 排除库演示场景，并为库内私有尺寸变量加独立前缀。已有 `@scadz-part` 的导出文件优先按标记恢复实例。无可执行场景时才尝试推断无必填参数的公开根模块，优先 `part_`。没有可调用入口则保留脚本。
2. **求值已知条件。** 按渲染模式 `$preview = false`，区分真、假和未知，处理可确定的条件、范围和列表循环。过滤关闭的显示分支，包括仅给子件着色的包装模块。未知表达式尽量留在原作用域，由 OpenSCAD 求值。
3. **按实例分组。** 实参在调用方作用域读取，局部变量和参数保留在私有模块里。遇到依赖 `children()`、局部函数或局部模块定义等无法可靠展开的结构，保留对应调用。递归和展开均有上限。不同位置的重复调用拥有独立 ID。
4. **保持布尔边界。** 避免把局部孔提升成会穿透其他零件的全局孔。满足条件时按 `(A ∪ B) − K = (A − K) ∪ (B − K)` 分配统一减料。复杂变换继续放在零件源码中，保留原脚本的细分参数，避免统一设置 `$fn` 改变曲面。
5. **封装和重开。** 每个 `parts/*.scad` 随附引用到的定义。`main.scad` 中写入重装代码及实例标记，以便再次导入时恢复名称、位置、旋转和孔属性。重新打开时会校验标记与装配语句是否逐条一致，手工移动、增删语句后标记作废，按普通脚本重新拆解，不会丢失修改。
6. **自检与兜底。** 语法不完整的脚本原样保留并报告行号。顶层唯一的 `!` 语句视为整个场景，其他 `!` 用法整体封装。每个零件生成后检查括号配平、入口模块和依赖定义，任一失败或拆解内部异常时退回整体封装；缺失依赖、无效入口等输入错误照常抛出。

### 通用拆解规则补充

- 多实例包装模块（无参数、每条语句是内置变换链并以 `children();` 结尾，如 `children(); mirror([0,1,0]) children();`）展开为独立实例。变换参数在包装模块的定义作用域中折算为常量，调用方的同名局部变量不会改变它。
- 嵌套 `for` 在实例总数不超过 12 时逐层展开。循环体内重新绑定同名变量（内层 `for`/`let`、同名命名实参、函数字面量参数）时不展开。
- `rotate`、`mirror`、`color`、`render` 和非零 `scale` 包裹的顶层差集同样按布尔分配规则拆分，依据 `T(A − K) = T(A) − T(K)`。
- 位姿提取识别 `translate(v=...)`、`rotate(a=[...])` 和标量 `rotate(z)`；轴角形式 `rotate(a, v)` 留在零件内部。

## 重跑测试

在项目根目录运行。需要已安装的 `studio/node_modules`、随项目提供的 `runtime/OpenSCAD/openscad.com`、桌面程序和本机样本目录。机器上的原始文件位置及依赖表见 [测试清单源码](tests/verify_scad_assemblies.mjs)，[12 套多文件案例](tests/scad_multifile_cases.mjs) 自带全部 SCAD 文本。

```powershell
node tests/verify_scad_constants.mjs
node tests/verify_scad_scadz_converter.mjs
node tests/verify_scad_assemblies.mjs --required --stl
node tests/verify_scad_assemblies.mjs --full --stl
node tests/verify_scad_fuzz_corpus.mjs            # 126 个语言特性用例的几何对照与可靠性约定
node tests/probe_scad_converter_reliability.mjs   # 大文件、深层嵌套、畸形输入的耗时与降级
```

`verify_scad_fuzz_corpus.mjs` 对每个用例检查：转换不抛错、ID 唯一、导出后按标记无损重开、每个零件在独立作用域中非空且不新增 OpenSCAD 警告、几何与原脚本一致（CSG 对照，3D 场景可退回 STL 数值对照）。`--only 名称` 只跑单个用例。

`--required` 强制六个指定文件齐全，`--full` 强制全部 50 套齐全。`--stl` 增加逐对象 Manifold 导出。要保存本次通过的工程，可在最后一条命令追加 `--out-dir "SCADZ_新一轮验证"`，请使用新目录，脚本拒绝覆盖同名文件。

**通过标准**包括归档内容、ID 唯一性、重新导入后的位姿与属性、去掉原依赖目录后的独立编译以及装配几何对照。多文件项目还比较文件映射和解析回调两条路径。遇到 OpenSCAD 警告、错误、空网格或体积异常会失败。

- 44 套通过归一化 CSG 对照。比较几何调用、变换矩阵、布尔层级与重复实例，数值容差 `1e-6`。忽略颜色和仅预览的背景，合并透明分组。
- 6 套因布尔表达式重排等原因使用 STL 数值对照。比较包围盒、尺寸、质心和体积。坐标容差为 `0.0001 mm + 轴向尺寸 × 1e-6`，体积容差为 `max(1e-6 mm³, 原体积 × 1e-5)`。这一级不能证明每个局部曲面完全一致。
- 50 套覆盖 TypeScript 的 `scadToScadz`。桌面 C# 命令行另对指定六套做了检查。默认参数的通过结果不覆盖所有自定义参数、动态动画帧、颜色一致性或制造可行性。
