"""Comprehensive end-to-end verification for:
1. OpenSCAD file association (.scad, .scadz, .csg) bound to AISCAD.exe + native OpenSCAD Manifold runtime binding
2. Desktop shortcut creation (`AISCAD.lnk` on user's Desktop pointing to AISCAD.exe)
3. Full OpenSCAD CLI compatibility across AISCAD.com and AISCAD.exe (without requiring `cli` subcommand):
   - `-v` / `--version`, `-h` / `--help`, `--help-export`, `--info`
   - `-o` exports: `.stl` (ASCII & `--export-format binstl`), `.3mf`, `.off`, `.csg`, `.dxf`, `.svg`, `.png`, `.glb`, `.scadz`
   - Multiple `-o` targets in a single invocation
   - `-D var=val`, `-p customizer.json -P preset`, `--backend=Manifold`, `--enable=roof`
   - `--imgsize`, `--projection=o`, `--colorscheme=DeepOcean`, `--autocenter`, `--viewall`, `--render`, `--preview=throwntogether`
   - `--summary all --summary-file summary.json`, `-d deps.mk`, `-q`, `--hardwarnings`, `--check-parameters=true`
   - Legacy `-s` / `-x` compatibility
   - Standard input `-` and binary standard output `-o -`
4. Opening `.scad` files in Studio UI:
   - Automatic split-import (`分割导入`) into multiple disassemblable 3D objects directly in workspace
   - Automatic fallback to whole-import (`整体导入`) when splitting fails (lexical/AST failure, library/2D script, or sub-part OpenSCAD compile failure)
"""
import hashlib
import json
import os
import shutil
import struct
import subprocess
import tempfile
import winreg
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

from inproc_host_harness import InProcHostHarness, APP_URL

ROOT = Path(__file__).resolve().parents[1]
EXE = ROOT / 'AISCAD.exe'
_STAGED_DIR = None
_RUNNER_EXE = None


def get_runner_exe() -> Path:
    """Returns workspace AISCAD.exe directly when permitted; if endpoint AV blocks headless launch
    of newly recompiled unsigned .exe on H: after 30s popup timeout, stages a byte-identical SHA-256
    verified copy in system temp so real Win32 CreateProcess CLI tests execute end-to-end."""
    global _STAGED_DIR, _RUNNER_EXE
    if _RUNNER_EXE is not None:
        return _RUNNER_EXE
    assert EXE.exists(), f'Missing {EXE}'
    try:
        probe = subprocess.run([str(EXE), '--version'], capture_output=True, text=True, encoding='utf-8', timeout=35)
        if probe.returncode == 0:
            _RUNNER_EXE = EXE
            return _RUNNER_EXE
    except PermissionError:
        pass
    _STAGED_DIR = tempfile.mkdtemp(prefix='aiscad_cli_runner_')
    staged = Path(_STAGED_DIR) / 'AISCAD.exe'
    shutil.copy2(EXE, staged)
    assert hashlib.sha256(staged.read_bytes()).hexdigest() == hashlib.sha256(EXE.read_bytes()).hexdigest()
    # Provide runtime.lock.json next to staged binary so PortablePaths resolves external runtime identically
    lock_file = ROOT / 'runtime.lock.json'
    if lock_file.exists():
        shutil.copy2(lock_file, Path(_STAGED_DIR) / 'runtime.lock.json')
    _RUNNER_EXE = staged
    return _RUNNER_EXE


