# SCADZ 格式规范

适用于 **OpenSCAD 绿色版 / OpenSCADGreen** 的 `openscad-green-scadz`，文件格式版本 **1**。本文按本仓库 2026-12-16 的 TypeScript 工作台和 C# 桌面实现编写。离开本仓库也可以直接使用第 2 节的 Python 程序生成文件。

> **给生成器的核心规则**　把零件定义和实例表作为同一份数据源，由程序同时生成 `design.json`、`main.scad` 和 `parts/` 中的文本。Studio 编辑装配时优先读 `design.json`，原生命令行渲染时读 `main.scad`。两者必须表达同一件模型。

本文的“必须”指新生成、可跨这两个入口使用的文件。“建议”用于提高可移植性和编辑体验。“兼容读取”描述现有软件对旧文件的处理。只要某个读取器能打开，并不代表文件满足新写入要求。

| 要做的事 | 阅读位置 |
|---|---|
| 让 AI 交付一个可以直接打开的二进制工程 | [1. 生成约定](#quick) · [2. 完整 Python 生成器](#python) |
| 自己实现写入器或读取器 | [3. ZIP 容器](#container) · [4. manifest.json](#manifest) · [5. design.json](#design) |
| 设计可移动的多零件装配 | [6. 实例与零件](#placement) · [7. 主脚本与标记](#scene) · [8. 多文件与预览](#assets) |
| 配置施加力、机械运动仿真或有限元强度校核 | [9. 旧图元](#shapes) · [10. 机械运动与施力仿真](#simulation) · [11. 有限元强度仿真](#fem) |
| 构建多工况、多物理场及自定义扩展仿真 | [12. 工程材料与可扩展多物理场框架](#extensible-sim) |
| 集成现有软件和验证结果 | [13. 读写差异与接口](#api) · [14. 验收与排错](#check) · [15. 实现依据](#code) |

<a id="quick"></a>

## 1. 供 AI 直接使用的生成约定

### 1.1 可复制的任务提示

```text
请用 OpenSCADGreen SCADZ v1 生成一个可编辑、可逐件移动的装配工程。
按下列设计需求建立零件和实例，几何尺寸用 mm，角度用度，Z 轴向上。
每种零件定义一次带参数的 OpenSCAD 模块，重复安装的零件各有唯一 ID。
在局部坐标建模，把安装位置和旋转写入实例。只影响一个零件的孔在模块内切除。
用程序生成实际的 .scadz 二进制 ZIP32 文件，采用 Store，文件名和文本用 UTF-8。
根目录含 manifest.json、design.json、可独立编译的 main.scad，另有 parts/<file>。
manifest.format 为 openscad-green-scadz，version 为数字 1。
design 使用 script=null、shapes=[]，写出 placements 和 parts。
每个 placement 都要有 id、file、label、source、call、x、y、z、hole，
建议同时写 rx、ry、rz、color。同文件的所有 source 必须相同。
在 main.scad 中为每个实例写一个匹配的 // @scadz-part 单行 JSON 标记。
如需附带仿真或强度分析，可在 design.json 同级写入 materials、simCase（含外力 forces、弹簧 springs、物理材质 partMaterials）、
femCase（含多支座 supports、多载荷 loads、体积载荷 bodyLoad、屈服强度 yieldStrength）以及可扩展多工况容器 simulations。
用同一份结构化数据生成各个副本，检查 ZIP、JSON、实例数量、引用和装配几何。
能执行代码时交付实际文件。仅能输出文本时交付完整可运行的 Python 生成程序。
设计需求由此处补充，包括尺寸、零件数量、装配位置、可调参数和文件名。
```

### 1.2 先决定工程形态

| 目标 | `script` | `placements` | `parts` | `main.scad` |
|---|---|---|---|---|
| 多件独立选择、拖动、旋转、拆装 | `null` | 每个实例一项 | 建议每种源码一项 | 内联模块定义及总装调用 |
| 一个可独立移动的参数化零件 | `null` | 一项 | 一项 | 模块定义、标记、调用 |
| 只保存一段完整脚本 | 完整脚本字符串 | `[]` | 无外部文件时 `[]` | 与脚本一致 |
| 有仿真或有限元输入 | 通常 `null` | 与几何对应 | 同上 | 仍需表达初始静态几何 |

新工程统一写 `shapes: []`。普通装配优先采用前两种。一个模块里即使有多个互不相连的实体，工作台也只给这个实例一个可选对象。要分别移动，应给它们各自的实例。

**最小脚本工程**只需第 4 节所示结构的 `manifest.json`、以下 `design.json` 和内容为 `cube([20, 12, 4]);` 加换行的 `main.scad`。把清单标题也设为“方块”。普通 Studio 打开这种工程时会把脚本包装成一个元件。

```json
{
  "title": "方块",
  "shapes": [],
  "placements": [],
  "parts": [],
  "script": "cube([20, 12, 4]);\n"
}
```

<a id="python"></a>

## 2. 完整 Python 生成器

下面的代码可以直接保存为 `make_scadz.py`。使用 Python 3.9 或更新版本的标准库，运行 `python make_scadz.py`，在当前目录生成 `twin_support.scadz`。也可以运行 `python make_scadz.py my_design.scadz` 指定新文件名。示例采用独占创建，已有同名文件时会停止。

示例模型为 60 × 24 × 4 mm 底板和两件 16 × 12 × 12 mm 支座。两个支座共用一份零件源码，右侧绕 Z 轴转 90°。两个直径 4 mm 的切削圆柱贯穿底板和支座。**预期有 3 种零件定义、5 个可选对象、3 个实体、2 个切削体、6 个 ZIP 条目**。外包尺寸为 60 × 24 × 16 mm。贯穿孔在装配坐标系中固定，示例特意使用全局减料来展示这个行为。

修改 `title`、`modules` 和 `rows` 即可替换模型。示例约定每个文件只有一个对外入口，文件主名与入口模块名相同。参数串是由作者提供的可信 OpenSCAD 代码。生产系统应由允许的参数名和已检查的数值构造参数串。

```python
import io
import json
import math
import re
import sys
import zipfile
from datetime import datetime, timezone
from pathlib import Path

title = "双支座与贯穿孔"
output = Path(sys.argv[1] if len(sys.argv) > 1 else "twin_support.scadz")

# 键是入口模块名。定义使用局部坐标，不在模块外执行演示调用。
modules = {
    "demo_base": """module demo_base(w=60, d=24, h=4) {
  cube([w, d, h], center=true);
}""",
    "demo_post": """module demo_post(w=16, d=12, h=12) {
  cube([w, d, h], center=true);
}""",
    "demo_bore": """module demo_bore(d=4, h=20) {
  cylinder(d=d, h=h, center=true, $fn=64);
}""",
}

# 实例 ID、模块名、标签、实参、平移、旋转、颜色、是否为全局切削体
rows = [
    ("base", "demo_base", "底板", "w=60,d=24,h=4",
     (0, 0, 2), (0, 0, 0), "#406B93", False),
    ("left", "demo_post", "左支座", "w=16,d=12,h=12",
     (-18, 0, 10), (0, 0, 0), "#DB8C32", False),
    ("right", "demo_post", "右支座", "w=16,d=12,h=12",
     (18, 0, 10), (0, 0, 90), "#3C9D81", False),
    ("bore_l", "demo_bore", "左贯穿孔", "d=4,h=20",
     (-18, 0, 8), (0, 0, 0), "#888888", True),
    ("bore_r", "demo_bore", "右贯穿孔", "d=4,h=20",
     (18, 0, 8), (0, 0, 0), "#888888", True),
]

def check(ok, message):
    if not ok:
        raise ValueError(message)

def dump(obj, pretty=False):
    return json.dumps(obj, ensure_ascii=False, allow_nan=False,
                      indent=2 if pretty else None,
                      separators=None if pretty else (",", ":"))

def vec(v):
    check(len(v) == 3 and all(type(n) in (int, float) and math.isfinite(n)
                              for n in v), "无效的三维向量")
    return dump(list(v))

check(output.suffix.lower() == ".scadz", "输出名应以 .scadz 结尾")
check(title.strip() and "\n" not in title and "\r" not in title, "标题须为一行")
check(len({k.casefold() for k in modules}) == len(modules), "文件名冲突")
sources = {}
for name, body in modules.items():
    check(re.fullmatch(r"[A-Za-z_][A-Za-z_0-9]*", name), "非法模块名")
    check(re.search(r"\bmodule\s+" + re.escape(name) + r"\s*\(", body),
          "模块名与定义不符")
    sources[name + ".scad"] = "// @scadz-component\n\n" + body.strip() + "\n"

placements = []
used = set()
for uid, name, label, args, xyz, rot, color, hole in rows:
    check(isinstance(uid, str) and uid.strip() and uid not in used, "无效或重复 ID")
    check(isinstance(label, str) and label.strip(), "缺少零件标签")
    check(name in modules and type(hole) is bool, "模块或孔属性错误")
    check(re.fullmatch(r"#[0-9A-Fa-f]{6}", color), "颜色须为 #RRGGBB")
    vec(xyz)
    vec(rot)
    used.add(uid)
    file = name + ".scad"
    placements.append({
        "id": uid, "file": file, "label": label, "source": sources[file],
        "call": f"{name}({args});", "x": xyz[0], "y": xyz[1], "z": xyz[2],
        "rx": rot[0], "ry": rot[1], "rz": rot[2], "color": color, "hole": hole,
    })

manifest = {
    "format": "openscad-green-scadz", "version": 1, "title": title,
    "savedAt": datetime.now(timezone.utc).isoformat(
        timespec="milliseconds").replace("+00:00", "Z"),
    "colorScheme": "cornfield",
}
design = {
    "title": title, "shapes": [], "script": None, "placements": placements,
    "parts": [{"file": f, "source": s} for f, s in sources.items()],
}

def group(items):
    lines = ["union() {"]
    for p in items:
        marker = {k: v for k, v in p.items() if k != "source"}
        lines.append("  // @scadz-part " + dump(marker))
        pos = vec([p[k] for k in ("x", "y", "z")])
        rot = vec([p[k] for k in ("rx", "ry", "rz")])
        tint = "" if p["hole"] else "color(" + dump(p["color"]) + ") "
        lines.append(f"  translate({pos}) rotate({rot}) {tint}" + p["call"])
    return "\n".join(lines + ["}"])

solids = [p for p in placements if not p["hole"]]
holes = [p for p in placements if p["hole"]]
check(solids, "至少需要一个实体")
scene = group(solids)
if holes:
    scene = "difference() {\n" + scene + "\n" + group(holes) + "\n}"
main = "\n\n".join(body.strip() for body in modules.values()) + "\n\n" + scene + "\n"

# 先在可寻址的内存流写 ZIP，让本地文件头带上实际长度与 CRC。
texts = {
    "manifest.json": dump(manifest, True) + "\n",
    "design.json": dump(design, True) + "\n",
    "main.scad": main,
    **{"parts/" + name: src for name, src in sources.items()},
}
entries = {k: v.encode("utf-8") for k, v in texts.items()}
check(len(entries) <= 512 and sum(map(len, entries.values())) <= 32 * 1024**2,
      "超过 Studio 读取限制")
buf = io.BytesIO()
with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_STORED, allowZip64=False) as z:
    for name, data in entries.items():
        z.writestr(name, data)

# 写盘前重新解析，核对所有冗余表示。
with zipfile.ZipFile(buf, "r") as z:
    check(z.testzip() is None, "CRC 校验失败")
    check(z.namelist() == list(entries), "ZIP 条目异常")
    check(all(i.compress_type == 0 and not (i.flag_bits & 9)
              for i in z.infolist()), "压缩、加密或数据描述符不兼容")
    d = json.loads(z.read("design.json"))
    check(d == design and json.loads(z.read("manifest.json")) == manifest, "JSON 不一致")
    markers = [json.loads(m) for m in re.findall(
        r"^\s*// @scadz-part (.+)$", z.read("main.scad").decode("utf-8"), re.M)]
    expected = [{k: v for k, v in p.items() if k != "source"} for p in solids + holes]
    check(markers == expected, "装配标记不一致")
    for p in d["placements"]:
        check(z.read("parts/" + p["file"]) == p["source"].encode("utf-8"),
              "零件源码不一致")

with output.open("xb") as f:
    f.write(buf.getvalue())
print(output, "实体", len(solids), "切削体", len(holes), "字节", len(buf.getvalue()))
```

此程序检查打包和冗余数据的一致性。它没有内置 OpenSCAD 解释器。替换模型后仍需按第 13 节验证源代码、单件和总装。文件名只用 ASCII 时，Python 的 ZIP 库通常不设置 UTF-8 文件名标志，此时文件名字节与 UTF-8 一致，两个读取器均可识别。

<a id="container"></a>

## 3. ZIP 容器与编码

### 3.1 文件布局

扩展名为 `.scadz`，Windows 文件关联的 MIME 为 `application/x-openscad-scadz`。文件从第一个字节开始就是普通 ZIP 归档。不要在它前面加 JSON、说明文字、BOM 或自解压头。网络返回文件时直接传输二进制字节。若传输层使用 Base64，落盘前必须解码。

```text
twin_support.scadz
├── manifest.json
├── design.json
├── main.scad
├── parts/
│   ├── demo_base.scad
│   ├── demo_post.scad
│   └── demo_bore.scad
├── sim/
│   └── modal_study_01.json   可选，大型多物理场输入曲线、网格场或外部求解器附件
└── preview/
    └── preview.stl           可选，第 2 节示例省略
```

| 条目 | 新写入要求 | 内容与作用 |
|---|---|---|
| `manifest.json` | 必须 | 工程身份、标题、保存时间、可选显示、参数预设、能力标签与扩展元数据 |
| `design.json` | 必须 | 工作台编辑与仿真核心数据，根对象直接是设计 |
| `main.scad` | 必须 | 从初始装配生成的完整 OpenSCAD 脚本，有实体时应能产生几何 |
| `parts/<file>` | 每个不同的零件文件一份 | 包含可编辑源码，未放置的公共文件也可保存 |
| `sim/<path>` | 可选 | 大型时序激励表、多物理场外部网格或求解器专用附件，往返保存时原样保留 |
| `preview/preview.stl` | 可选 | 保存时对应的整机网格快照 |

直接把这几项放在归档根下。若条目为 `twin_support/manifest.json` 等，多出来的目录会使读取器找不到指定文件。无需显式写入 `parts/`、`preview/` 目录条目。建议依上表顺序写入，`main.scad` 放在任何零件文件之前。

### 3.2 二进制约束

| 项目 | 写入规则 |
|---|---|
| 封装 | 单卷 ZIP32，无加密、无密码、无 ZIP64、无自解压前缀 |
| 首部 | 起始 4 字节 `50 4B 03 04`。整数采用 ZIP 小端序 |
| 压缩 | 优先 Store，方法号 `0`。兼容读取 Deflate，方法号 `8`，工作台依赖 `DecompressionStream('deflate-raw')`。不要用其他方法 |
| 文件名 | UTF-8，非 ASCII 名称设置通用位标志 bit 11，即 `0x0800`。项目自带写入器始终设此位 |
| 文件头 | 本地文件头必须直接包含 CRC-32、压缩后长度、原长度。禁用 bit 3 的数据描述符。向网络流写入时先用可寻址内存流生成完整 ZIP |
| 校验 | 对每个文件的原始内容字节计算标准 ZIP CRC-32，中央目录与本地头的路径、标志、方法、CRC 和长度一致 |
| 末尾 | 写完整中央目录和 EOCD。建议省略文件注释、归档注释和自定义扩展字段 |
| 条目上限 | Studio 最多读取 **512** 条，显式目录也计数。三个根文件且无其他条目时最多 509 个不同的零件文件，带预览时最多 508 个 |
| 容量上限 | Studio 所有文件解压后的数据合计最多 **33,554,432 字节**，即 32 MiB。JSON 内重复的源码、主脚本、独立源码和 STL 都计入 |
| 文本 | 统一用无 BOM 的 UTF-8，推荐 LF 换行、文件末尾保留一个 LF。JSON 按标准序列化，禁止注释、尾逗号、重复键、`NaN`、`Infinity` |

若手写 ZIP，顺序是每个本地头 `0x04034B50`（固定部分 30 字节）加文件名、扩展字段、数据，再写每个中央目录记录 `0x02014B50`（固定部分 46 字节），最后写 EOCD `0x06054B50`（无注释时 22 字节）。中央目录提供各本地头偏移，EOCD 提供记录数、目录大小和起点。文件名长度和数据长度都按字节计。建议交给标准库生成。ZIP 的 DOS 时间戳无需和 `savedAt` 严格相等。

**为何强调本地头**　Studio 从末尾搜索 EOCD 并按中央目录解压，核对实际长度和 CRC。C# 端顺序遍历本地文件头，从头里读取压缩长度。不会用中央目录回填，也未执行相同的 CRC 校验。使用只在流末尾提供长度的 ZIP，可能在 Studio 正常而在桌面端提取失败。两个写入器都不能替代调用方的容量检查。

### 3.3 路径规则

- 使用相对路径和正斜线 `/`。禁止盘符、冒号、开头的斜线、`..` 路径段、控制字符、空路径和符号链接。不要依赖连续斜线、`./`、反斜线或不同大小写来区分文件。
- 建议零件文件名为 `[A-Za-z_][A-Za-z0-9_]*.scad`，大小写固定。模型标题和标签可以直接写中文。避免 Windows 保留文件名及路径末尾的空格、句点。
- `file` 字段相对于 `parts/`。若 `file = "motor/cover.scad"`，真实条目为 `parts/motor/cover.scad`。不要把 `parts/` 再写入 `file`。
- 每个规范路径只写一次，按忽略大小写检查唯一性。路径重复时，读入映射可能保留后项，打包去重可能保留前项，结果不可靠。

<a id="manifest"></a>

## 4. manifest.json

```json
{
  "format": "openscad-green-scadz",
  "version": 1,
  "title": "双支座与贯穿孔",
  "savedAt": "2026-12-16T00:00:00.000Z",
  "colorScheme": "cornfield",
  "projection": "orthographic",
  "capabilities": ["assembly", "sim.rigid", "sim.forces", "fem.strength", "sim.suite", "materials"],
  "customizerPresets": [
    {"name": "标准", "values": {"width": 60, "show_cover": true, "finish": "plain"}},
    {"name": "加宽", "values": {"width": 72, "show_cover": false, "finish": "blue"}}
  ],
  "extensions": {
    "vendor:example/toolchain": {"generator": "cad-pipeline-2.1"}
  }
}
```

示例展示全部可选字段。只有源脚本实际提供这些参数时才写相应预设。

| 字段 | 类型 | 新写入规则 |
|---|---|---|
| `format` | string | 必须精确为 `"openscad-green-scadz"` |
| `version` | integer | 必须为数字 `1`，不加引号 |
| `title` | string | 非空单行标题，与 `design.title` 一致 |
| `savedAt` | string | 实际保存时刻，UTC ISO 8601，建议 `YYYY-MM-DDTHH:mm:ss.sssZ`。C# 写入器使用秒精度 |
| `colorScheme` | string，可选 | 当前工作台支持 `cornfield`、`tomorrow`、`metallic`、`sunset`、`tomorrow-night`、`starnight`、`monotone`。未识别的主题回退到首项 |
| `projection` | string，可选 | `perspective` 透视或 `orthographic` 正交 |
| `capabilities` | string[]，可选 | 声明工程使用的子系统标签，如 `"assembly"`、`"sim.rigid"`、`"sim.forces"`、`"sim.springs"`、`"fem.strength"`、`"sim.suite"`、`"materials"`。未知能力标签不得阻止几何打开 |
| `customizerPresets` | array，可选 | 每项是 `{"name":字符串,"values":对象}`，键为参数名，值只用字符串、有限数字、布尔值。没有预设时省略 |
| `extensions` | object，可选 | 第三方工具或未来版本的自定义清单扩展字典，仅含标准 JSON 值，往返保存原样保留 |

预设和投影是打包 API 支持的元数据。当前 Studio 普通保存代码传入主题和可选预览，未保证透传投影与预设。关键尺寸要写进实际的 `source`、`call` 和主脚本。不要依靠预设覆盖初始几何。

兼容读取时，清单缺失或 JSON 解析报错会使用默认元数据。当前 TypeScript 读取器不严格拒绝未知 `format`、`version`。新生成器和检查器仍应主动核对这两项，遇到未来版本先确认兼容性。

<a id="design"></a>

## 5. design.json

根对象就是 `CadProjectDesign`，同级写入以下字段。不要在根部再套 `design`、`project` 或 `data`。字段名区分大小写。

| 字段 | 类型 | 内容 |
|---|---|---|
| `title` | string | 工程名，缺失或空白时读取器使用清单标题或文件主名 |
| `shapes` | array | 新装配写 `[]`。兼容旧数据时按第 9 节转换 |
| `placements` | array | 已放置的实例。顺序影响列表显示和部分爆炸视图排序 |
| `parts` | array | 自定义文件记录，每项含 `file` 和 `source`。可以有尚未放置的零件或辅助文件 |
| `script` | string 或 null | 装配写 JSON 的 `null`，纯脚本写完整字符串。空字符串和字符串 `"null"` 均不应作为装配占位值 |
| `simCase` | object，可选 | 机械运动、外力激励、弹簧阻尼与接触动力学设置，见第 10 节 |
| `femCase` | object，可选 | 机械有限元静力强度、多施力与安全系数校核设置，见第 11 节 |
| `materials` | object，可选 | 跨仿真域复用的工程材料属性字典（密度、模量、屈服强度、摩擦、热物性等），见第 12.2 节 |
| `simulations` | object，可选 | 可扩展多工况与多物理场仿真套件（结构、动力学、模态、热、流体、疲劳、耦合及自定义域），见第 12.3 节 |
| `extensions` | object，可选 | 受规范化器保护的顶层自定义扩展字典，供外部插件或未来特性无损往返存储 |

**一件装配的完整设计对象**如下。在 `parts/block.scad` 中写入同一份已解码的 `source` 文本，在 `main.scad` 内定义该模块并在 `[0,0,2]` 调用一次。实例源文件可以由 `parts` 数据生成，但实例自身仍须包含 `source`。

```json
{
  "title": "单件底座",
  "shapes": [],
  "placements": [
    {
      "id": "base_01",
      "file": "block.scad",
      "label": "底座",
      "source": "// @scadz-component\n\nmodule block(w=20,d=12,h=4) { cube([w,d,h],center=true); }\n",
      "call": "block(w=20,d=12,h=4);",
      "x": 0, "y": 0, "z": 2,
      "rx": 0, "ry": 0, "rz": 0,
      "color": "#406B93",
      "hole": false,
      "explodeVec": [0, 0, 35]
    }
  ],
  "parts": [
    {
      "file": "block.scad",
      "source": "// @scadz-component\n\nmodule block(w=20,d=12,h=4) { cube([w,d,h],center=true); }\n"
    }
  ],
  "script": null
}
```

**读取行为**　`normalizeStoredCadDesign` 会过滤类型不符合要求的实例和零件文件。某项缺字段时，结果可能是静默少件。即使同名 `parts/block.scad` 存在，也不会自动补齐 `placements[i].source`。新写入器必须在打包前校验所有条目，读取后再核对 ID 集合。为保障前向兼容与可扩展性，工作台会安全清洗并无损保留 `design.materials`、`design.simulations`、`design.extensions`、`placements[i].materialId`、`placements[i].extensions`、`simCase.extensions`、`femCase.extensions`、`manifest.extensions` 以及归档中 `sim/*` 下的附加文件；直接散落在根对象的非标准未知键仍可能在规范化时被忽略，因此自定义扩展应统一放入各层级的 `extensions` 或 `simulations`。

<a id="placement"></a>

## 6. 实例、零件与装配坐标

### 6.1 placements 数组

下表的必填项是当前 Studio 过滤器实际检查的字段。为了得到可用几何，生成器还应验证非空源码、可调用入口、唯一 ID 和有限向量。

| 字段 | 类型 | 必填 | 用途 |
|---|---|---|---|
| `id` | string | 是 | 非空、全工程唯一、跨保存稳定。仿真关系使用这个 ID。建议英文、数字及下划线，不用保留值 `__ground__` |
| `file` | string | 是 | 非空，零件文件相对名，包括 `.scad` |
| `label` | string | 是 | 供用户识别的实例名，如“左前支架”。可用中文，重复安装时建议标明位置 |
| `source` | string | 是 | 完整源代码文本。不能写路径、比例缩略图、Base64 或指向别处的引用 |
| `call` | string | 是 | 一条可执行的模块调用，建议命名实参并以一个分号结束，如 `block(w=20,d=12,h=4);` |
| `x`、`y`、`z` | number | 是 | 三个独立的有限数字，局部原点在装配坐标中的位置，单位 mm |
| `rx`、`ry`、`rz` | number | 否 | 围绕局部原点施加的 OpenSCAD 三轴旋转角，单位度，缺省各为 0 |
| `color` | string | 否 | 物件显示颜色，推荐 `#RRGGBB`。缺省由读取或显示路径选择颜色 |
| `hole` | boolean | 是 | `false` 加料实体，`true` 全局切削体。不要用字符串或 0、1 代替 |
| `explodeVec` | [number,number,number] | 否 | 作者指定的爆炸偏移参考向量，按 CAD X、Y、Z 排列，见 6.4 |
| `materialId` | string | 否 | 绑定 `design.materials` 中的材料键或内置工程材料 ID（如 `"aluminum"`、`"steel_45"`、`"polymer"`），见 12.2 |
| `extensions` | object | 否 | 单实例可扩展元数据字典（如公差等级、表面粗糙度、传感器安装位等），往返保存时保留 |

数值字段使用 JSON 数字，例如 `12.5`。不要写 `"12.5"`、`"12.5mm"`、`null` 或数组形式的 `position`、`rotation` 替代独立坐标。可选项不用时直接省略。当前实例过滤器没有验证 `explodeVec` 的长度与内容，写入器要自行验证。

### 6.2 parts 数组与源文件

每项为 `{"file":"block.scad","source":"..."}`。仅添加到 `parts` 不会在工作台放置该零件。一个文件可供多个实例使用，其定义只打包一次，每个实例的 ID、实参、标签、颜色与位姿可不同。

同一 `file` 的以下三份内容必须由同一个字符串生成，比较前可统一 LF 和末尾换行。

1. `design.parts[j].source`，若该记录存在。
2. 每个引用这个文件的 `design.placements[i].source`。
3. 归档中 `parts/<file>` 的 UTF-8 正文。

TypeScript 打包时先遍历 `parts`、后遍历 `placements`，忽略路径大小写并采用第一个同名文件。工作台现场编译先装入 `parts`，再用实例源码覆盖同名文件。两份源码不同会造成工作台与重新导出结果不一致。现有部分仿真工程的 `parts` 为空，仍能从实例生成独立文件。

建议每种零件提供一个清晰的入口模块，入口参数给出默认值，模块名、辅助函数名和全局变量名加项目前缀，避免不同源码合并后重名。零件文件不要执行展示调用。把单件所需的声明和辅助模块都带上，使 `source + "\n" + call` 单独运行就产生本地几何。

### 6.3 坐标、旋转、布尔与颜色

OpenSCAD 的装配坐标按 X、Y、Z 排列，Z 向上。对每一条实例，几何含义为以下代码。右侧先求值，旋转顺序为 X、Y、Z，最后在世界坐标平移。

```scad
translate([x, y, z]) rotate([rx, ry, rz]) block(w=20, d=12, h=4);
```

- `x,y,z` 是局部原点的落点。只有在模型以中心为原点时才等于几何中心。高 4 mm 的居中立方体贴地应取 `z=2`，从底面开始建模则取 `z=0`。
- 一个变换只应用一次。若零件源码内已含完整装配变换，可以把外部位姿设零。为便于编辑，建议将装配位姿移到实例。缩放、镜像和任意变换矩阵没有对应的实例字段，写在模块内。
- 设所有 `hole=false` 的并集为 S，所有 `hole=true` 的并集为 H。最终模型为 `S − H`，没有孔时直接输出 S。只有孔时没有实体可渲染。孔自身也应能单独生成有体积的几何。
- **局部孔随零件移动**时在模块内做 `difference()`，整个实例仍为 `hole=false`。全局孔会移除所有相交实体的材料，移动一个实体不会自动带走另一个切削体实例。
- 颜色可供工作台显示。独立导出路径在实体源码没有内部 `color(...)` 时可加外层颜色。普通合并渲染路径可能不写颜色，STL 不作为颜色或实例身份的可靠载体。
- 工作台 `designToScad` 生成的位姿取到小数点后 3 位，独立导出路径 `fmtNum` 取到 9 位。跨路径对齐时建议位姿不超过 3 位小数。精密局部尺寸可直接留在模块内。

### 6.4 爆炸图

`explodeVec` 无需归一化。当前 `radial_xy` 算法在至少一个向量长度大于 0.5 时，按 `新坐标 = 原坐标 + explodeVec × 爆炸距离 / 35` 计算，没有向量的实例使用零向量。例如向量 `[0,0,35]` 在距离 20 mm 时沿 Z 移动 20 mm。向量也参与 `axial_z` 的排序。没有有效向量时软件可根据各件位置与包围盒自动布置。

归档中的 `x,y,z` 表示实际保存位姿。`explosionMode`、`explosionDistanceMm`、`basePlacements` 和 `partBounds` 属于转换或界面状态，v1 没有约定一套另外保存原装配位姿的字段。希望首次打开看到装配态时，应先复位再写文件。

<a id="scene"></a>

## 7. main.scad 与可逆拆装标记

### 7.1 推荐的自包含主脚本

下面是第 5 节单件示例对应的 `main.scad`。OpenSCAD 可直接编译。模块定义只出现一次，注释标记携带恢复实例所需的信息。

```scad
module block(w=20,d=12,h=4) { cube([w,d,h],center=true); }

union() {
  // @scadz-part {"id":"base_01","file":"block.scad","label":"底座","call":"block(w=20,d=12,h=4);","x":0,"y":0,"z":2,"color":"#406B93","hole":false,"explodeVec":[0,0,35]}
  translate([0,0,2]) color("#406B93") block(w=20,d=12,h=4);
}
```

多实体先写全部共享声明和模块，再写一次总装。若有全局切削体，总装结构如下。标记位置与第 2 节生成器一致。

```scad
difference() {
  union() {
    // 每个加料实例的标记和变换调用写在这里
  }
  union() {
    // 每个减料实例的标记和变换调用写在这里
  }
}
```

不应同时内联模块、引用同名外部文件、再重复放置同一批实例。每个实例在实际总装中只调用一次。保持 `$fn`、`$fa`、`$fs` 等细分参数与单件一致。推荐局部指定关键圆柱、孔和旋转曲面的分辨率，尽量避免不同文件改写同一个全局变量。

### 7.2 两种注释各自的作用

| 注释 | 放置位置 | 作用 |
|---|---|---|
| `// @scadz-component` | `placement.source` 的第一个字符开始，保持在 `parts/<file>` 的第一行 | 标识转换器生成的独立组件。不要在前面放空格、空行或 BOM |
| `// @scadz-part ` 后跟单行 JSON | `main.scad` 每个实例的实际调用之前，允许缩进 | 从导出的单文件 SCAD 再次拆解时用于重建实例 |

这些是 OpenSCAD 注释。原生渲染器只执行实际调用，Studio 直接打开有 `design.json` 的工程时以 JSON 为主。要支持导出 SCAD 后再导回，建议同时写上述两种标记。

**组件头**　Studio 单件普通预览遇到这个前缀会直接运行源码及调用，无此头时默认在前面加 `$fn = 40;`。带头且无 `use/include` 的自包含组件在单件预览时可跳过附加文件。非仿真装配中只要有实例以该头开始，`projectMainSource` 在 `script=null` 时会选用独立导出路径。普通场景生成器 `designToScad` 则以 `$fn = 48;` 开头。标记的使用必须与实际的源码自包含程度一致。

**实例标记**采用精确前缀 `// @scadz-part `，最后有一个空格。后面紧跟一行标准 JSON 对象。不要把格式化后的多行 JSON 放进注释。写入规则如下。

- 复制实例的 `id,file,label,call,x,y,z,hole`，可带 `rx,ry,rz,color,explodeVec`。省略零旋转合法。省略 `source`，它从主脚本中的模块和传递依赖恢复。
- `call` 应以顶层已定义的模块名开头，例如 `demo_post(w=16);`。不要把 `translate`、`color` 等外层修饰或整个场景放进 `call`。实参推荐使用字面量，避免引用仅存在于调用位置的局部变量。
- 标记必须覆盖全部真实实例。读取器按行收集含 `call` 的有效标记，无法解析的注释可能被忽略。若已收集的标记能全部解析到模块或匹配内置文件，会据此重建，未标记的实际调用可能丢失。若无法解析全部已收集项，则回退常规拆解。
- 工程内相同模块名应有相同定义。独立导出时同名模块可能只保留首个定义。重命名时同时更新所有模块定义、调用串、文件引用和标记。编辑几何调用后应重新生成标记。
- 标记恢复的是实例和所需源码。当前转换器重建组件时会在组件头后留一空行，示例也使用这一排版。仿真、有限元、预览、参数预设、未引用文件等信息应保存在原始 SCADZ 里。单文件 SCAD 往返不能保证保留这些数据或原始注释排版。

<a id="assets"></a>

## 8. 多文件引用、外部资产与预览

### 8.1 多文件主脚本

另一种受支持的组织方式是主脚本通过 `use` 引入归档内零件。以下是第 5 节单件的简化写法，必须有 `parts/block.scad`。

```scad
use <parts/block.scad>
translate([0,0,2]) block(w=20,d=12,h=4);
```

这种写法需要相应的文件树。C# 读取器仅在归档含 `parts/*.scad` 且主脚本出现字面片段 `use <parts/` 时，尝试把归档的零件声明展平。该路径会扫描多个文件，同名定义可能只保留首项，`$fn` 也可能被合并。为兼容这一路径，每个引用独占一行，严格按上例拼写，不加分号。不得依赖该处理自动解析任意 `include`、嵌套目录结构或搬运外部资源。

**直接由 AI 生成时，首选第 7 节的自包含主脚本。** 即使保留了 `parts/` 用于编辑，主脚本也可独立渲染。对需直接导出的多文件原稿，按以下顺序整理。

1. 以每个引用者所在目录为基准解析 `include <...>` 和 `use <...>`，将依赖登记为相对于入口目录的唯一规范路径。区分不同目录下同名文件，检测缺失和循环。
2. `include` 按包含文本的语义处理，可能引入全局赋值和场景调用。`use` 引入可用定义，避免把库文件末尾的展示场景也放进总装。处理参数作用域，避免重名的变量、函数和模块互相覆盖。
3. 每种可独立编译的零件都保留所需声明。额外辅助源码放入 `design.parts` 和相应文件。工作台把自定义文件映射到 `parts/<file>`，当 `file` 包含斜线时还会映射相对名。不要借此制造同名覆盖。
4. 在没有原始目录可访问的环境中，分别验证主脚本及各实例。若使用本项目的 `scadToScadz`，第 12 节给出源码映射示例。

### 8.2 外部资产

v1 的零件记录保存文本 SCAD。`import("...stl")`、`surface(...)` 引用的网格、图像、数据文件以及文字用到的字体可能依赖运行环境。仅把任意文件放进 ZIP 并不能让工作台或桌面渲染器自动挂载它。C# 命令行会把主脚本写到临时路径再渲染，某些转换路径会把依赖改写成本机缓存地址，换机后可能失效。

优先用参数化 SCAD 或可自包含的数据表达零件。必须依赖外部资源时，另行交付资源文件和路径说明，在目标环境验证。`resolveAssetPath` 可改写路径，`strictDependencies` 检查 SCAD 引用，二者均不提供自动嵌入任意二进制资产的约定。

### 8.3 preview/preview.stl

可省略。若提供，使用当前装配初始位置、布尔减料完成后的整体 STL，单位 mm。推荐二进制 STL，不要把 Base64 写进条目。更新任何影响几何的字段后，重新生成或移除旧预览。

| 字节偏移 | 字节数 | 内容 |
|---|---:|---|
| 0 | 80 | STL 头，建议填零或简短 ASCII 说明 |
| 80 | 4 | 三角形数 N，小端无符号 32 位整数 |
| 84 起 | 每面 50 | 法线 3 个 float32、三个顶点合计 9 个 float32、属性字节计数 uint16 通常为 0，均为小端 |

有效的普通二进制预览应满足 `N > 0`、总长度 `84 + 50 × N`，顶点坐标有限。当前 TS 打包和初读只要求至少 84 字节，这一长度门槛无法保证 STL 有效。读取器还兼容根目录 `preview.stl`，优先使用 `preview/preview.stl`。预览不提供编辑信息，也不替代主脚本和零件源文件。

<a id="shapes"></a>

## 9. 旧版 shapes 图元

`shapes` 是兼容字段。加载时有效图元会被转换为内置 `solid_<kind>.scad` 实例，追加在原 `placements` 后，规范化的 `shapes` 变为 `[]`。不要同时在两个数组里描述同一个实体。

每项要求字符串 `id,kind,name,color`，布尔值 `hole`，且 `x,y,z,rx,ry,rz,w,d,h,r,r2` 全部为有限数字，未用的尺寸也需要提供。`id` 非空。`name` 转为实例 `label`。尺寸单位 mm，位置为图元中心，角度单位度。

| `kind` | 生成调用与参数含义 |
|---|---|
| `box` | `solid_box(w=...,d=...,h=...);`，三个方向的尺寸 |
| `sphere` | `solid_sphere(r=...);`，球半径 |
| `cylinder` | `solid_cylinder(h=...,r=...);`，高度和半径 |
| `cone` | `solid_cone(h=...,r=...,r2=...);`，底面半径和顶面半径，尖顶可取 `r2=0` |
| `torus` | `solid_torus(r=...,tube=...);`，`r` 为主半径，`r2` 为管半径 |
| `pyramid` | `solid_pyramid(w=...,h=...);`，方形底边长和高度，`d` 不参与调用 |

转换函数先把 `w,d,h,r` 下限设为 0.1，`r2` 下限设为 0。圆环实际传入 `max(r,r2+0.2)` 和 `max(0.2,r2)`，图元调用参数保留至多 3 位小数。无效图元或找不到内置模块的条目会被跳过。

<a id="simulation"></a>

## 10. 机械运动与施力仿真 design.simCase

此节描述工程中保存的**多体运动学、外力激励、弹簧阻尼及接触动力学配置**。普通 CAD 模型直接省略 `simCase`。仿真设置嵌在 `design.json`，不需要独立的 `simCase.json`。以下范围按 `readSimCase` 与 `readActuatorConfig` 的实际读取行为列出，数值超限会被截断到安全边界，枚举错误自动回退，记录不完整则丢弃该条记录而不阻塞三维几何打开。生成时应主动满足约束。

### 10.1 默认值、引用与坐标系约定

```json
{
  "gravityEnabled": true,
  "groundEnabled": true,
  "groundFriction": 0.85,
  "timeScale": 1,
  "autoConnect": true,
  "concaveMode": "auto",
  "groundedIds": [],
  "ungroundedIds": [],
  "concaveIds": [],
  "actuators": {},
  "joints": [],
  "transmissions": []
}
```

- **引用**使用 `placements[].id`，不要用 `file`、`label` 或数组下标。只引用有实体的实例。关节与弹簧的 `partA` 可以使用保留字符串 `"__ground__"` 表示世界固定参考系。改实例 ID 时同时修改所有关联列表、执行器键、关节、传动、外力、弹簧、材质、探针、轨道、夹具和标记。
- **两类坐标系前缀/后缀区分**：
  1. **带 `World` 后缀的运动副字段**（`anchorWorld`、`axisWorld`、`axisAWorld`、`axisBWorld`）：沿用工作台 Three.js 的 **Y 轴向上**世界坐标，CAD 世界点 `[x,y,z]` 对应工作台 `[x,z,y]`，单位 mm。例如 CAD 中的竖直向上 `[0,0,1]` 对应 `[0,1,0]`。方向向量必须非零并归一化。
  2. **物理载荷、弹簧锚点与重力字段**（`forces[].force`、`forces[].torque`、`forces[].localPointMm`、`springs[].anchorAMm`、`springs[].anchorBMm`、`gravity`）：统一采用 **OpenSCAD 原生 CAD 坐标系（Z 轴向上，右手螺旋定则）**，与 `placements` 及第 11 节 `femCase` 完全一致，便于在多体动力学与有限元强度校核之间直接共享载荷数据。求解器内部会自动执行极向量 `[vx,vz,vy]` 与轴向量（伪向量，如力矩 `[-Tx,-Tz,-Ty]`）的手性变换。
- **局部到世界**　先把局部点换成 `[x,z,y]`，再按 Three.js 的 `Euler(-rad(rx),-rad(rz),-rad(ry),"YZX")` 旋转，最后加实例平移 `[p.x,p.z,p.y]`。方向仅旋转并归一化，不平移。`rad` 表示度转弧度。也可先求 CAD 世界点，最后交换 Y 和 Z。
- 下文的 `vec3` 均指恰好包含三个有限数字的数组。读取器对无效点常用 `[0,0,0]`，对无效轴常用 `[0,1,0]`。

### 10.2 仿真根字段

| 字段 | 类型、默认值与约束 |
|---|---|
| `engine` | 可选。显式写 `"mujoco"` 时启用 MuJoCo 广义坐标与接触约束内核；省略时采用默认 Rapier3D 刚体内核 |
| `gravityEnabled`、`groundEnabled` | boolean，均默认 `true`，分别控制重力场开关和物理地面 |
| `gravity` | 可选 vec3，CAD 坐标 `[gx,gy,gz]`，单位 m/s²，每分量 −200 至 200。省略且启用重力时取标准地球重力 `[0, 0, -9.81]` |
| `groundFriction` | number，0 至 3，默认 0.85 |
| `timeScale` | number，0.1 至 4，默认 1 |
| `autoConnect` | boolean，默认 `true`。启用自动轴孔同轴、舵盘贴合与底盘连接推断；完全手工定义机构时可设为 `false` |
| `concaveMode` | `auto`、`convex`、`vhacd`，默认 `auto` |
| `groundedIds` | string[]，显式锁死为固定机架的实例 ID |
| `ungroundedIds` | string[]，显式允许自由运动的实例 ID，避免与固定列表重叠 |
| `concaveIds` | string[]，请求做凹形碰撞分解的实例 ID |
| `disabledCollisionPairs` | 可选，最多前 1024 对 `[idA,idB]`，每对两个非空且不同的实例 ID |
| `actuators` | 对象，键为执行器的实例 ID，值为电机或舵机配置，默认 `{}` |
| `joints`、`transmissions` | 数组，各自最多处理前 128 项，默认 `[]` |
| `forces` | 可选数组，最多前 64 项，对零件施加外部力与力矩激励，见 10.7 |
| `springs` | 可选数组，最多前 64 项，三维点对点线性弹簧阻尼器，见 10.8 |
| `partMaterials` | 可选对象，最多 256 项，覆盖各零件的真实密度、摩擦系数与弹性恢复系数，见 10.9 |
| `probes` | 可选数组，最多前 64 项，虚拟运动学/距离/受力监测探针，见 10.9 |
| `solver` | 可选对象，物理积分步频、迭代次数与积分器偏好，见 10.9 |
| `timeline` | 可选，多通道时序关键帧控制，见 10.6 |
| `axialLoad` | 可选，`{"joint":"slide_1","newtons":2}`，`joint` 引用滑轨关节 ID，库仑轴向阻力 0 至 20 N |
| `inspection` | 可选，`{"covers":["cap_1"],"enabled":true}`。观察时半透明显示罩壳，仍保留碰撞几何 |
| `grippers` | 可选，磁吸/夹具搬运定义数组，见 10.6 |
| `extensions` | 可选对象，自定义多体仿真后端扩展参数，无损往返保留 |
| `robotProgram` | 旧工程迁移用字符串，最多 8000 个 JS 字符串长度单位。不会作为程序执行，新文件省略 |

前三个 ID 列表和 `inspection.covers` 分别读取最多 256 个有效非空字符串，去除首尾空白后去重。写入新文件时应保证引用都能解析。读取器只做部分结构校验，不能据此确认物理连接已生效。

### 10.3 actuators 执行器

下面是两个**互相独立的配置示例**。只有存在匹配的执行器实例时才使用相应键。每个值必须有 `kind`，其余字段按以下默认值补齐。

```json
{
  "motor_1": {
    "kind": "motor", "enabled": true, "targetRpm": 120,
    "stallTorqueNm": 0.35, "controlMode": "constant", "idleBehavior": "brake",
    "sineFreqHz": 0.6, "stepDeg": 45, "stepPeriodSec": 0.8, "reversed": false
  },
  "servo_1": {
    "kind": "servo", "enabled": true, "servoMode": "position",
    "minDeg": 0, "maxDeg": 180, "targetDeg": 90, "slewRateDegS": 450,
    "stallTorqueKgCm": 1.8, "waveType": "manual", "freqHz": 0.7,
    "phaseDeg": 0, "reversed": false
  }
}
```

| 类别 | 字段与允许值 |
|---|---|
| 通用 | `enabled`、`reversed` 均为 boolean。前者控制启用，后者控制反向 |
| `motor` | `targetRpm` 为 −1200 至 1200 RPM。`stallTorqueNm` 为 0.01 至 20 N·m |
| 电机模式 | `controlMode` 取 `constant`、`sine`、`step_angle`。`idleBehavior` 取 `brake`、`coast` |
| 电机波形 | `sineFreqHz` 为 0.05 至 10 Hz。`stepDeg` 为 1.8 至 360°。`stepPeriodSec` 为 0.1 至 10 秒 |
| `servo` | `servoMode` 取 `position` 或 `continuous_360`。`minDeg` 在 −360 至 360 内，`maxDeg` 在 `minDeg+1` 至 720 内。未给上限时取 `max(180,minDeg+180)` |
| 舵机目标 | `targetDeg` 接受 −360 至 720。缺省时将 90 限制在上下限之间。位置模式应写入行程内角度，连续模式该字段用于转速控制 |
| 舵机性能 | `slewRateDegS` 为 15 至 2400 °/s。`stallTorqueKgCm` 为 0.1 至 120 kgf·cm，注意与电机力矩单位不同 |
| 舵机波形 | `waveType` 取 `manual` 或 `sweep`。`freqHz` 为 0.05 至 10 Hz，`phaseDeg` 为 −360 至 360° |

驱动器还需要与几何模块匹配。内置双部件执行器支持 `$sim_part`，未定义或取 `"all"` 时渲染整体，`"stator"` 时只渲染定子，`"rotor"` 时只渲染转子。内置模型的转轴、锚点和安装参数由 `simActuatorParts.ts` 识别。给任意模型加一个 `actuators` 条目不能自动推导正确的转轴。自定义结构需实际检查零件识别、锚点、运动方向和限位。

### 10.4 joints 关节

下例假设 `base` 和 `arm` 均为已有实体。锚点对应 CAD 世界点 `[0,0,12]`，绕 CAD 的 Z 轴旋转。

```json
{
  "id": "pivot_1", "kind": "hinge", "label": "转轴",
  "partA": "base", "roleA": "body", "partB": "arm", "roleB": "body",
  "anchorWorld": [0, 12, 0], "axisWorld": [0, 1, 0],
  "limitsEnabled": true, "limitMin": -45, "limitMax": 45,
  "damping": 0.02
}
```

| 字段 | 规则 |
|---|---|
| `id`、`kind` | 必填，ID 非空且唯一。类型为 `weld` 固接、`hinge` 转轴、`slider` 滑轨、`ball` 球铰 |
| `partA`、`partB` | 必填，非空且不同。A 可为世界，B 必须是实例 |
| `roleA`、`roleB` | 可选，`body` 普通刚体、`stator` 定子、`rotor` 转子。双部件执行器建议明确指定角色 |
| `label` | 可选，非空显示名称 |
| `anchorWorld`、`axisWorld` | 新建关节时写出两个 vec3，分别为初始锚点和单位轴 |
| `limitsEnabled`、`limitMin`、`limitMax` | 可选，启用限位时三个字段都要给出，最小值小于最大值。转轴用度，滑轨用 mm |
| `damping` | 可选，0 至 100。转动阻尼单位 N·m·s/rad，直线阻尼单位 N·s/m |
| `axialFloatMm` | 可选，正数，读取范围 0.001 至 100 mm |
| `planar`、`link` | 可选布尔，平面运动与连杆相关标记，只有 `true` 会显式保留 |
| `stiffness`、`springRef` | 可选数值，分别限制到 0 至 100000、−10 至 10。含义取决于关节及仿真后端 |
| `tendon` | 可选，最多 64 个有序导向点，每项 `{"part":"实例ID","point":[X,Y,Z]}`，世界坐标 mm |
| `mount` | 可选，记录初装配时的 `a,b,pivot,rotationA,rotationB`，均为 vec3。前三项为两实例原点及支点的工作台世界坐标，后两项是原 CAD 的 `[rx,ry,rz]` 角度 |

### 10.5 transmissions 传动

```json
{
  "id": "gear_pair_1", "kind": "gear", "partA": "pinion", "partB": "wheel",
  "ratio": -0.5, "axisAWorld": [0, 1, 0], "axisBWorld": [0, 1, 0],
  "disablePairCollision": true
}
```

`id`、`partA`、`partB` 必须为非空字符串，两个实例不同。可选 `label,roleA,roleB` 与关节同义。`axisAWorld` 和 `axisBWorld` 为世界单位向量，缺省取 `[0,1,0]`。`ratio` 必须是有限数字，绝对值至少 `1e-6`，读取时限制到 −500 至 500。

| `kind` | `ratio` 与输出 |
|---|---|
| `gear` | 角速度比 ωB/ωA。两轴取相同正方向的外啮合齿轮常取 `−齿数A/齿数B` |
| `belt` | 角速度比，同向开式带传动常取 `直径A/直径B` |
| `rack_pinion` | 每弧度输入产生的直线位移，单位 mm/rad，绝对值通常取分度圆半径 |
| `lead_screw` | 每弧度直线位移，单位 mm/rad，绝对值通常取 `导程mm/(2π)` |

B 轴在后两种类型中表示平移方向。`disablePairCollision` 默认 `true`，用于关闭此对零件的直接网格碰撞。可选 `mix: {"part":"ref","ratio":0.5}` 表示在 `qB = ratio × qA` 上增加 `mix.ratio × qRef`，混合系数也限制在 −500 至 500。可选 `tensionOnly: true` 表示只受拉，`drive: {"mode":"servo"}` 表示单向伺服跟随。

### 10.6 timeline 与 grippers

```json
{
  "enabled": true, "durationSec": 4, "loop": true,
  "tracks": [
    {
      "actuatorId": "servo_1",
      "keyframes": [
        {"timeSec": 0, "value": 30},
        {"timeSec": 2, "value": 120},
        {"timeSec": 4, "value": 30}
      ]
    }
  ]
}
```

以上对象作为 `simCase.timeline` 的值。`enabled` 缺省为假，`durationSec` 默认 4 秒，范围 0.5 至 120，`loop` 默认真。最多读前 64 条轨，每轨前 64 个关键帧。`actuatorId` 对应执行器键。`timeSec` 在 0 至 120 内，实际编写时还应不超过总时长。`value` 在 −2000 至 2000 内，电机使用 RPM，位置舵机使用度。读取时按时间升序排列，空轨会被丢弃。建议每轨时间严格递增。相邻帧间使用平滑插值 `u²(3−2u)`，两端之外保持端点值。

`simCase.grippers` 是数组。每项包括非空工具实例 `toolId`、间隙 `gapMm`（默认 2，范围 0 至 20）、容差 `toleranceMm`（默认 5，范围 0.1 至 100）和 `targets` 数组。目标项为 `{"partId":"workpiece","goalId":"destination"}`，`goalId` 可省略。工具 ID 不重复，每个工具下目标工件不重复，工件不能等于工具，目的地不能与工件相同。

### 10.7 forces 施加外力与力矩

用于在运动仿真过程中对任意活动刚体施加负载力、推力、正弦激振、脉冲冲击、斜坡加载或轴端阻力矩，支持运行中实时开关并在 3D 视口动态绘制力矢量箭头，也可一键导入有限元面板校核零件强度。

```json
[
  {
    "id": "payload_1",
    "label": "末端挂重与侧推",
    "partId": "arm_tip",
    "role": "body",
    "enabled": true,
    "space": "world",
    "force": [5, 0, -25],
    "torque": [0, 0, 0.15],
    "localPointMm": [18, 0, 4],
    "waveform": "ramp",
    "startSec": 0.2,
    "durationSec": 1.5
  }
]
```

| 字段 | 约束与物理含义 |
|---|---|
| `id`、`partId` | 必填非空字符串，`id` 在 `forces` 内唯一，`partId` 引用目标 `placements[].id` |
| `label`、`role` | 可选。`role` 取 `body`、`stator` 或 `rotor` |
| `enabled` | boolean，默认 `true`。为 `false` 时保留配置但不参与当前积分 |
| `space` | 可选，`"world"`（默认，全局 CAD 坐标系 Z 轴向上）或 `"local"`（随零件姿态旋转的局部 CAD 坐标系） |
| `force` | 必填 vec3，`[Fx,Fy,Fz]`，单位 N，每分量范围 −10000 至 10000 |
| `torque` | 可选 vec3，`[Tx,Ty,Tz]`，单位 N·m，按 CAD 右手定则，每分量范围 −1000 至 1000。全零时省略 |
| `localPointMm` | 可选 vec3，`[dx,dy,dz]`，单位 mm，相对于该零件 CAD 局部原点的施力点偏移。省略时直接作用于零件包围盒/质心；偏心施力会自动产生附加力矩 $\mathbf{r} \times \mathbf{F}$ |
| `waveform` | 可选，`"constant"`（恒定，系数 1）、`"sine"`（正弦 $\sin(2\pi f t + \phi)$）、`"pulse"`（矩形脉冲，区间 $[t_0, t_0+\Delta t]$ 内系数 1，其余 0）、`"ramp"`（线性斜坡，$t \le t_0$ 为 0，经 $\Delta t$ 线性升至 1 后保持） |
| `freqHz`、`phaseDeg` | `sine` 波形参数：频率 0.05 至 50 Hz（缺省 1），相位 −360 至 360°（缺省 0） |
| `startSec`、`durationSec` | `pulse` / `ramp` 时间参数：起始时刻 0 至 120 s（缺省 0），持续/爬升时长 0.01 至 120 s（缺省 1） |

### 10.8 springs 三维弹簧与阻尼器

用于在两个零件之间（或零件与世界固定点 `"__ground__"` 之间）建立三维点对点胡克弹性力与粘性阻尼力，支持复位拉簧、压簧缓冲及皮筋绳索。

```json
[
  {
    "id": "return_spring_1",
    "label": "摇臂复位拉簧",
    "enabled": true,
    "partA": "__ground__",
    "partB": "rocker_arm",
    "anchorAMm": [-40, 0, 20],
    "anchorBMm": [-10, 0, 35],
    "stiffnessNmm": 0.8,
    "dampingNsM": 0.5,
    "restLengthMm": 28,
    "preloadN": 2.0,
    "mode": "tension_only"
  }
]
```

| 字段 | 约束与物理含义 |
|---|---|
| `id`、`partA`、`partB` | 必填非空字符串，`id` 唯一，`partA !== partB`。`partA` 可为 `"__ground__"`，`partB` 须为实例 ID |
| `enabled` | boolean，默认 `true` |
| `roleA`、`roleB`、`label` | 可选，与关节定义一致 |
| `anchorAMm`、`anchorBMm` | 可选 vec3，初始装配态下的连接点 CAD 世界坐标（mm，Z 向上）。省略时取对应零件几何中心（世界参考系缺省 `[0,0,0]`）；仿真启动后锚点随各自刚体固连运动 |
| `stiffnessNmm` | 必填正数，线刚度 $k$，单位 N/mm（即 $1\text{ N/mm} = 1000\text{ N/m}$），范围 0.001 至 5000 |
| `dampingNsM` | 可选数值，沿弹簧轴线的粘性阻尼系数 $c$，单位 N·s/m，范围 0 至 500，缺省 0.5 |
| `restLengthMm` | 可选正数，自由长度 $L_0$（mm），范围 0.1 至 10000。省略时自动取初始装配态两锚点间距 |
| `preloadN` | 可选数值，预紧力 $F_0$（N），范围 −1000 至 1000，正值表示预拉紧（拉近两端），负值表示预顶推 |
| `mode` | 可选，`"both"`（默认，拉压双向）、`"tension_only"`（仅受拉，受压松弛时力置零）、`"compression_only"`（仅受压） |

弹簧轴向力按 $F = k (L - L_0) + F_0 + c \dot{L}$ 计算（正值为拉力），再按 `mode` 裁剪单向区间。

### 10.9 partMaterials、probes 与 solver

```json
{
  "partMaterials": {
    "counterweight": {"preset": "steel", "densityGcm3": 7.85, "friction": 0.5, "restitution": 0.15},
    "drive_roller": {"preset": "rubber_tpu", "densityGcm3": 1.2, "friction": 1.15, "restitution": 0.58}
  },
  "probes": [
    {"id": "tip_speed", "label": "末端速度探针", "kind": "body_kinematics", "partId": "arm_tip"},
    {"id": "gap_check", "label": "爪间距监测", "kind": "distance", "partId": "jaw_l", "targetPartId": "jaw_r"}
  ],
  "solver": {
    "substepHz": 240,
    "solverIterations": 24,
    "integrator": "auto"
  }
}
```

- **`partMaterials`**：键为 `placements[].id`。`densityGcm3` 范围 0.05 至 25 g/cm³（未指定零件默认按 PLA 取 1.25 g/cm³），`friction` 范围 0 至 5，`restitution` 范围 0 至 1。可选 `preset` 对应第 12.2 节内置材料键。
- **`probes`**：虚拟传感器列表，`kind` 取 `"body_kinematics"`（位姿/线速度/角速度/动能）、`"distance"`（两零件中心距）、`"joint"`（关节位移/转速）或 `"force"`（外力/接触力监测）。
- **`solver`**：`substepHz` 为 60 至 1000 的整数；`solverIterations` 为 4 至 200 的整数；`integrator` 取 `"auto"`、`"implicit"`、`"implicitfast"` 或 `"pgs"`。

<a id="fem"></a>

## 11. 机械有限元强度仿真 design.femCase

保存静力强度与刚度有限元分析工况。网格划分、位移场、应力张量与安全系数云图取决于当前三维几何，打开或修改几何后由工作台重新求解。`design.femCase` 既向后兼容精简五字段格式，也支持多支座滑动约束、多种施力模式（合力、三维点载荷、法向压强、扭矩）、自重/离心/温差体积载荷以及屈服强度安全系数校核。

### 11.1 完整结构示例与根字段

```json
{
  "targetPartId": "left",
  "fixedFace": "z-",
  "supports": [
    {"kind": "face", "face": "z-", "dof": "fixed", "region": [0.0, 1.0, 0.0, 1.0]}
  ],
  "loads": [
    {
      "id": "load_tip",
      "label": "顶端下压载荷",
      "kind": "force",
      "face": "z+",
      "force": [15, 0, -120],
      "region": [0.2, 0.8, 0.2, 0.8]
    },
    {
      "id": "load_twist",
      "label": "安装面扭矩",
      "kind": "torque",
      "face": "z+",
      "force": [0, 0, 0],
      "torqueNm": [0, 0, 0.8]
    }
  ],
  "bodyLoad": {
    "gravity": [0, 0, -9.81],
    "deltaTempC": 25
  },
  "materialPreset": "aluminum",
  "youngModulus": 69000,
  "poissonRatio": 0.33,
  "yieldStrength": 276,
  "ultimateStrength": 310,
  "density": 2.7,
  "thermalExpansion": 0.0000236,
  "safetyFactorTarget": 1.5,
  "resolution": 16
}
```

| 字段 | 类型与约束 |
|---|---|
| `fixedFace` | 必填兼容主固定面，严格取 `x-`、`x+`、`y-`、`y+`、`z-`、`z+` 之一（CAD / STL 坐标系，Z 向上）。提供 `supports` 时建议与首条面支座保持一致 |
| `supports` | 可选数组，1 至 8 项边界支座，见 11.2。省略时等价于对整个 `fixedFace` 施加全固定约束 |
| `loads` | 数组，0 至 16 项表面或局部点载荷，见 11.3。无体积载荷 `bodyLoad` 时至少含 1 项启用的外部载荷 |
| `bodyLoad` | 可选对象，全局体积/惯性/热膨胀载荷（`gravity`、`centrifugal`、`deltaTempC`），见 11.3 |
| `youngModulus` | 必填有限正数，弹性模量 $E$，单位 MPa（即 $\text{N/mm}^2$） |
| `poissonRatio` | 必填数字，泊松比 $\nu$，满足 $-1 < \nu < 0.5$ |
| `yieldStrength` | 可选有限正数，材料屈服强度 $\sigma_y$，单位 MPa。提供后求解器计算逐单元安全系数 $SF = \sigma_y / \sigma_{\text{vm}}$ 及屈服单元占比 |
| `ultimateStrength` | 可选有限正数，抗拉强度极限 $\sigma_u$，单位 MPa |
| `density` | 可选正数，材料密度 $\rho$，单位 g/cm³（范围 $\le 30$），用于自重、离心力与零件质量估算 |
| `thermalExpansion` | 可选数字，线热膨胀系数 $\alpha$，单位 $1/\text{K}$（绝对值 $\le 0.01$），配合 `bodyLoad.deltaTempC` 计算热应力 |
| `materialPreset` | 可选字符串，材料预设键（如 `"aluminum"`、`"steel"`、`"steel_45"`、`"titanium_tc4"`、`"polymer"`、`"carbon_nylon"`、`"custom"`） |
| `safetyFactorTarget` | 可选正数，设计目标安全系数，范围 0.5 至 50，缺省 1.5 |
| `targetPartId` | 可选字符串或 `null`。指定 `placements[].id` 时单独编译并校核该零件；省略或 `null` 时分析整机合并实体 |
| `resolution` | 必填整数，最长包围轴方向的体素六面体网格划分格数，范围 **4 至 28** |
| `extensions` | 可选对象，外部有限元网格器或高阶求解器的附加参数，无损保留 |

### 11.2 边界支座 supports 与面内归一化区域

- **面内坐标 `region`**：格式为 `[u0, u1, v0, v1]`，满足 $0 \le u_0 < u_1 \le 1$ 且 $0 \le v_0 < v_1 \le 1$，省略时覆盖整个端面。U、V 按全局 `X, Y, Z` 顺序取除面法线之外的两个轴：`x-`/`x+` 面取 `Y/Z`，`y-`/`y+` 面取 `X/Z`，`z-`/`z+` 面取 `X/Y`。
- **支座条目 `supports[]`**：
  - `kind`：`"face"`（默认，包围端面或子区域）或 `"point"`（三维局部球域支座，需提供 `point: [x,y,z]` mm，可选 `radius` mm）。
  - `dof`：`"fixed"`（默认，锁死节点 $u_x = u_y = u_z = 0$）或 `"roller"`（滑动/对称支承，仅锁死端面法向位移 $u_n = 0$，允许切向泊松自由伸缩）。也可通过 `lockAxes: [bool, bool, bool]` 显式指定锁定的全局轴。
  - `projectToExposed`：可选布尔值。为 `true` 时沿端面法线向内投射到每个网格柱最外层暴露的实体表面，适合 L 型支架台阶面等不在外包络极值面上的安装垫面。
  - **刚体自由度消除要求**：所有启用支座组合后，必须在 X、Y、Z 三个方向均有位移约束并足以消除刚体平移与转动，否则共轭梯度求解器会拒绝发散工况并给出提示。

### 11.3 外部载荷 loads 与体积载荷 bodyLoad

`loads[]` 中每项支持以下四种 `kind`（省略 `kind` 时：含 `point` 字段按 `"point"`，否则按 `"force"`，完全兼容旧文件）：

| `kind` | 必填字段与物理语义 |
|---|---|
| `"force"` | `face` + 非零 `force: [Fx,Fy,Fz]`（单位 N）。按双线性形函数面积权重将总合力分布到该端面（或 `region` 子区域）的实体表面节点 |
| `"point"` | `point: [x,y,z]`（CAD 坐标 mm）+ 非零 `force: [Fx,Fy,Fz]`（N），可选 `radius`（作用半径 mm，省略时按约 1.6 倍网格尺寸平滑分配到邻近外表面节点）。支持用户在 3D 视口直接点击任意孔壁或悬臂表面施力 |
| `"pressure"` | `face` + 非零 `pressure`（单位 MPa = N/mm²），`force` 写 `[0,0,0]`。**正值表示沿内法线 $-\mathbf{n}$ 压入零件表面**，负值表示沿外法线 $+\mathbf{n}$ 拉伸表面，总合力自动等于 $-P \cdot A_{\text{eff}} \cdot \mathbf{n}$ |
| `"torque"` | `face` + 非零 `torqueNm: [Tx,Ty,Tz]`（单位 N·m），`force` 写 `[0,0,0]`。围绕受载区域的面积质心 $\mathbf{r}_c$ 求解三维截面极惯性张量 $\mathbf{J}\boldsymbol{\omega} = 1000\,\mathbf{T}$，生成节点分布力 $\mathbf{f}_i = w_i (\boldsymbol{\omega} \times (\mathbf{r}_i - \mathbf{r}_c))$，严格保证净合力为零且净力矩等于设定扭矩/弯矩 |

每条载荷还可选带 `id`、`label`、`enabled`（默认 `true`）、`region` 和 `projectToExposed`。当只有一个全固定整面约束且未启用 `projectToExposed` 时，面载荷的 `face` 不可与该全固定面完全重合。

**全局体积与热载荷 `bodyLoad`**：
- `gravity`: `[gx, gy, gz]`（单位 m/s²），按单元体积与 `density` 计算重力或高 G 冲击过载并分配至八个角节点。
- `centrifugal`: `{"axisOrigin":[x0,y0,z0], "axisDir":[ax,ay,az], "rpm":1200}`，按角速度 $\omega = 2\pi \cdot \text{rpm}/60$ 对每个节点施加径向离心力 $m_i \omega^2 \mathbf{r}_\perp$，适用于高速齿轮、飞轮与旋转摇臂强度校核。
- `deltaTempC`: 有限非零数字 $\Delta T$（°C 或 K），引入线热膨胀本构项 $\boldsymbol{\sigma} = \lambda \operatorname{tr}(\boldsymbol{\varepsilon})\mathbf{I} + 2\mu\boldsymbol{\varepsilon} - (3\lambda+2\mu)\alpha \Delta T\,\mathbf{I}$，用于评估受约束结构的热胀冷缩应力。

**运行时强度输出指标**（不写入 `design.json`，打开后实时求解或写入 `simulations.studies[].outputs` 摘要）：八高斯点均方根 von Mises 等效应力 $\sigma_{\text{vm}}$、第一主应力（最大拉应力 $\sigma_1$）、第三主应力 $\sigma_3$、Tresca 最大切应力 $\tau_{\max}$、最小屈服安全系数 $SF_{\min}$、屈服单元计数、弹性应变能（mJ）、支座反力（N）及支座反力矩（N·mm）。

<a id="extensible-sim"></a>

## 12. 统一工程材料库与可扩展多物理场仿真框架

为满足机械设计向多工况对比、刚柔耦合、模态振动、稳态/瞬态热分析、流体 CFD、疲劳寿命及第三方求解器扩展的需求，SCADZ v1 在保持几何绝对兼容的前提下提供标准化的 `design.materials`、`design.simulations`、`extensions` 与 `sim/` 归档附件机制。

### 12.1 扩展设计原则与安全降级契约

1. **几何优先、绝不阻塞打开**：任何读取器遇到不认识的仿真域（`domain`）、未知求解器名（`engine`）、缺少本地求解插件或可选仿真字段校验失败时，**必须保留 `placements`、`parts` 和 `main.scad` 正常加载三维模型**，仅跳过无效的可选仿真条目。
2. **标准化扩展槽无损往返**：工作台在打开并重新保存 `.scadz` 时，会对以下扩展槽执行防原型污染与有限数值清洗后**原样写回**：
   - `manifest.capabilities`、`manifest.extensions`
   - `design.materials`、`design.simulations`、`design.extensions`
   - `design.placements[].materialId`、`design.placements[].extensions`
   - `design.simCase.extensions`、`design.femCase.extensions`
   - ZIP 归档中 `sim/` 目录下的所有辅助文件（`sim/<path>`）
3. **命名空间约定**：标准仿真域使用小写下划线标识符（见 12.3 表）；第三方机构或实验性物理场建议使用 `"vendor:<组织名>/<子域>"` 或 `"x-<自定义名>"`（允许字符 `[A-Za-z0-9_.:/-]`，长度不超过 80），避免与未来核心规范冲突。
4. **权威输入与派生缓存分离**：`design.json` 只保存仿真输入参数与轻量级摘要指标（如峰值应力、安全系数、一阶固有频率），**不要**把数兆字节的体素节点位移数组或瞬态帧序列塞入 `design.json`。若外部工具确需随包携带大型激励曲线或结果快照，应放入归档的 `sim/` 目录并在 `study.artifactPaths` 中登记相对路径，且整包解压总容量仍须遵守第 3.2 节的 32 MiB 上限。

### 12.2 共享工程材料字典 design.materials

各零件实例可通过 `placements[i].materialId` 引用 `design.materials` 中的自定义材料键，或直接引用内置标准材料键，实现一套材料属性同时驱动多体动力学质量惯量、接触摩擦以及有限元弹性模量、屈服强度和热膨胀计算。

```json
{
  "materials": {
    "alu_6061_t6": {
      "id": "alu_6061_t6",
      "name": "6061-T6 铝合金",
      "category": "metal",
      "densityGcm3": 2.70,
      "youngModulusMpa": 69000,
      "poissonRatio": 0.33,
      "yieldStrengthMpa": 276,
      "ultimateStrengthMpa": 310,
      "friction": 0.45,
      "restitution": 0.15,
      "thermalConductivityWmK": 167,
      "specificHeatJkgK": 896,
      "thermalExpansionPerK": 0.0000236,
      "dampingRatio": 0.004,
      "extensions": {"anodized": true}
    }
  }
}
```

**内置标准材料 ID 参考表**（可直接用于 `materialId`、`simCase.partMaterials[].preset` 和 `femCase.materialPreset`）：

| 内置 ID | 材料名称 | 密度 g/cm³ | 模量 $E$ (MPa) | 泊松比 $\nu$ | 屈服 $\sigma_y$ (MPa) | 线膨胀 $\alpha$ (1/K) |
|---|---|---:|---:|---:|---:|---:|
| `aluminum` | 6061-T6 铝合金 | 2.70 | 69000 | 0.33 | 276 | `2.36e-5` |
| `aluminum_7075` | 7075-T6 航空铝 | 2.81 | 71700 | 0.33 | 503 | `2.34e-5` |
| `steel` | Q235 结构钢 | 7.85 | 200000 | 0.30 | 235 | `1.20e-5` |
| `steel_45` | 45# 调质钢 | 7.85 | 206000 | 0.29 | 355 | `1.15e-5` |
| `stainless_304` | 304 不锈钢 | 7.93 | 193000 | 0.29 | 205 | `1.72e-5` |
| `titanium_tc4` | TC4 钛合金 | 4.43 | 110000 | 0.34 | 880 | `0.86e-5` |
| `brass` | H62 黄铜 | 8.43 | 105000 | 0.34 | 200 | `1.85e-5` |
| `polymer` | PLA 打印塑料 | 1.25 | 3000 | 0.35 | 45 | `6.80e-5` |
| `abs` | ABS 工程塑料 | 1.05 | 2200 | 0.37 | 38 | `9.00e-5` |
| `petg` | PETG 韧性塑料 | 1.27 | 2100 | 0.36 | 48 | `6.00e-5` |
| `nylon_pa6` | PA6 尼龙 | 1.14 | 2800 | 0.39 | 65 | `8.00e-5` |
| `pom` | POM 赛钢/聚甲醛 | 1.41 | 3100 | 0.35 | 62 | `11.0e-5` |
| `carbon_nylon` | 碳纤尼龙 PA-CF | 1.28 | 7500 | 0.33 | 95 | `3.20e-5` |
| `rubber_tpu` | TPU / 橡胶弹性体 | 1.20 | 25 | 0.47 | 12 | `15.0e-5` |

### 12.3 多工况与多物理场容器 design.simulations

当一个工程需要保存**多组对比工况**（例如“额定负载 50 N”与“极限冲击 200 N”两套强度方案）或包含**模态、热传导、流体、疲劳及多场耦合**设置时，将其写入 `design.simulations`。当前激活的运动工况与静力强度工况仍同步写入顶层 `design.simCase` 与 `design.femCase`，保证只读这两个字段的轻量工具也能直接运行默认工况。

```json
{
  "simulations": {
    "schemaVersion": 1,
    "units": {
      "length": "mm", "mass": "g", "time": "s",
      "force": "N", "stress": "MPa", "temperature": "C", "angle": "deg"
    },
    "activeStudyId": "study_fem_overload",
    "studies": [
      {
        "id": "study_motion_nominal",
        "name": "额定负载运动与弹簧复位",
        "domain": "rigid_body",
        "engine": "rapier3d",
        "enabled": true,
        "coordinateSystem": "cad_z_up",
        "simCase": {
          "gravityEnabled": true,
          "groundEnabled": true,
          "groundFriction": 0.85,
          "timeScale": 1,
          "autoConnect": true,
          "concaveMode": "auto",
          "groundedIds": ["base"],
          "ungroundedIds": [],
          "concaveIds": [],
          "actuators": {},
          "joints": [],
          "transmissions": [],
          "forces": [
            {"id": "f1", "partId": "left", "enabled": true, "force": [0, 0, -80], "waveform": "constant"}
          ]
        }
      },
      {
        "id": "study_fem_overload",
        "name": "左支座 200N 极限强度校核",
        "domain": "fem_static",
        "engine": "voxel_h8_pcg",
        "enabled": true,
        "targetIds": ["left"],
        "coordinateSystem": "cad_z_up",
        "femCase": {
          "targetPartId": "left",
          "fixedFace": "z-",
          "loads": [{"face": "z+", "force": [20, 0, -200]}],
          "materialPreset": "aluminum",
          "youngModulus": 69000,
          "poissonRatio": 0.33,
          "yieldStrength": 276,
          "safetyFactorTarget": 1.5,
          "resolution": 16
        },
        "outputs": {
          "maxStressMpa": 14.8,
          "minSafetyFactor": 18.6,
          "verdict": "pass"
        }
      },
      {
        "id": "study_thermal_01",
        "name": "电机座稳态温升分析",
        "domain": "thermal_steady",
        "engine": "external_fem_thermal",
        "enabled": true,
        "targetIds": ["base", "left"],
        "coordinateSystem": "cad_z_up",
        "boundaryConditions": [
          {"kind": "convection", "face": "z+", "filmCoeffWm2K": 12.5, "ambientTempC": 25}
        ],
        "loads": [
          {"kind": "heat_power", "partId": "left", "watts": 8.5}
        ],
        "parameters": {"referenceTempC": 25},
        "solver": {"tolerance": 1e-7, "maxIterations": 2000},
        "artifactPaths": ["sim/thermal_steady_profile.json"]
      },
      {
        "id": "study_modal_01",
        "name": "整机前 6 阶固有频率模态",
        "domain": "fem_modal",
        "enabled": true,
        "boundaryConditions": [{"kind": "fixed", "face": "z-"}],
        "parameters": {"modeCount": 6, "freqRangeHz": [0, 2500]}
      }
    ],
    "couplings": [
      {
        "id": "cpl_thermal_to_stress",
        "fromStudyId": "study_thermal_01",
        "toStudyId": "study_fem_overload",
        "kind": "thermal_stress",
        "enabled": true,
        "mapping": {"sourceField": "temperatureC", "targetField": "deltaTempC"}
      }
    ]
  }
}
```

**标准仿真域 `domain` 分类规范**：

| `domain` 值 | 物理场与用途 | 推荐载荷与配置载体 |
|---|---|---|
| `rigid_body` / `multibody` | 刚体/多体运动学、关节传动、弹簧阻尼与接触碰撞动力学 | `study.simCase` |
| `fem_static` | 线弹性/热弹性静力刚度、应力分布与屈服安全系数校核 | `study.femCase` |
| `fem_modal` | 结构自由/约束模态固有频率与振型分析 | `boundaryConditions` + `parameters.modeCount` |
| `fem_buckling` | 受压细长杆件或薄壁结构的屈曲临界载荷系数分析 | `study.femCase` 或 `loads` + `parameters.modeCount` |
| `fem_fatigue` | 交变载荷下的高周/低周疲劳寿命与 S-N 损伤评估 | `loads`（含应力比 $R$、循环次数）+ `parameters` |
| `thermal_steady` / `thermal_transient` | 稳态或瞬态热传导、对流散热与温升分布 | `boundaryConditions`（定温/对流/辐射）+ `loads`（热源功率 W） |
| `fluid_cfd` | 内流道压降、外流场风阻升力及流固耦合边界输入 | `boundaryConditions`（速度入口/压力出口/壁面）+ `parameters`（流体粘度/密度） |
| `electromagnetic` | 电机气隙转矩、电磁铁吸力或线圈焦耳热分析 | `loads`（电流/安匝数）+ `parameters` |
| `tolerance_kinematics` | 尺寸公差链、运动包络扫掠与最小装配间隙检查 | `parameters` + `targetIds` |
| `vendor:<ns>/<name>` / `x-<name>` | 第三方 CAE 插件或行业专用仿真扩展 | `parameters`、`boundaryConditions`、`loads`、`artifactPaths`、`extensions` |

<a id="api"></a>

## 13. 读取优先级、实现差异和接口

### 13.1 工作台 TypeScript

`parseScadzArchive(bytes, fallbackTitle)` 返回 `{design, meta, previewStl, simFiles, sourceKind}`，其中 `previewStl` 为 `ArrayBuffer` 或 `null`，`simFiles` 为归档内 `sim/*` 辅助文件数组（无则省略）。以下顺序对诊断旧文件很重要。

1. 开头为 `PK 03 04` 时进入 ZIP 读取，执行第 3 节限制。对归一化的路径做忽略大小写查找，读取清单和预览。
2. 一旦找到内容非空的 `design.json`，就对该 JSON 解析、规范化后立即返回，`sourceKind="scadz"`。错误 JSON 抛异常。合法但字段不全的设计可能变成空工程。不会把独立的 `main.scad` 或 `parts/` 自动补进设计。
3. 若设计条目缺失或内容为空，依次选择 `main.scad`、首个不在 `parts/` 下的 SCAD、任意 SCAD。以脚本模式返回，将 `parts/` 中的 SCAD 收入文件表。找不到有效入口时报错。
4. 非 ZIP 数据按 UTF-8 读取。若能解析为带 `shapes` 数组、`placements` 数组或字符串 `script` 的旧 JSON，返回 `sourceKind="json"`。否则按普通 SCAD 文本返回 `sourceKind="scad"`。这些是兼容输入，生成器仍须输出真正的 ZIP。
5. Studio 普通打开时，无已放置对象且脚本非空会包装为一件。有实例时会清除 `script`，交由实例生成当前场景。自动恢复有独立逻辑。部分旧机器人示例还会在加载阶段迁移。

**兼容示例**　项目里的 `示例_参数支架.scadz` 只有 `main.scad` 和 `project.json`。它可通过脚本回退路径打开。当前 v1 读取器不会从该 `project.json` 取出嵌套的 `design`。新文件请按第 3 节写三份根文件。

### 13.2 桌面原生 C# 与命令行

- Studio 桌面工作台打开 SCADZ 时把归档字节交给 TypeScript 解析。`--native` 编辑器、`--scadz-to-scad` 和 `--render` 的原生路径则先读 `main.scad`，缺失时查找非 `parts/` 目录中的 SCAD。它们不使用 `design.json` 重建装配。
- 原生代码对 `use <parts/...>` 做有限展平，详见第 8 节。只有 `design.json` 的工程可能在工作台显示正常而无法原生渲染。反之，只有主脚本的工程会缺少原有多件编辑结构。
- C# `--scad-to-scadz` 可以把变换保留在零件源码中，外部坐标和旋转均为零，实例为 `hole=false`。主脚本可能采用 `use <parts/...>`。ID 命名、分件和变换写法与 TS 转换器可不同。
- 原生编辑器从脚本重新保存时会重建基础工程，可能丢失原来的仿真、有限元、预览、预设和手工指定的零件信息。需要保留这些信息时应基于原 `design.json` 修改并同步重建归档。
- `autosave.scadz` 和配套的 `autosave.json` 是工作台外部恢复文件。不要将本机绝对路径、用户目录或自动恢复状态写入交换文件。

### 13.3 项目内 TypeScript 用法

以下导入以调用文件位于 `studio/src` 为例。已有完整设计时直接打包，几何与实例数量由调用方确定。

```ts
import {
  buildScadzArchive, convertDesignToStandaloneScad, parseScadzArchive,
} from './cad/scadzProject'
import type { CadProjectDesign } from './cad/model'

export async function packageDesign(design: CadProjectDesign) {
  const mainSource = convertDesignToStandaloneScad(design, {
    includeRoundtripMarkers: true,
  })
  const bytes = buildScadzArchive(design, { mainSource, colorScheme: 'cornfield' })
  const readback = await parseScadzArchive(bytes, design.title)
  if (readback.sourceKind !== 'scadz' ||
      readback.design.placements.length !== design.placements.length) {
    throw new Error('装配回读失败，请检查实例字段和旧版图元')
  }
  return bytes
}
```

上例面向 `shapes=[]` 的新设计。`buildScadzArchive` 直接使用 `options.mainSource ?? design.script ?? ''`，不会仅因存在实例而生成主脚本。传入装配时务必指定非空 `mainSource`。`packScadzProject(design, mainScadSource, meta)` 是同一打包器的快捷入口，`unpackScadzProject` 是解析函数的别名。

普通界面保存采用 `projectMainSource(design)`。它在 `script !== null` 时优先返回脚本，包括空字符串。普通组件工程可进入独立导出路径。部分仅含 `kit_`、`sim_`、`solid_`、`rt_` 文件的仿真工程还会内联内置执行器库。其余工程可能使用带 `use` 的主脚本。

已有 SCAD 源码时可以让转换器推断实例，以下示例嵌入两个外部文件。

```ts
import { scadToScadz } from './cad/scadzProject'

const input = `include <config/dims.scad>
use <parts/support.scad>
part_support(w);
translate([pitch,0,0]) part_support(w);`

export const bytes = scadToScadz(input, {
  fileName: 'pair.scad',
  granularity: 'smart',
  strictDependencies: true,
  atomicModules: ['part_support'],
  scadFiles: {
    'config/dims.scad': 'w=16; pitch=32;',
    'parts/support.scad': 'module part_support(w=16) { cube([w,12,4]); }',
  },
})
```

| 接口或选项 | 类型和作用 |
|---|---|
| `scadToScadz(source, options)` | 同步返回 `Uint8Array`。按二进制写盘。内部生成带标记的主脚本 |
| `scadzToScad(bytes, options)` | 异步返回单文件 SCAD 字符串。可设 `fallbackTitle` 及 `includeRoundtripMarkers`，后者默认真 |
| `decomposeScadToDisassemblableDesign` | 先检查 `design`、`basePlacements`、`strategyUsed`、`summary`、`partSummaries` |
| `title`、`fileName` | 工程标题、源文件名。建议只给文件名，避免在标题中泄露本机路径 |
| `granularity` | `smart` 默认、`fine` 更细、`single` 整体。`maxParts` 默认 64，自动拆解时限制到 1 至 80。这是拆解算法的预算，与 ZIP 条目上限分开计算 |
| `entryModules`、`atomicModules` | 字符串数组。前者显式指定可无参调用的根模块，后者阻止继续拆分指定模块 |
| `holeMode` | 默认 `baked_in_parts` 或 `detachable_holes`。单个顶层差集可能自动拆出可移动孔。要求固定分组时直接构建 `placements` |
| `explosionMode` | `assembled` 默认、`axial_z`、`radial_xy`、`grid_layout`。`explosionDistanceMm` 默认 0。可传 `partBounds` 提供局部网格边界 |
| `scadFiles`、`resolveInclude` | 相对于入口目录的路径到源码的映射，或同步回调，映射优先。回调接收归一化路径，返回源码或空值 |
| `strictDependencies` | 建议为 `true`，缺失、循环或嵌套超过 24 层的 SCAD 引用会报错。实际读取外部文件的回调应检查路径是否在允许目录内 |
| `resolveAssetPath` | 同步回调，将相对资产路径改写为目标环境可读的路径 |
| `previewStl`、`colorScheme`、`projection`、`customizerPresets`、`capabilities`、`extensions`、`simFiles` | 传给打包器的附加项，分别对应可选的 `ArrayBuffer` 预览、第 4 节所列清单元数据以及 `sim/*` 辅助仿真文件 |

### 13.4 Windows 命令行

在程序所在目录运行。以下以第 2 节生成的工程为例，输出名应选未使用的路径。PowerShell 管道使调用方等待桌面程序返回。两个转换命令省略输出参数时，默认使用输入路径更换扩展名。

```powershell
.\OpenSCADGreen.exe --scadz-to-scad .\twin_support.scadz .\check_main.scad | Out-Host
.\OpenSCADGreen.exe --render .\twin_support.scadz .\check_assembly.stl | Out-Host
.\OpenSCADGreen.exe --scad-to-scadz .\check_main.scad .\rebuilt.scadz | Out-Host
```

第三条命令用于检查从脚本重建工程的行为。不要用它覆盖需要保留全部设计元数据的原文件。要检查原始 ZIP 内的 `main.scad` 是否自包含，应另外把这个条目单独写到空目录并由 OpenSCAD 直接编译，避免命令行的自动展平掩盖缺失依赖。

<a id="check"></a>

## 14. 验收与排错

### 14.1 交付清单

- [ ] 输出为真实的 SCADZ 字节。无外层目录、重复路径、危险路径、损坏 CRC、截断条目、超限数据或遗漏的根文件。
- [ ] 读取清单并验证格式 ID、数字版本、UTC 时间和标题。严格解析两个 JSON 文件，核对必填字段和数值类型。
- [ ] 预先列出期望的实体、切削体和各自数量。回读后比较 ID 集合、文件、调用、标签、坐标、旋转、颜色和孔属性，不能只比较总数。
- [ ] 规范化换行后核对所有同名源码。每个 `call` 在自己的 `source` 中都能找到入口。每个实例在场景和标记中各出现一次。
- [ ] 在隔离目录独立编译 `main.scad`。再将每个实例的 `source + "\n" + call` 单独编译，保留原本的局部坐标。对于三维零件，应检查没有缺失模块、未定义变量或空几何，网格数据有限且体积为正。
- [ ] 用实例变换和全局减料重新组装，和主脚本对照。检查基本几何、变换、布尔边界、孔位置、重复件和关键尺寸。几何树重排时，可以额外比较包围盒、体积和质心。这些数值相同并不能证明所有局部曲面完全相同。
- [ ] 若提供预览，检查对应当前模型。若提供运动仿真（含外力、弹簧、零件物理材质）、有限元强度仿真或多物理场 `simulations` 套件，回读核对全部交叉引用、单位、坐标系及 `extensions` / `sim/*` 无损保留，并实际运行求解核验力平衡与安全系数。
- [ ] 在目标程序打开、选择、移动、复位、另存、重开。需要 SCAD 往返时再导出单文件，重新导入后比较实例及几何。

### 14.2 本文生成器的参考结果

按第 2 节默认参数生成后，本仓库内的实测结果如下。三角形划分可能随渲染后端变化，不应把三角形数写成格式限制。

| 检查 | 预期或本次参考值 |
|---|---|
| 归档 | 三个根文件、三个零件文件，无预览 |
| 设计归一化 | 5 个实例，ID 为 `base`、`left`、`right`、`bore_l`、`bore_r` |
| 引用复用 | 左右支座同为 `demo_post.scad`，两个孔同为 `demo_bore.scad` |
| 坐标与旋转 | 右支座 `[18,0,10]`，`rz=90`。孔中心的 X 坐标分别为 −18、18 |
| 装配包围盒 | 最小点 `[-30,-12,0]`，最大点 `[30,12,16]`，单位 mm |
| 体积 | 使用 64 边近似孔的 Manifold 结果约 `9966.522 mm³` |
| 独立编译 | 5 个对象均生成非空正体积 STL，含 2 个切削体 |
| 导出和重建 | TypeScript 导出与 C# 提取的主脚本均通过装配几何对照，从标记恢复的实例属性一致 |

### 14.3 常见故障

| 症状 | 应检查的位置 |
|---|---|
| 双击能看到模型，却不能单独选中零件 | 查看 `design.placements` 是否只含一个实例，是否只有主脚本，或旧工程是否被包装成一个对象 |
| Studio 显示正确，命令行导出为空 | 检查 `main.scad` 是否为空、只有声明没有调用、缺失依赖，或 ZIP 本地头长度未写入 |
| 命令行正常，Studio 少件或空白 | 检查 `design.json` 根层级、实例必填字段、数值是否误写成字符串、`hole` 是否为布尔值 |
| 修改了 `parts/*.scad` 但几何不变 | 同步 `parts[].source`、同名实例的 `source` 和 `main.scad`，刷新或去掉过期预览 |
| 重复件消失、修改一件带动另一件 | 检查重复实例 ID、同名但内容不同的源码或模块，核对 `call` 的实参 |
| 孔切穿邻件，移动后孔留在原地 | 把只属于一个零件的切削写入该零件模块内部 |
| 重新导入 SCAD 后位置错误 | 核对标记和实际变换是否一致，检查是否在源码内和位姿字段中重复施加了变换 |
| 换机后文字或模型消失 | 检查本机绝对路径、缓存文件、字体、外部网格、第三方 SCAD 库和路径大小写 |
| 仿真方向或安装点错误 | 检查实例 ID、定转子角色、关节 `World` 字段的 Y/Z 映射以及外力 `forces` 的 CAD Z 轴向上约定和角度单位 |
| 有限元报分离实体或刚体漂移 | 多零件含间隙装配请选择单件 `targetPartId` 分析；使用滑动支承 `roller` 时确保 X/Y/Z 三向自由度均已被约束组合消除 |
| 文件很小却提示超出限制 | 检查解压总大小、目录条目数、`sim/*` 附件体积和在各实例中重复保存的大段源码 |

<a id="code"></a>

## 15. 实现依据与本地参考

后续升级时，优先检视以下文件中的写入、读取和规范化函数。本文的示例无需访问这些相对链接即可运行。

| 主题 | 仓库内源码 |
|---|---|
| v1 身份、清单、`sim/*` 附件打包与回读 | [scadzProject.ts](studio/src/cad/scadzProject.ts) |
| ZIP 路径、Store、解压与 CRC | [wokwiInterop.ts](studio/src/engine/wokwiInterop.ts) |
| 设计、材料、可扩展多物理场套件与字段清洗 | [model.ts](studio/src/cad/model.ts) · [simulationSuite.ts](studio/src/cad/simulationSuite.ts) · [jsonExtensions.ts](studio/src/cad/jsonExtensions.ts) · [localProjects.ts](studio/src/engine/localProjects.ts) |
| 拆解、独立导出、标记还原与爆炸视图 | [scadScadzConverter.ts](studio/src/cad/scadScadzConverter.ts) · [scadSyntax.ts](studio/src/cad/scadSyntax.ts) |
| 现场渲染、工作台读写、主题 | [openscadEngine.ts](studio/src/cad/openscadEngine.ts) · [CadStudio.tsx](studio/src/cad/CadStudio.tsx) · [openScadThemes.ts](studio/src/cad/openScadThemes.ts) |
| 机械仿真、施加外力、弹簧阻尼与双物理内核 | [simCase.ts](studio/src/cad/simCase.ts) · [SimForceSpringSettings.tsx](studio/src/cad/SimForceSpringSettings.tsx) · [rapierSimulation.ts](studio/src/cad/rapierSimulation.ts) · [mujocoSimulation.ts](studio/src/cad/mujocoSimulation.ts) · [simGraphBuilder.ts](studio/src/cad/simGraphBuilder.ts) |
| 有限元强度求解、多载荷、安全系数与 3D 视口云图 | [femCase.ts](studio/src/cad/femCase.ts) · [femSolver.ts](studio/src/cad/femSolver.ts) · [CadFemPanel.tsx](studio/src/cad/CadFemPanel.tsx) · [FemFieldView.tsx](studio/src/cad/FemFieldView.tsx) · [femViewportOverlay.ts](studio/src/cad/femViewportOverlay.ts) |
| 桌面归档和命令行 | [ScadzArchive.cs](src/OpenScadGreen/ScadzArchive.cs) · [Program.cs](src/OpenScadGreen/Program.cs) · [SystemIntegration.cs](src/OpenScadGreen/SystemIntegration.cs) |
| 多文件、仿真与强度回归测试 | [verify_scad_assemblies.mjs](tests/verify_scad_assemblies.mjs) · [verify_fem_and_sim_extensions.mjs](tests/verify_fem_and_sim_extensions.mjs) · [scad_geometry.mjs](tests/scad_geometry.mjs) |
| 案例 | [示例项目.scadz](示例项目.scadz) · [50 套验证清单](SCADZ_50套验证/验证清单.md) · [通用拆解方法](SCAD转SCADZ_模块化拆解与验证.md) |
