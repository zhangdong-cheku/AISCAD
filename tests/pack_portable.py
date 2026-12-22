"""Build portable AISCAD release package (reads VERSION, embeds build_meta.json, trimmed runtime, Win10/11 Standard & Win7 Compat modes)."""
import argparse
import hashlib
import json
import os
from datetime import datetime
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED, ZIP_STORED

parser = argparse.ArgumentParser()
parser.add_argument('--with-models', action='store_true', help='Bundle 3.3 GB offline GGUF AI weights')
parser.add_argument('--mechanics', '--robot', dest='mechanics', action='store_true', help='Include 22 MuJoCo transmission lessons')
parser.add_argument('--win7-compat', action='store_true', help='Build Win7 SP1 WASM-first compatibility package')
parser.add_argument('--trim-mesa', action='store_true', default=True, help='Exclude 171 MB Mesa software OpenGL DLLs unused by CLI Manifold & WebView2 Studio')
parser.add_argument('--keep-mesa', dest='trim_mesa', action='store_false', help='Keep Mesa software OpenGL DLLs for CLI --render .png')
parser.add_argument('--out-dir', default='', help='Output directory for zip & SHA256SUMS.txt (defaults to H:/ZDDISK2027/aiscad-work/releases/dist if present, else repo root)')
parser.add_argument('--stable-names', action='store_true', help='Use canonical release filenames without daily date stamp (auto-enabled when --out-dir points to releases/)')
opt = parser.parse_args()

root = Path(__file__).resolve().parents[1]
version_file = root / 'VERSION'
version = version_file.read_text(encoding='utf-8').strip() if version_file.exists() else '0.2.1'
stamp = datetime.now().strftime('%Y%m%d')

default_external_dist = Path(r'H:\ZDDISK2027\aiscad-work\releases\dist')
out_dir = Path(opt.out_dir).resolve() if opt.out_dir else (default_external_dist if default_external_dist.exists() else root)
out_dir.mkdir(parents=True, exist_ok=True)

use_stable_names = opt.stable_names or out_dir.name.lower() == 'releases'
if opt.win7_compat:
    variant = 'Win7_Compat_Portable_WASM' if use_stable_names else 'Win7_Compat_WASM'
else:
    if use_stable_names:
        variant = 'Win10_Win11_Portable_Offline' if opt.with_models else 'Win10_Win11_Portable_Lite'
    else:
        variant = 'Win10_Win11_Offline' if opt.with_models else 'Win10_Win11_Lite'
if opt.mechanics:
    variant = 'Mechanics_' + variant

if use_stable_names:
    out = out_dir / f'AISCAD_v{version}_{variant}.zip'
else:
    out = out_dir / f'AISCAD_v{version}_{stamp}_{variant}.zip'
    if out.exists():
        out = out_dir / f'AISCAD_v{version}_{stamp}_{datetime.now().strftime("%H%M%S")}_{variant}.zip'

ALLOWED_AI_EXES = {'llama-server.exe'}
# Unused remote RPC & server-only/cancelled CPU ISA backend variants (keep x64, sse42, haswell, skylakex, icelake, alderlake, zen4; keep mtmd.dll because llama-server-impl.dll links it statically)
EXCLUDED_AI_DLLS = {
    'ggml-rpc.dll',
    'ggml-cpu-cannonlake.dll',
    'ggml-cpu-cooperlake.dll',
    'ggml-cpu-cascadelake.dll',
    'ggml-cpu-sapphirerapids.dll',
    'ggml-cpu-piledriver.dll',
    'ggml-cpu-sandybridge.dll',
    'ggml-cpu-ivybridge.dll',
}
UNUSED_WEBVIEW2_MANAGED_DLLS = {
    'microsoft.web.webview2.core.dll',
    'microsoft.web.webview2.winforms.dll',
    'openscadwebview2host.dll',
}
MESA_GUI_ONLY_DLLS = {'libLLVM-22.dll', 'libgallium_wgl.dll', 'opengl32.dll', 'libSPIRV-Tools.dll'}

