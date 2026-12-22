"""End-to-end verification for:
1. Windows file association binding for `.scad` + `.scadz` (`OpenSCADGreen.exe --associate`)
2. CLI `--scad-to-scadz` and `--scadz-to-scad` roundtrip conversion
3. Opening a `.scad` file automatically decomposes it into multiple disassemblable 3D objects
   and launches the dual-mode `SCAD -> SCADZ 多对象可拆装转化器` window (Algorithmic + AI + Exploded view)
4. Top-level `文件 (F) -> 导出设计为 .scad 文件…` button exports a standalone single-file `.scad`
"""
import base64
import json
import os
import subprocess
import tempfile
import winreg
from pathlib import Path
from subprocess import Popen, PIPE, CREATE_NO_WINDOW
from playwright.sync_api import sync_playwright, expect

qa = Path(os.environ.get('AISCAD_QA_DIR') or tempfile.mkdtemp(prefix='aiscad-conv-ui-'))
qa.mkdir(exist_ok=True, parents=True)

# 1. Verify C# file association binding (.scad + .scadz) & CLI conversion functions
exe_path = './AISCAD.exe'
assoc_proc = subprocess.run(
    [exe_path, '--associate'],
    capture_output=True,
    text=True,
    timeout=20,
)
print('Associate output:', assoc_proc.stdout.strip())
assert assoc_proc.returncode == 0

with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r'Software\Classes\.scad') as k:
    scad_prog_id, _ = winreg.QueryValueEx(k, '')
    assert scad_prog_id == 'AISCAD.scad', f'Expected AISCAD.scad, got {scad_prog_id}'

with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r'Software\Classes\.scadz') as k:
    scadz_prog_id, _ = winreg.QueryValueEx(k, '')
    assert scadz_prog_id == 'AISCAD.scadz', f'Expected AISCAD.scadz, got {scadz_prog_id}'

cli_scadz = qa / 'cli-42byg.scadz'
cli_scad = qa / 'cli-42byg-exported.scad'
r1 = subprocess.run(
    [exe_path, '--scad-to-scadz', 'tests/fixtures/generated-42byg.scad', str(cli_scadz)],
    capture_output=True,
    text=True,
    timeout=20,
)
assert r1.returncode == 0 and cli_scadz.exists() and cli_scadz.stat().st_size > 500, r1.stderr

r2 = subprocess.run(
    [exe_path, '--scadz-to-scad', str(cli_scadz), str(cli_scad)],
    capture_output=True,
    text=True,
    timeout=20,
)
assert r2.returncode == 0 and cli_scad.exists() and cli_scad.stat().st_size > 500, r2.stderr
print('CLI scad<->scadz verified:', cli_scadz.stat().st_size, 'bytes ->', cli_scad.stat().st_size, 'bytes')

# 2. Launch StudioServer in-process with `initialFile = generated-42byg.scad` (simulating user opening a .scad file!)
from inproc_host_harness import InProcHostHarness, APP_URL, APP_ORIGIN

initial_scad_path = str(Path('tests/fixtures/generated-42byg.scad').resolve())
errors = []
saved_scad_payloads = []

