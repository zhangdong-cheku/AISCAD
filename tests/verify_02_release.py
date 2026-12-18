"""AISCAD 0.2.x Automated Release Verification & Fault-Injection Suite (Zero-HTTP Architecture).

Covers:
1. Brand, Metadata, File Associations & CLI (`--version`, `--selftest`, `--selftest-webview`, `cli` passthrough, `--associate`)
2. Zero Listening TCP Ports, Origin Isolation (`https://aiscad.local` vs cross-origin -> 403), Path Sandbox (`C:\\Windows\\win.ini` -> 403, unapproved save -> 403, URL whitelist -> 403), and 256 MB Payload Ceiling (`>256 MB` -> 413)
3. Mega-model S1 (500 spheres, $fn=48 -> 1,150,000 triangles, 54.8 MB binary STL) zero-copy `/api/blob/<id>` file stream & Job Object peakMemoryMB
4. Heavy render S2 (3,000 spheres, $fn=64) live `/api/openscad/progress` & `< 2s` `/api/openscad/cancel` termination
5. Headless Chrome UI checks over virtual host `https://aiscad.local/index.html` (no horizontal overflow at 1440x900, 960x620, 1090x820; About AISCAD modal; licenses; live F5 render via Web Worker STL parser)
"""
import json
import os
import re
import struct
import subprocess
import threading
import time
import winreg
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

from inproc_host_harness import InProcHostHarness, APP_URL

ROOT = Path(__file__).resolve().parents[1]
APP_VERSION = (ROOT / 'VERSION').read_text(encoding='utf-8').strip() if (ROOT / 'VERSION').exists() else '0.2.1'
EXE = ROOT / 'AISCAD.exe'
QA_DIR = Path(os.environ.get('AISCAD_QA_DIR') or (ROOT / 'data' / 'qa-02-release'))
QA_DIR.mkdir(parents=True, exist_ok=True)


def test_cli_and_associations():
    print('[1/5] Testing AISCAD.exe CLI (--version, --selftest, --selftest-webview, cli passthrough, --associate)...')
    assert EXE.exists(), f'Missing {EXE}'

    ver = subprocess.run([str(EXE), '--version'], capture_output=True, text=True, encoding='utf-8', timeout=20)
    assert ver.returncode == 0, ver.stderr
    assert f'AISCAD  {APP_VERSION}' in ver.stdout, ver.stdout
    assert '墨刻具身工场 · 张工的车库 出品' in ver.stdout, ver.stdout
    assert 'MOOC2.AI' in ver.stdout, ver.stdout

    st = subprocess.run([str(EXE), '--selftest', str(QA_DIR / 'selftest.png')], capture_output=True, text=True, encoding='utf-8', timeout=60)
    assert st.returncode == 0 and f'OK product=AISCAD version={APP_VERSION}' in st.stdout, st.stdout + st.stderr
    assert 'peakMB=' in st.stdout, st.stdout

    # Real WebView2 COM in-process virtual-host + WebResourceRequested + SHCreateStreamOnFileEx self-test
    wv_st = subprocess.run([str(EXE), '--selftest-webview'], capture_output=True, text=True, encoding='utf-8', timeout=60)
    assert wv_st.returncode == 0 and 'OK transport=inproc-webview2 origin=https://aiscad.local' in wv_st.stdout, wv_st.stdout + wv_st.stderr
    assert 'blobBytes=684' in wv_st.stdout, wv_st.stdout
    print(f'  -> Real WebView2 zero-HTTP self-test passed: {wv_st.stdout.strip()}')

    # OpenSCAD CLI passthrough: AISCAD.exe cli -o out.stl -D box_w=42 in.scad
    in_scad = QA_DIR / 'cli_passthrough.scad'
    out_stl = QA_DIR / 'cli_passthrough.stl'
    in_scad.write_text('box_w = 10;\ncube([box_w, 20, 5], center=true);\n', encoding='utf-8')
    if out_stl.exists():
        out_stl.unlink()
    cli_res = subprocess.run(
        [str(EXE), 'cli', '-o', str(out_stl), '-D', 'box_w=42', str(in_scad)],
        capture_output=True,
        text=True,
        encoding='utf-8',
        timeout=60,
    )
    assert cli_res.returncode == 0 and out_stl.exists() and 'vertex 21 ' in out_stl.read_text(encoding='utf-8'), cli_res.stderr

    # File associations
    assoc = subprocess.run([str(EXE), '--associate'], capture_output=True, text=True, encoding='utf-8', timeout=20)
    assert assoc.returncode == 0, assoc.stderr
    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r'Software\Classes\.scadz') as k:
        val, _ = winreg.QueryValueEx(k, '')
        assert val == 'AISCAD.scadz', f'Expected AISCAD.scadz, got {val}'
    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r'Software\Classes\.scad') as k:
        val, _ = winreg.QueryValueEx(k, '')
        assert val == 'AISCAD.scad', f'Expected AISCAD.scad, got {val}'
    print('  -> CLI & file associations passed.')