# Maps archive path (relative to AISCAD/) -> real disk Path
file_entries: dict[str, Path] = {}
for rel_str in (
    'AISCAD.exe',
    'AISCAD.cmd',
    'THIRD_PARTY_NOTICES.txt',
    'LICENSE.txt',
    'README.md',
    'PRIVACY.md',
    'SECURITY.md',
    'CHANGELOG.md',
    'licenses/README.txt',
    'licenses/GPL-2.0.txt',
    'licenses/Apache-2.0.txt',
    'licenses/MIT-llama.cpp.txt',
    'licenses/MIT-three.js.txt',
    '示例项目.scadz',
    '示例_参数支架.scadz',
):
    file_entries[rel_str] = root / rel_str

if opt.mechanics:
    folder = root / '物理仿真示例'
    lessons = sorted(folder.glob('*/*.scadz'))
    assert len(lessons) == 22, '先运行 node tests/robot.mjs --export'
    for path in lessons:
        file_entries[path.relative_to(root).as_posix()] = path
    file_entries['物理仿真示例/上课和试运行.txt'] = root / '物理仿真示例/上课和试运行.txt'
    file_entries['物理仿真示例/01 直齿轮脱开对照.scadz'] = root / '物理仿真示例/01 直齿轮脱开对照.scadz'
    assert any((root / 'studio/dist/assets').glob('mujoco-*.wasm')), '需先构建内含 MuJoCo 的工作台'

external_runtime = Path(r'H:\ZDDISK2027\aiscad-work\runtime')
def resolve_runtime_subdir(rel_sub: str) -> Path:
    local_p = root / 'runtime' / rel_sub
    if local_p.exists():
        return local_p
    ext_p = external_runtime / rel_sub
    return ext_p if ext_p.exists() else local_p

# 1. Studio frontend dist + native WebView2 loader
for folder, base_dir in (('runtime/webview2', resolve_runtime_subdir('webview2')), ('studio/dist', root / 'studio/dist')):
    for file in sorted(base_dir.rglob('*')):
        if not file.is_file() or file.is_symlink():
            continue
        name = (Path(folder) / file.relative_to(base_dir)).as_posix()
        if file.name.lower() in UNUSED_WEBVIEW2_MANAGED_DLLS:
            continue
        if not opt.win7_compat and '/fixed109/' in name:
            continue
        if not opt.mechanics and name.startswith('studio/dist/lessons/transmission/'):
            continue
        file_entries[name] = file

# 2. OpenSCAD runtime
scad_base = resolve_runtime_subdir('OpenSCAD')
for file in sorted(scad_base.rglob('*')):
    if not file.is_file() or file.is_symlink():
        continue
    rel = (Path('runtime/OpenSCAD') / file.relative_to(scad_base)).as_posix()
    fname = file.name
    if opt.win7_compat and file.parent == scad_base and fname.lower().endswith(('.exe', '.com', '.dll', '.cmd')):
        continue
    if opt.trim_mesa and fname in MESA_GUI_ONLY_DLLS:
        continue
    file_entries[rel] = file

if opt.win7_compat and resolve_runtime_subdir('OpenSCAD-win7').exists():
    w7_base = resolve_runtime_subdir('OpenSCAD-win7')
    for file in sorted(w7_base.rglob('*')):
        if file.is_file() and not file.is_symlink():
            file_entries[(Path('runtime/OpenSCAD-win7') / file.relative_to(w7_base)).as_posix()] = file