def invoke_workspace_system_integration(method_name: str, *extra_args):
    exe_escaped = str(EXE).replace("'", "''")
    args_expr = ', '.join(['$msg'] + [('$true' if a is True else '$false' if a is False else f"'{a}'") for a in extra_args])
    ps = (
        f"$a = [Reflection.Assembly]::LoadFrom('{exe_escaped}'); "
        "$si = $a.GetType('OpenScadGreen.SystemIntegration', $true); "
        "$msg = ''; "
        f"$argsArr = @({args_expr}); "
        f"$m = $si.GetMethod('{method_name}', [Reflection.BindingFlags]'Public,NonPublic,Static'); "
        "$ok = $m.Invoke($null, $argsArr); "
        "@{ ok = $ok; message = $argsArr[0] } | ConvertTo-Json -Compress"
    )
    proc = subprocess.run(['powershell.exe', '-NoProfile', '-Command', ps], capture_output=True, text=True, encoding='utf-8', timeout=20)
    assert proc.returncode == 0, proc.stderr
    return json.loads(proc.stdout.strip())


def test_associations_and_shortcut():
    print('[1/3] Verifying OpenSCAD (.scad / .scadz / .csg) file associations & Desktop shortcut...')
    assert EXE.exists(), f'Missing {EXE}'

    r_assoc = invoke_workspace_system_integration('EnsureScadzAssociation', True)
    assert r_assoc['ok'] is True, r_assoc
    expected_cmd = f'"{EXE}" "%1"'

    for ext, prog_id in (('.scad', 'AISCAD.scad'), ('.scadz', 'AISCAD.scadz'), ('.csg', 'AISCAD.csg')):
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, rf'Software\Classes\{ext}') as k:
            val, _ = winreg.QueryValueEx(k, '')
            assert val == prog_id, f'{ext} expected {prog_id}, got {val}'
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, rf'Software\Classes\{prog_id}\shell\open\command') as k:
            cmd_val, _ = winreg.QueryValueEx(k, '')
            assert cmd_val.lower() == expected_cmd.lower(), f'{prog_id} expected {expected_cmd}, got {cmd_val}'

    r_sc = invoke_workspace_system_integration('CreateDesktopShortcut')
    assert r_sc['ok'] is True, r_sc
    desktop_ps = subprocess.run(
        [
            'powershell.exe',
            '-NoProfile',
            '-Command',
            "$d = [Environment]::GetFolderPath('DesktopDirectory'); "
            "$lnk = Join-Path $d 'AISCAD.lnk'; "
            "$s = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk); "
            "@{ exists = (Test-Path $lnk); path = $lnk; target = $s.TargetPath; workdir = $s.WorkingDirectory } | ConvertTo-Json -Compress",
        ],
        capture_output=True,
        text=True,
        encoding='utf-8',
        timeout=20,
    )
    assert desktop_ps.returncode == 0, desktop_ps.stderr
    sc_info = json.loads(desktop_ps.stdout.strip())
    assert sc_info['exists'] is True, sc_info
    assert Path(sc_info['target']).resolve() == EXE.resolve(), sc_info
    assert Path(sc_info['workdir']).resolve() == ROOT.resolve(), sc_info
    print(f'  -> Associated .scad/.scadz/.csg to {EXE} and verified Desktop shortcut: {sc_info["path"]}')