with InProcHostHarness(initial_file=initial_scad_path) as host:
    print('StudioServer URL (with initial .scad):', APP_URL)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='chrome', headless=True, args=['--enable-unsafe-swiftshader'])
        page = browser.new_page(viewport={'width': 1380, 'height': 900})
        page.on('pageerror', lambda e: errors.append(str(e)))
        host.attach_playwright(page)

        # Intercept `/api/file/save` when no WinForms SaveFileDialog callback is attached in headless harness
        def handle_save_route(route):
            if route.request.method.upper() == 'OPTIONS':
                route.fulfill(
                    status=204,
                    headers={
                        'Access-Control-Allow-Origin': APP_ORIGIN,
                        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
                        'Access-Control-Allow-Headers': '*',
                    },
                )
                return
            import urllib.parse
            parsed = urllib.parse.urlparse(route.request.url)
            qs = urllib.parse.parse_qs(parsed.query)
            if qs.get('mode') == ['binary']:
                raw_bytes = route.request.post_data_buffer or b''
                suggested = qs.get('suggestedName', ['exported.scad'])[0]
            else:
                body = json.loads(route.request.post_data or '{}')
                raw_bytes = base64.b64decode(body.get('base64', ''))
                suggested = body.get('suggestedName', 'exported.scad')
            out_file = qa / f'ui-menu-{suggested}'
            out_file.write_bytes(raw_bytes)
            saved_scad_payloads.append((suggested, out_file))
            route.fulfill(
                status=200,
                headers={
                    'Content-Type': 'application/json; charset=utf-8',
                    'Access-Control-Allow-Origin': APP_ORIGIN,
                },
                body=json.dumps({'ok': True, 'path': str(out_file), 'fileName': suggested}),
            )

        page.route('**/api/file/save*', handle_save_route)

        try:
            page.goto(APP_URL)
            test = page.get_by_test_id

            # Opening a .scad file must automatically execute split-import directly into the 3D workspace (no blocking modal)
            conv_modal = test('cad-scad-converter-modal')
            expect(conv_modal).not_to_be_visible()
            expect(page.locator('body')).to_contain_text('generated-42byg.scad', timeout=20000)
            expect(page.locator('body')).to_contain_text('5 个可拆装', timeout=30000)
            page.screenshot(path=str(qa / '01-auto-split-import-5-parts-workspace.png'))

            # On-demand Converter window from File menu still displays the 5 decomposed disassemblable motor parts & exploded preview
            test('cad-menu-file').click()
            test('cad-menu-scad-converter').click()
            conv_modal.wait_for(timeout=15000)
            expect(conv_modal).to_contain_text('已拆出 5 个对象')
            expect(test('cad-converter-parts-list')).to_contain_text('后端铝合金压铸端盖')
            expect(test('cad-converter-parts-list')).to_contain_text('中心 D 型扁位输出转子轴')

            # Trigger Z-axis exploded disassembly preview and watch parts separate live in 3D viewport!
            test('cad-converter-explode-axial_z').click()
            page.wait_for_timeout(1400)
            page.screenshot(path=str(qa / '02-exploded-z-live-preview.png'))

            # Apply and return to the 3D disassembly workspace
            test('cad-converter-apply-btn').click()
            expect(conv_modal).not_to_be_visible()
            page.wait_for_timeout(1200)
            page.screenshot(path=str(qa / '03-3d-disassemblable-workspace.png'))

            # Test Requirement 4: File Menu -> `导出设计为 .scad 文件…` (`cad-menu-export-scad`)
            test('cad-menu-file').click()
            export_btn = test('cad-menu-export-scad')
            expect(export_btn).to_be_visible()
            page.screenshot(path=str(qa / '04-file-menu-export-scad-button.png'))

            export_btn.click()
            page.wait_for_timeout(800)
            assert len(saved_scad_payloads) >= 1, 'Expected /api/file/save to receive exported .scad payload'
            suggested_name, exported_ui_scad = saved_scad_payloads[-1]
            assert suggested_name.lower().endswith('.scad'), f'Expected .scad filename, got {suggested_name}'
            exported_text = exported_ui_scad.read_text(encoding='utf8')
            print('Exported .scad from File menu:', suggested_name, len(exported_text), 'chars')
            assert '@scadz-part' in exported_text and 'union()' in exported_text

            # Test AI Semantic Conversion mode inside the Converter Window on a monolithic block
            test('cad-menu-file').click()
            test('cad-menu-scad-converter').click()
            conv_modal.wait_for(timeout=5000)
            conv_modal.get_by_text('查看 / 编辑输入 .scad 源码').click()
            src_box = conv_modal.locator('textarea')
            src_box.fill('$fn = 48;\nwidth = 44;\ndepth = 32;\nheight = 24;\ncube([width, depth, height], center = false);\n')
            test('cad-converter-mode-ai').click()
            test('cad-converter-ai-hint').fill('拆分为底部底座盒体和顶部盖板 2 个独立可拆装零件')
            test('cad-converter-run-ai-btn').click()

            # Wait for real local Nanbeige4.3-3B AI semantic split + Manifold compile check
            expect(test('cad-converter-run-ai-btn')).to_contain_text('重新用 AI 拆分转化', timeout=150000)
            modal_after_ai = conv_modal.inner_text()
            print('AI Converter Summary:', modal_after_ai[-500:])
            assert '已生成' in modal_after_ai
            page.screenshot(path=str(qa / '05-ai-semantic-split-result.png'))
            test('cad-converter-apply-btn').click()

            assert not errors, f'Page errors: {errors}'
            print('PASS: .scad association + CLI scad<->scadz + Auto Multi-Object Disassembly + Algorithmic & AI Converter Modal + File Menu Export .scad')
        finally:
            browser.close()