# 3. Trimmed AI runtime (llama-server.exe + required runtime DLLs; excluded on Win7 compat)
if not opt.win7_compat:
    ai_base = resolve_runtime_subdir('ai')
    for file in sorted(ai_base.rglob('*')):
        if not file.is_file() or file.is_symlink():
            continue
        name = (Path('runtime/ai') / file.relative_to(ai_base)).as_posix()
        low = file.name.lower()
        if name.startswith('runtime/ai/models/') or name.endswith(('.part', '.log', '.tmp')):
            continue
        if file.suffix.lower() == '.exe' and low not in ALLOWED_AI_EXES:
            continue
        if low.endswith('-impl.dll') and low != 'llama-server-impl.dll':
            continue
        if low in EXCLUDED_AI_DLLS:
            continue
        file_entries[name] = file

    if opt.with_models:
        model_search_dirs = [
            Path(os.environ['AISCAD_MODELS_DIR']) if os.environ.get('AISCAD_MODELS_DIR') else None,
            root / 'runtime/ai/models',
            Path(r'H:\ZDDISK2027\aiscad-work\models'),
            root / 'data/models',
        ]
        for model in ('Nanbeige4.3-3B-Q4_K_M', 'Nanbeige4.3-3B-Dflash2-Q4_K_M'):
            found_model = next((d / f'{model}.gguf' for d in model_search_dirs if d and (d / f'{model}.gguf').exists()), None)
            assert found_model is not None, f'缺少权重文件: {model}.gguf'
            file_entries[f'runtime/ai/models/{model}.gguf'] = found_model

assert 'studio/dist/index.html' in file_entries
if not opt.win7_compat:
    assert 'runtime/OpenSCAD/openscad.com' in file_entries
    assert 'runtime/ai/llama-server.exe' in file_entries
    assert 'runtime/ai/mtmd.dll' in file_entries

build_meta_path = root / 'data/build_meta.json'
if build_meta_path.exists():
    build_meta_bytes = build_meta_path.read_bytes()
else:
    build_meta_bytes = json.dumps({
        'buildId': datetime.now().strftime('%Y%m%d.%H%M'),
        'commit': f'release-{version}',
        'version': version,
    }).encode('utf-8')

default_features = (
    '{\r\n'
    '  "channel": "beta",\r\n'
    '  "editor": true,\r\n'
    '  "customizer": true,\r\n'
    '  "scadzAssembly": true,\r\n'
    '  "scadConverter": true,\r\n'
    '  "autosave": true,\r\n'
    '  "partsLibrary": true,\r\n'
    '  "physicsSim": true,\r\n'
    '  "mujocoTransmission": true,\r\n'
    '  "curriculum": true,\r\n'
    f'  "localAi": {"false" if opt.win7_compat else "true"},\r\n'
    '  "remoteAi": true,\r\n'
    '  "labsEnabled": true,\r\n'
    '  "fem": true,\r\n'
    '  "partWebSearch": true,\r\n'
    '  "wokwi": false,\r\n'
    '  "glbToScad": true,\r\n'
    '  "legacyOpenScadGui": false,\r\n'
    '  "devtools": false\r\n'
    '}\r\n'
)