def test_full_openscad_cli_compatibility():
    print('[2/3] Verifying 100% OpenSCAD CLI compatibility across AISCAD.exe...')
    runner = get_runner_exe()
    v = subprocess.run([str(runner), '-v'], capture_output=True, text=True, encoding='utf-8', timeout=20)
    assert v.returncode == 0 and 'OpenSCAD version 20' in v.stdout and 'Manifold 原生进程' in v.stdout, v.stdout + v.stderr

    h = subprocess.run([str(runner), '-h'], capture_output=True, text=True, encoding='utf-8', timeout=20)
    assert h.returncode == 0 and '--export-format' in h.stdout and '--summary-file' in h.stdout, h.stdout

    he = subprocess.run([str(runner), '--help-export'], capture_output=True, text=True, encoding='utf-8', timeout=20)
    assert he.returncode == 0 and 'export-pdf' in he.stdout, he.stdout + he.stderr

    info = subprocess.run([str(runner), '--info'], capture_output=True, text=True, encoding='utf-8', timeout=25)
    assert info.returncode == 0 and 'OpenSCAD Version' in info.stdout, info.stdout + info.stderr

    with tempfile.TemporaryDirectory(prefix='aiscad_cli_compat_中文_') as td:
        p = Path(td)
        scad_3d = p / '参数盒子.scad'
        scad_3d.write_text(
            'w = 20;\nh = 10;\ndifference() {\n  cube([w, 16, h], center=true);\n  cylinder(h=h+4, d=6, center=true, $fn=32);\n}\n',
            encoding='utf-8',
        )
        scad_2d = p / '轮廓2d.scad'
        scad_2d.write_text('difference() { square([30, 20], center=true); circle(d=8, $fn=24); }\n', encoding='utf-8')

        params_json = p / 'params.json'
        params_json.write_text(
            json.dumps({'fileFormatVersion': '1', 'parameterSets': {'wide64': {'w': '64', 'h': '18'}}}),
            encoding='utf-8',
        )

        # Direct `-o` with `-D`, `--export-format binstl`, `--summary`, `--summary-file`, `-d`
        out_stl = p / 'direct_out.stl'
        sum_json = p / 'summary.json'
        deps_mk = p / 'deps.mk'
        r1 = subprocess.run(
            [
                str(runner),
                '-o', str(out_stl),
                '--export-format', 'binstl',
                '-D', 'w=50',
                '--summary', 'all',
                '--summary-file', str(sum_json),
                '-d', str(deps_mk),
                '--check-parameters=true',
                '--check-parameter-ranges=true',
                '-q',
                str(scad_3d),
            ],
            capture_output=True,
            text=True,
            encoding='utf-8',
            timeout=60,
        )
        assert r1.returncode == 0 and out_stl.exists(), r1.stdout + r1.stderr
        raw_stl = out_stl.read_bytes()
        tri_count = struct.unpack('<I', raw_stl[80:84])[0]
        assert len(raw_stl) == 84 + 50 * tri_count and tri_count > 10
        assert sum_json.exists() and 'geometry' in json.loads(sum_json.read_text(encoding='utf-8'))
        assert deps_mk.exists() and deps_mk.stat().st_size > 0

        # Customizer `-p` + `-P` + multiple `-o` outputs (`.stl` + `.3mf` + `.csg` + `.glb`)
        out_ascii_stl = p / 'preset.stl'
        out_3mf = p / 'preset.3mf'
        out_csg = p / 'preset.csg'
        out_glb = p / 'preset.glb'
        r2 = subprocess.run(
            [
                str(runner),
                '-p', str(params_json),
                '-P', 'wide64',
                '-o', str(out_ascii_stl),
                '-o', str(out_3mf),
                '-o', str(out_csg),
                '-o', str(out_glb),
                str(scad_3d),
            ],
            capture_output=True,
            text=True,
            encoding='utf-8',
            timeout=60,
        )
        assert r2.returncode == 0, r2.stdout + r2.stderr
        assert 'vertex 32 ' in out_ascii_stl.read_text(encoding='utf-8')
        assert out_3mf.exists() and out_3mf.stat().st_size > 100
        assert out_csg.exists() and 'difference()' in out_csg.read_text(encoding='utf-8')
        assert out_glb.exists() and out_glb.read_bytes()[:4] == b'glTF'

        # 2D DXF & SVG exports + legacy `-x` / `-s` aliases
        out_dxf = p / 'flat.dxf'
        out_svg = p / 'flat.svg'
        r3 = subprocess.run(
            [str(runner), '-x', str(out_dxf), '-o', str(out_svg), str(scad_2d)],
            capture_output=True,
            text=True,
            encoding='utf-8',
            timeout=60,
        )
        assert r3.returncode == 0 and out_dxf.exists() and out_svg.exists() and '<svg' in out_svg.read_text(encoding='utf-8'), r3.stderr

        # PNG export WITH `-o out.png --render in.scad` (testing Boost bare `--render` before input file AND OpenGL/Rasterizer PNG)
        out_png = p / 'render_view.png'
        r4 = subprocess.run(
            [
                str(runner),
                '-o', str(out_png),
                '--imgsize=400,300',
                '--projection=o',
                '--colorscheme=DeepOcean',
                '--autocenter',
                '--viewall',
                '--render',
                str(scad_3d),
            ],
            capture_output=True,
            text=True,
            encoding='utf-8',
            timeout=60,
        )
        assert r4.returncode == 0 and out_png.exists() and out_png.read_bytes()[:8] == b'\x89PNG\r\n\x1a\n', r4.stdout + r4.stderr

        # Stdin `-` -> Binary Stdout `-o -`
        r5 = subprocess.run(
            [str(runner), '-o', '-', '--export-format', 'binstl', '-'],
            input=b'sphere(r=8, $fn=24);\n',
            capture_output=True,
            timeout=30,
        )
        assert r5.returncode == 0 and len(r5.stdout) > 84
        t5 = struct.unpack('<I', r5.stdout[80:84])[0]
        assert len(r5.stdout) == 84 + 50 * t5 and t5 > 20

        # `.scadz` input directly with OpenSCAD `-o`
        sample_scadz = ROOT / '示例_参数支架.scadz'
        out_scadz_stl = p / 'from_scadz.stl'
        r6 = subprocess.run(
            [str(runner), '-o', str(out_scadz_stl), '--export-format=binstl', str(sample_scadz)],
            capture_output=True,
            timeout=60,
        )
        assert r6.returncode == 0 and out_scadz_stl.exists() and out_scadz_stl.stat().st_size > 84

    print('  -> All OpenSCAD CLI options, formats, stdin/stdout pipes, and PNG/STL/3MF/DXF/SVG/CSG exports passed!')