def test_server_security_megamodel_and_ui():
    with InProcHostHarness() as host:
        print('[2/5] Testing zero TCP listeners, origin isolation, path sandbox, and 413 body limit...')
        listening_ports = host.count_listening_tcp_ports()
        assert listening_ports == 0, f'Expected 0 listening TCP ports on StudioServer process, found {listening_ports}'

        # Cross-origin caller -> 403
        st_cors, _, _ = host.call('GET', '/api/status', origin='https://evil.example')
        assert st_cors == 403, f'Expected 403 on cross-origin caller, got {st_cors}'

        # Trusted virtual origin /api/status -> 200
        st_ok, raw_status, _ = host.call('GET', '/api/status')
        assert st_ok == 200
        status_obj = json.loads(raw_status.decode('utf-8'))
        assert status_obj['productName'] == 'AISCAD'
        assert status_obj['version'] == APP_VERSION
        assert status_obj['transport'] == 'inproc-webview2'
        assert status_obj['about']['publisher'] == '墨刻具身工场 · 张工的车库 出品'
        assert status_obj['features']['legacyOpenScadGui'] is False

        # Offline 3B AI must strictly use native C++ llama-server.exe (never WebAssembly)
        st_ai, raw_ai, _ = host.call('POST', '/api/ai/status', body=b'{}')
        assert st_ai == 200, f'Expected 200 from /api/ai/status, got {st_ai}'
        ai_obj = json.loads(raw_ai.decode('utf-8'))
        assert ai_obj.get('executionBackend') == 'native-cpp', f'Expected native-cpp AI backend, got {ai_obj}'
        assert ai_obj.get('usesWebAssembly') is False, f'Offline 3B AI must not use WebAssembly: {ai_obj}'
        assert str(ai_obj.get('runtimePath', '')).lower().endswith('llama-server.exe'), f'Expected native llama-server.exe path: {ai_obj}'

        # Arbitrary system file read -> 403
        st_winini, _, _ = host.call('POST', '/api/file/read', body=json.dumps({'path': r'C:\Windows\win.ini'}))
        assert st_winini == 403, f'Expected 403 reading C:\\Windows\\win.ini, got {st_winini}'

        # Authorized bundled example read -> 200
        st_ex, _, _ = host.call('POST', '/api/file/read', body=json.dumps({'path': str(ROOT / '示例_参数支架.scadz')}))
        assert st_ex == 200, f'Expected 200 reading bundled example, got {st_ex}'

        # Unapproved direct file overwrite -> 403
        st_overwrite, _, _ = host.call(
            'POST', '/api/file/save',
            body=json.dumps({'path': str(QA_DIR / 'unapproved.scadz'), 'base64': 'UEs='}),
        )
        assert st_overwrite == 403, f'Expected 403 on unapproved save overwrite, got {st_overwrite}'

        # Non-whitelisted external URL -> 403
        st_url, _, _ = host.call('POST', '/api/system/open-url', body=json.dumps({'url': 'https://evil.example/phish'}))
        assert st_url == 403, f'Expected 403 on non-whitelisted URL, got {st_url}'

        # Oversized Content-Length (> 256 MB) -> 413 without allocating
        st_413, _, _ = host.call('POST', '/api/openscad/render', body=b'', declared_length=300 * 1024 * 1024)
        assert st_413 == 413, f'Expected 413 on 300MB declared payload, got {st_413}'
        print('  -> Zero TCP ports, origin guard, sandbox & payload limit checks passed.')

        # ------------------------------------------------------------------
        # 3. Mega-model S1 (500 spheres, 1.15M tris, 54.8 MB STL) via Binary Blob
        # ------------------------------------------------------------------
        print('[3/5] Testing S1 mega-model (500 spheres, 1.15M triangles, 54.8 MB STL) binary blob pipeline...')
        s1_code = '$fn=48; for(i=[0:499]) translate([(i%25)*12, floor(i/25)*12, 0]) sphere(5);'
        st_s1, raw_s1, _ = host.call(
            'POST', '/api/openscad/render',
            body=json.dumps({'code': s1_code, 'binaryBlob': True, 'jobId': 'bench-s1'}),
        )
        assert st_s1 == 200, raw_s1
        s1_obj = json.loads(raw_s1.decode('utf-8'))
        assert s1_obj['ok'] is True, f'S1 render failed: {s1_obj}'
        assert s1_obj['base64'] == '', 'Expected zero Base64 payload when binaryBlob=True'
        assert s1_obj['triangles'] == 1_150_000, f'Expected 1,150,000 triangles, got {s1_obj["triangles"]}'
        assert s1_obj['peakMemoryMB'] > 50, f'Expected Job Object peakMemoryMB > 50, got {s1_obj["peakMemoryMB"]}'

        t_blob = time.perf_counter()
        st_blob, stl_bytes, _ = host.call('GET', s1_obj['blobUrl'])
        blob_ms = round((time.perf_counter() - t_blob) * 1000, 1)
        assert st_blob == 200
        assert len(stl_bytes) == 84 + 1_150_000 * 50, f'Unexpected STL length: {len(stl_bytes)}'
        tri_header = struct.unpack_from('<I', stl_bytes, 80)[0]
        assert tri_header == 1_150_000
        print(f'  -> S1 54.8 MB STL rendered ({s1_obj["elapsedMs"]} ms, peak {s1_obj["peakMemoryMB"]} MB) & streamed in {blob_ms} ms!')

        # ------------------------------------------------------------------
        # 4. Live Progress & < 2s Cancellation on S2 (3,000 spheres, $fn=64)
        # ------------------------------------------------------------------
        print('[4/5] Testing S2 heavy render live progress & <2s cancellation...')
        s2_code = '$fn=64; for(i=[0:2999]) translate([(i%60)*12, floor(i/60)*12, 0]) sphere(5);'
        s2_result = {}

        def run_s2():
            st_code, payload, _ = host.call(
                'POST', '/api/openscad/render',
                body=json.dumps({'code': s2_code, 'binaryBlob': True, 'jobId': 'cancel-s2'}),
            )
            s2_result['status'] = st_code
            s2_result['data'] = json.loads(payload.decode('utf-8'))

        worker = threading.Thread(target=run_s2, daemon=True)
        worker.start()

        saw_running = False
        for _ in range(25):
            time.sleep(0.15)
            _, raw_prog, _ = host.call('POST', '/api/openscad/progress', body=json.dumps({'jobId': 'cancel-s2'}))
            prog = json.loads(raw_prog.decode('utf-8'))
            if prog.get('running'):
                saw_running = True
                break
        assert saw_running, 'Expected /api/openscad/progress to report running=True for S2'

        t_cancel = time.perf_counter()
        st_can, raw_can, _ = host.call('POST', '/api/openscad/cancel', body=json.dumps({'jobId': 'cancel-s2'}))
        assert st_can == 200 and json.loads(raw_can.decode('utf-8'))['cancelledCount'] >= 1
        worker.join(timeout=5.0)
        cancel_elapsed = time.perf_counter() - t_cancel
        assert not worker.is_alive(), 'S2 render thread did not exit promptly after cancel'
        assert cancel_elapsed < 2.0, f'Cancellation took {cancel_elapsed:.2f}s (expected < 2.0s)'
        assert s2_result['data']['cancelled'] is True, s2_result
        print(f'  -> S2 cancelled cleanly in {cancel_elapsed*1000:.0f} ms.')

        # ------------------------------------------------------------------
        # 5. Headless Chrome Playwright UI Verification over virtual host
        # ------------------------------------------------------------------
        print('[5/5] Testing Studio UI (responsive toolbar, About modal, licenses, cut items, F5 render)...')
        page_errors = []
        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel='chrome', headless=True, args=['--enable-unsafe-swiftshader'])
            page = browser.new_page(viewport={'width': 1440, 'height': 900})
            page.on('pageerror', lambda e: page_errors.append(str(e)))
            host.attach_playwright(page)
            page.goto(APP_URL)
            page.get_by_test_id('cad-sim-toggle-btn').wait_for(timeout=15000)
            page.wait_for_timeout(500)

            for w, h in [(1440, 900), (960, 620), (1090, 820)]:
                page.set_viewport_size({'width': w, 'height': h})
                page.wait_for_timeout(250)
                cw, sw = page.locator('[role=toolbar]').first.evaluate('(e)=>[e.clientWidth, e.scrollWidth]')
                assert cw == sw, f'Toolbar overflow at {w}x{h}: clientWidth={cw}, scrollWidth={sw}'

            page.set_viewport_size({'width': 1360, 'height': 860})

            page.get_by_role('button', name=re.compile(r'设计')).first.click()
            menu_text = page.locator('[role=menu]').first.inner_text()
            assert '官方 OpenSCAD 原界面' not in menu_text, f'Cut item still visible: {menu_text}'
            page.keyboard.press('Escape')

            page.get_by_test_id('cad-footer-about-btn').click()
            modal = page.get_by_test_id('about-aiscad-modal')
            modal.wait_for()
            txt = modal.inner_text()
            assert 'AISCAD' in txt
            assert APP_VERSION in txt
            assert '墨刻具身工场 · 张工的车库 出品' in txt
            assert 'MOOC2.AI' in txt

            page.get_by_test_id('about-licenses-tab').click()
            lic_box = page.get_by_test_id('about-licenses-content')
            expect(lic_box).to_contain_text('GPL-2.0+', timeout=10000)
            page.screenshot(path=str(QA_DIR / 'about-aiscad-02.png'))
            page.get_by_label('关闭关于窗口').click()
            expect(modal).not_to_be_visible()

            page.locator('input[accept=".scadz,.scad,.json,.zip"]').set_input_files(str(ROOT / '示例_参数支架.scadz'))
            page.wait_for_timeout(400)
            page.get_by_test_id('cad-render-f5-btn').click()
            page.wait_for_timeout(400)
            expect(page.locator('footer[role=status]')).to_contain_text('渲染完成', timeout=45000)
            page.screenshot(path=str(QA_DIR / 'studio-aiscad-02-rendered.png'))

            assert not page_errors, f'Page errors occurred: {page_errors}'
            browser.close()
        print('  -> Studio UI & binary worker render passed with 0 errors!')


if __name__ == '__main__':
    test_cli_and_associations()
    test_server_security_megamodel_and_ui()
    print('\nALL AISCAD ZERO-HTTP RELEASE VERIFICATION TESTS PASSED!')