readme_text = (
    f'AISCAD v{version} ({variant}) · {datetime.now().strftime("%Y-%m-%d")}\r\n'
    '墨刻具身工场 · 张工的车库 出品 · MOOC2.AI (https://mooc2.ai)\r\n'
    '（原 OpenSCAD 绿色版 2.0 的后继产品）\r\n\r\n'
    '【快速启动】\r\n'
    '1. 将整个 AISCAD 文件夹完整解压到任意可写目录，双击运行 AISCAD.exe（勿直接在压缩包预览窗口内双击；若系统拦截，可右键压缩包→属性→勾选“解除锁定”后再解压）。\r\n'
    '2. 命令行诊断与版本核查：AISCAD.exe --version  |  自检：AISCAD.exe --selftest\r\n'
    '3. 100% 兼容 OpenSCAD 原生脚本命令行：AISCAD.exe -o out.stl -D k=v input.scad\r\n'
    '4. 安全模式（遇到老旧显卡异常或内存紧缺时）：按住 Shift 启动，或运行 AISCAD.exe --safe-mode\r\n\r\n'
    '【系统要求】\r\n'
    + (
        '- 本包为 Windows 7 SP1 / Windows 8.1 兼容版：默认启用内置 WebAssembly 几何引擎，建议配合 WebView2 Fixed Runtime 109 (置于 runtime\\webview2\\fixed109) 及 .NET Framework 4.8。\r\n'
        if opt.win7_compat else
        '- 标准版面向 64 位 Windows 10 (1809+) / Windows 11，内存 8 GB 及以上（8 GB 机器已自动启用单并发渲染与 AI 内存互斥守护）。\r\n'
    )
    + (
        '- 本包已内含离线大模型权重。\r\n'
        if opt.with_models else
        '- 精简包默认不含 3.3 GB 离线大模型权重。可在“AI 建模”中配置远程 OpenAI 兼容接口，或在 16 GB+ 电脑上按需下载/挂载本地 GGUF 权重。\r\n'
    )
    + '\r\n第三方开源组件许可声明见 THIRD_PARTY_NOTICES.txt（本软件内置遵循 GPL-2.0+ 的开源 OpenSCAD 引擎，非官方背书分发）。\r\n'
)

tmp_out = out.with_suffix(out.suffix + '.tmp')
if tmp_out.exists():
    tmp_out.unlink()

with ZipFile(tmp_out, 'x', ZIP_DEFLATED, compresslevel=9) as archive:
    archive.writestr('AISCAD/使用说明.txt', readme_text.encode('utf-8-sig'))
    archive.writestr('AISCAD/data/features.json', default_features.encode('utf-8'))
    archive.writestr('AISCAD/data/build_meta.json', build_meta_bytes)
    for rel_arc, disk_path in sorted(file_entries.items()):
        archive.write(
            disk_path,
            'AISCAD/' + rel_arc,
            compress_type=ZIP_STORED if rel_arc.endswith('.gguf') else ZIP_DEFLATED,
        )

with ZipFile(tmp_out) as archive:
    assert archive.testzip() is None
    names = set(archive.namelist())
    for req in (
        'AISCAD/LICENSE.txt',
        'AISCAD/licenses/GPL-2.0.txt',
        'AISCAD/PRIVACY.md',
        'AISCAD/THIRD_PARTY_NOTICES.txt',
        'AISCAD/data/build_meta.json',
    ):
        assert req in names, f'发布包缺少必需文件: {req}'

tmp_out.replace(out)

# Rebuild SHA256SUMS.txt & release.json cleanly for all current-version zips in out_dir
all_zips = sorted(out_dir.glob(f'AISCAD_v{version}_*.zip'))
sum_lines = []
packages_meta = []
for zpath in all_zips:
    h = hashlib.sha256()
    with open(zpath, 'rb') as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b''):
            h.update(chunk)
    digest = h.hexdigest()
    sum_lines.append(f'{digest}  {zpath.name}')
    packages_meta.append({
        'fileName': zpath.name,
        'sizeBytes': zpath.stat().st_size,
        'sizeMB': round(zpath.stat().st_size / (1024 * 1024), 2),
        'sha256': digest,
        'license': 'MITNC-1.0 (AISCAD source) + third-party runtime notices',
    })

(out_dir / 'SHA256SUMS.txt').write_text('\r\n'.join(sum_lines) + '\r\n', encoding='utf-8')
release_manifest = {
    'product': 'AISCAD',
    'version': version,
    'license': 'MITNC-1.0',
    'generatedAt': datetime.now().isoformat(timespec='seconds'),
    'buildMeta': json.loads(build_meta_bytes.decode('utf-8')),
    'packages': packages_meta,
}
(out_dir / 'release.json').write_text(json.dumps(release_manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')

size_mb = round(out.stat().st_size / (1024 * 1024), 2)
print(f'{out} | {size_mb} MB ({out.stat().st_size} bytes) | {len(names)} entries verified')