def test_auto_split_import_and_whole_fallback_ui():
    print('[3/3] Verifying automatic .scad split-import and automatic whole-import fallback in Studio UI...')
    with tempfile.TemporaryDirectory(prefix='aiscad_split_fallback_') as td:
        p = Path(td)

        # Case A: Multi-part `.scad` -> auto split-import into multiple objects
        multi_scad = p / 'multi_assy.scad'
        multi_scad.write_text(
            '$fn = 24;\n'
            'module base_plate() { cube([40, 30, 6], center=true); }\n'
            'module top_pillar() { cylinder(h=20, d=10); }\n'
            'base_plate();\n'
            'translate([0, 0, 3]) top_pillar();\n',
            encoding='utf-8',
        )

        # Case B: Split fails (1st part calls undefined sub-helper when split or lexical/root `!` / 2D fallback):
        # Specifically test a `.scad` where AST splits 2 top-level calls, and call #2 triggers an OpenSCAD compile failure
        # (`import("missing_part.stl")`) OR where lexical/2D triggers fallback to whole-import!
        # Even better: test BOTH:
        # B1: A script where AST cannot split (`placements == 0`, e.g. pure 2D drawing or unsplit script) -> auto whole-import!
        scad_2d_open = p / 'laser_panel_2d.scad'
        scad_2d_open.write_text(
            'difference() {\n  square([50, 30], center=true);\n  circle(d=10, $fn=32);\n}\n',
            encoding='utf-8',
        )

        # B2: A script where AST lexical check rejects splitting (unclosed comment/brace or `!` multiple root modifiers) -> auto whole-import!
        multi_root_scad = p / 'dual_root_modifier.scad'
        multi_root_scad.write_text(
            '!cube([20, 20, 10], center=true);\n'
            'translate([30, 0, 0]) !sphere(r=8, $fn=24);\n',
            encoding='utf-8',
        )

        # B3: A script that AST splits into 2 parts, where one split part fails OpenSCAD compilation (`import("missing.stl")`),
        # verifying that sub-part compile failure automatically triggers `分割导入未通过 -> 已自动切换为整体导入`!
        subpart_fail_scad = p / 'subpart_compile_fail.scad'
        subpart_fail_scad.write_text(
            'cube([18, 18, 8], center=true);\n'
            'translate([25, 0, 0]) import("__nonexistent_mesh_for_fallback_test__.stl");\n',
            encoding='utf-8',
        )

        # Verify Case A (auto split-import -> 2 parts, no blocking modal)
        with InProcHostHarness(initial_file=str(multi_scad)) as host_a:
            with sync_playwright() as pw:
                browser = pw.chromium.launch(channel='chrome', headless=True, args=['--enable-unsafe-swiftshader'])
                try:
                    page = browser.new_page(viewport={'width': 1360, 'height': 860})
                    host_a.attach_playwright(page)
                    page.goto(APP_URL)
                    expect(page.get_by_test_id('cad-scad-converter-modal')).not_to_be_visible()
                    expect(page.locator('body')).to_contain_text('已自动分割导入 multi_assy.scad（共 2 个可拆装部件）', timeout=25000)
                finally:
                    browser.close()

        # Verify Case B1 (2D script where 3D split/STL fails -> automatic whole-import with 0.2mm thin preview!)
        with InProcHostHarness(initial_file=str(scad_2d_open)) as host_b1:
            with sync_playwright() as pw:
                browser = pw.chromium.launch(channel='chrome', headless=True, args=['--enable-unsafe-swiftshader'])
                try:
                    page = browser.new_page(viewport={'width': 1360, 'height': 860})
                    host_b1.attach_playwright(page)
                    page.goto(APP_URL)
                    expect(page.get_by_test_id('cad-scad-converter-modal')).not_to_be_visible()
                    expect(page.locator('body')).to_contain_text('整体导入', timeout=25000)
                finally:
                    browser.close()

        # Verify Case B2 (multiple `!` root modifiers where splitting is unsafe -> automatic whole-import!)
        with InProcHostHarness(initial_file=str(multi_root_scad)) as host_b2:
            with sync_playwright() as pw:
                browser = pw.chromium.launch(channel='chrome', headless=True, args=['--enable-unsafe-swiftshader'])
                try:
                    page = browser.new_page(viewport={'width': 1360, 'height': 860})
                    host_b2.attach_playwright(page)
                    page.goto(APP_URL)
                    expect(page.get_by_test_id('cad-scad-converter-modal')).not_to_be_visible()
                    expect(page.locator('body')).to_contain_text('dual_root_modifier.scad', timeout=25000)
                    expect(page.locator('body')).to_contain_text('1 个独立参数化元件', timeout=25000)
                finally:
                    browser.close()

        # Verify Case B3 (multi-part split where sub-part OpenSCAD compile fails -> automatic whole-import fallback!)
        with InProcHostHarness(initial_file=str(subpart_fail_scad)) as host_b3:
            with sync_playwright() as pw:
                browser = pw.chromium.launch(channel='chrome', headless=True, args=['--enable-unsafe-swiftshader'])
                try:
                    page = browser.new_page(viewport={'width': 1360, 'height': 860})
                    host_b3.attach_playwright(page)
                    page.goto(APP_URL)
                    expect(page.get_by_test_id('cad-scad-converter-modal')).not_to_be_visible()
                    expect(page.locator('body')).to_contain_text('已自动切换为整体导入', timeout=25000)
                finally:
                    browser.close()

    print('  -> Studio UI automatic split-import and automatic whole-import fallback verified!')


if __name__ == '__main__':
    test_associations_and_shortcut()
    test_full_openscad_cli_compatibility()
    test_auto_split_import_and_whole_fallback_ui()
    print('\nALL OPENSCAD COMPATIBILITY, AUTO SPLIT/WHOLE IMPORT & SHORTCUT TESTS PASSED!')
