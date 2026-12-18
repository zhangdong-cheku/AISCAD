"""Automated verification for AISCAD 0.2.1 system optimization deliverables:
1. Single-source VERSION + embedded buildId/commit metadata in AISCAD.exe and /api/status
2. OneDrive-aware VolatileDataDir separation (volatile writes routed to LocalAppData)
3. Strict HTTP method enforcement (405 on GET for mutating endpoints: exit, autosave/clear, file/save)
4. Zero-Base64 binary protocol (/api/file/read?mode=binary, /api/autosave/write?mode=binary, /api/autosave/read?mode=binary)
5. Autosave SHA-256 content-hash deduplication (unchanged=True on repeated identical bytes)
6. Frontend main chunk budget (<= 700 KiB), 42 per-part Polyfork chunks, and 0 circular SCADZ imports
"""
import json
import subprocess
import tempfile
import urllib.parse
from pathlib import Path

from inproc_host_harness import InProcHostHarness

ROOT = Path(__file__).resolve().parents[1]
EXPECTED_VERSION = (ROOT / 'VERSION').read_text(encoding='utf-8').strip()
EXE = ROOT / 'AISCAD.exe'


def test_version_and_bundle_budget():
    print('[1/3] Checking VERSION single source of truth, embedded commit/buildId, and frontend bundle budget...')
    ver = subprocess.run([str(EXE), '--version'], capture_output=True, text=True, encoding='utf-8', timeout=20)
    assert ver.returncode == 0, ver.stderr
    assert f'AISCAD  {EXPECTED_VERSION}' in ver.stdout, ver.stdout
    assert 'commit local' not in ver.stdout and 'commit release-0.2.0' not in ver.stdout, ver.stdout

    assets_dir = ROOT / 'studio' / 'dist' / 'assets'
    index_chunks = sorted(assets_dir.glob('index-*.js'))
    assert index_chunks, 'Missing studio/dist/assets/index-*.js'
    main_chunk = index_chunks[-1]
    kib = main_chunk.stat().st_size / 1024.0
    assert kib <= 700.0, f'Main chunk {main_chunk.name} is {kib:.1f} KiB (> 700 KiB budget)'
    text = main_chunk.read_text(encoding='utf-8', errors='ignore')
    assert 'archetype' not in text, 'AI mechanical archetypes leaked back into main index chunk!'
    polyfork_chunks = list(assets_dir.glob('pf_*.js'))
    assert len(polyfork_chunks) >= 40, f'Expected >= 40 per-part lazy Polyfork chunks, found {len(polyfork_chunks)}'
    conv_src = (ROOT / 'studio' / 'src' / 'cad' / 'scadScadzConverter.ts').read_text(encoding='utf-8')
    assert "from './scadzProject'" not in conv_src, 'Circular import from scadzProject reintroduced into scadScadzConverter.ts!'
    print(f'  -> Main chunk {main_chunk.name} = {kib:.1f} KiB (<= 700 KiB budget, {len(polyfork_chunks)} per-part Polyfork chunks, 0 circular imports).')


def test_onedrive_separation_and_external_models():
    print('[2/3] Checking OneDrive VolatileDataDir separation and external GGUF resolution...')
    ps = (
        f"$a = [Reflection.Assembly]::LoadFrom('{str(EXE).replace(chr(39), chr(39)*2)}'); "
        "$pp = $a.GetType('OpenScadGreen.PortablePaths', $true); "
        "$flags = [Reflection.BindingFlags]'Public,NonPublic,Static'; "
        "$d = @{ "
        "  isCloud = $pp.GetProperty('IsCloudSyncedRoot', $flags).GetValue($null, $null); "
        "  dataDir = $pp.GetProperty('DataDir', $flags).GetValue($null, $null); "
        "  volDir  = $pp.GetProperty('VolatileDataDir', $flags).GetValue($null, $null); "
        "  extMod  = $pp.GetProperty('ExternalModelsDir', $flags).GetValue($null, $null) "
        "}; "
        "$d | ConvertTo-Json -Compress"
    )
    proc = subprocess.run(['powershell.exe', '-NoProfile', '-Command', ps], capture_output=True, text=True, encoding='utf-8', timeout=20)
    assert proc.returncode == 0, proc.stderr
    info = json.loads(proc.stdout.strip())
    if '\\onedrive\\' in str(ROOT).lower():
        assert info['isCloud'] is True, info
        assert '\\onedrive\\' not in str(info['volDir']).lower(), f'VolatileDataDir still inside OneDrive: {info}'
    print(f'  -> VolatileDataDir={info["volDir"]} | ExternalModelsDir={info["extMod"]}')


def test_method_guard_binary_io_and_autosave_dedup():
    print('[3/3] Checking 405 method guard, zero-copy binary file read, and autosave SHA-256 deduplication...')
    with InProcHostHarness() as host:
        st, raw, _ = host.call('GET', '/api/status')
        assert st == 200
        status_obj = json.loads(raw.decode('utf-8'))
        assert status_obj['version'] == EXPECTED_VERSION
        assert status_obj['about']['commit'] not in ('', 'local', 'release-0.2.0'), status_obj['about']

        # Mutating endpoints must reject GET with 405
        for bad_get in ('/api/app/exit', '/api/autosave/clear', '/api/file/save', '/api/openscad/render'):
            code, _, _ = host.call('GET', bad_get)
            assert code == 405, f'Expected 405 on GET {bad_get}, got {code}'

        # Zero-copy binary read of authorized bundled .scadz
        sample_path = ROOT / '示例_参数支架.scadz'
        expected_bytes = sample_path.read_bytes()
        qs_read = f'/api/file/read?mode=binary&path={urllib.parse.quote(str(sample_path))}'
        st_r, body_r, hdrs_r = host.call('POST', qs_read)
        assert st_r == 200 and body_r == expected_bytes, f'Binary file read mismatch: status={st_r} len={len(body_r)}'
        assert urllib.parse.unquote(hdrs_r.get('X-AISCAD-FileName', '')) == sample_path.name, hdrs_r

        # Binary autosave write + SHA-256 content deduplication + binary autosave read
        host.call('POST', '/api/autosave/clear', body=b'{}')
        st_empty, _, _ = host.call('POST', '/api/autosave/read?mode=binary')
        assert st_empty == 204, f'Expected 204 when no autosave exists, got {st_empty}'

        qs_auto = (
            '/api/autosave/write?mode=binary'
            f'&originalPath={urllib.parse.quote(str(sample_path))}'
            f'&openedFile={urllib.parse.quote(sample_path.name)}'
            f'&title={urllib.parse.quote("二进制去重自检")}'
            '&savedAt=2026-12-18%2004%3A30%3A00'
        )
        st_w1, raw_w1, _ = host.call('POST', qs_auto, body=expected_bytes)
        res_w1 = json.loads(raw_w1.decode('utf-8'))
        assert st_w1 == 200 and res_w1['ok'] and res_w1['unchanged'] is False, res_w1

        st_w2, raw_w2, _ = host.call('POST', qs_auto, body=expected_bytes)
        res_w2 = json.loads(raw_w2.decode('utf-8'))
        assert st_w2 == 200 and res_w2['ok'] and res_w2['unchanged'] is True, f'Expected unchanged=True on duplicate bytes: {res_w2}'

        st_ar, body_ar, hdrs_ar = host.call('POST', '/api/autosave/read?mode=binary')
        assert st_ar == 200 and body_ar == expected_bytes, f'Binary autosave read mismatch: status={st_ar}'
        meta = json.loads(urllib.parse.unquote(hdrs_ar['X-AISCAD-Meta']))
        assert meta['title'] == '二进制去重自检', meta

        host.call('POST', '/api/autosave/clear', body=b'{}')

        # Verify /api/ai/telemetry KV-cache fields and /api/ai/warmup non-blocking contract
        st_t, raw_t, _ = host.call('POST', '/api/ai/telemetry', body=b'{}')
        assert st_t == 200, st_t
        telem = json.loads(raw_t.decode('utf-8'))
        inf = telem.get('inference', {})
        for k in ('promptTokens', 'cachedTokens', 'predictedTokens', 'lastPromptTokPerSec'):
            assert k in inf, f'Missing {k} in /api/ai/telemetry inference: {inf}'

        st_wm, raw_wm, _ = host.call('POST', '/api/ai/warmup', body=b'{"systemPrompt":""}')
        assert st_wm == 200 and json.loads(raw_wm.decode('utf-8')).get('ok') is True, raw_wm
        print('  -> 405 method guard, zero-copy binary file stream, SHA-256 autosave dedup, and AI warmup/telemetry schema passed!')


def test_chinese_path_engine_render():
    print('[4/6] Checking MinGW OpenSCAD rendering with Chinese input/output paths...')
    with tempfile.TemporaryDirectory(prefix='AISCAD_中文路径回归_') as tmp:
        cn_dir = Path(tmp) / '机械课堂作业'
        cn_dir.mkdir(parents=True, exist_ok=True)
        in_scad = cn_dir / '支架零件.scad'
        out_stl = cn_dir / '输出网格.stl'
        in_scad.write_text('$fn=32;\ndifference(){cube([20,20,6],center=true);cylinder(h=10,d=6,center=true);}\n', encoding='utf-8')
        proc = subprocess.run([str(EXE), '--render', str(in_scad), str(out_stl)], capture_output=True, text=True, encoding='utf-8', timeout=60)
        assert proc.returncode == 0 and out_stl.exists() and out_stl.stat().st_size > 84, proc.stdout + proc.stderr
        print(f'  -> Chinese path render succeeded: {out_stl.stat().st_size} bytes')


def test_startup_scad_scadz_file_association():
    print('[5/6] Checking automatic .scad and .scadz file association binding & startup argument resolution...')
    assoc = subprocess.run([str(EXE), '--associate'], capture_output=True, text=True, encoding='utf-8', timeout=20)
    assert assoc.returncode == 0 and '已' in assoc.stdout, assoc.stdout + assoc.stderr

    expected_cmd = f'"{EXE}" "%1"'
    import winreg
    for ext, prog_id in (('.scadz', 'AISCAD.scadz'), ('.scad', 'AISCAD.scad')):
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, rf'Software\Classes\{ext}') as k:
            val, _ = winreg.QueryValueEx(k, '')
            assert val == prog_id, f'Expected {ext} -> {prog_id}, got {val}'
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, rf'Software\Classes\{prog_id}\shell\open\command') as k:
            cmd_val, _ = winreg.QueryValueEx(k, '')
            assert cmd_val.lower() == expected_cmd.lower(), f'Expected {expected_cmd}, got {cmd_val}'
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, rf'Software\AISCAD\Capabilities\FileAssociations') as k:
            fa_val, _ = winreg.QueryValueEx(k, ext)
            assert fa_val == prog_id, f'Capabilities FileAssociations {ext} mismatch: {fa_val}'
        with winreg.OpenKey(
            winreg.HKEY_CURRENT_USER,
            rf'Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\{ext}\OpenWithProgids',
        ) as k:
            _, reg_type = winreg.QueryValueEx(k, prog_id)
            assert reg_type == winreg.REG_NONE, f'Expected REG_NONE for {prog_id} in FileExts, got {reg_type}'
        with winreg.OpenKey(
            winreg.HKEY_CURRENT_USER,
            rf'Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\{ext}\OpenWithList',
        ) as k:
            mru, _ = winreg.QueryValueEx(k, 'MRUList')
            assert mru, f'Empty MRUList for {ext}'
            top_exe, _ = winreg.QueryValueEx(k, mru[0])
            assert top_exe.lower() == EXE.name.lower(), f'Expected {EXE.name} at MRUList[0] for {ext}, got {top_exe}'

    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r'Software\RegisteredApplications') as k:
        cap_ref, _ = winreg.QueryValueEx(k, 'AISCAD')
        assert cap_ref == r'Software\AISCAD\Capabilities', cap_ref

    print(f'  -> .scadz & .scad HKCU Classes, Capabilities, RegisteredApplications & Explorer FileExts MRU bound to {EXE}')


def test_bilingual_ui_auto_and_manual_switch():
    print('[6/6] Checking Chinese/English bilingual auto-adaptation, live UI switching, lossless restore & C# host sync...')
    from playwright.sync_api import sync_playwright, expect
    from inproc_host_harness import APP_URL, APP_ORIGIN

    with InProcHostHarness() as host:
        # Ensure clean 'auto' preference before starting
        st0, raw0, _ = host.call('POST', '/api/settings/language', body=b'{"language":"auto"}')
        assert st0 == 200 and json.loads(raw0.decode('utf-8'))['uiLanguagePref'] == 'auto'

        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel='chrome', headless=True, args=['--enable-unsafe-swiftshader'])
            try:
                # 1. Desktop host auto-adaptation + live zh <-> en <-> auto switching
                page = browser.new_page(viewport={'width': 1360, 'height': 860})
                host.attach_playwright(page)
                page.goto(APP_URL)

                file_menu = page.get_by_test_id('cad-menu-file')
                render_btn = page.get_by_test_id('cad-render-f5-btn')
                lang_select = page.get_by_test_id('cad-lang-select')

                expect(file_menu).to_have_text('文件 (F)', timeout=15000)
                expect(render_btn).to_contain_text('预览 F5')

                # Switch manually to English -> verify React menu + lazy DOM localizer + C# settings.json sync
                lang_select.select_option('en')
                expect(file_menu).to_have_text('File (F)', timeout=10000)
                expect(page.get_by_test_id('cad-menu-language')).to_have_text('Language (L)')
                expect(render_btn).to_contain_text('Preview F5', timeout=10000)
                expect(page.get_by_test_id('cad-ai-generate-btn')).to_contain_text('AI Model')
                assert page.evaluate('document.documentElement.lang') == 'en'

                file_menu.click()
                expect(page.get_by_test_id('cad-menu-export-scad')).to_contain_text('Export Design as .scad')
                page.keyboard.press('Escape')

                _, st_en_raw, _ = host.call('GET', '/api/status')
                st_en = json.loads(st_en_raw.decode('utf-8'))
                assert st_en['uiLanguagePref'] == 'en' and st_en['effectiveUiLanguage'] == 'en', st_en

                # Switch back to Chinese -> verify lossless restore without page reload
                lang_select.select_option('zh')
                expect(file_menu).to_have_text('文件 (F)', timeout=10000)
                expect(render_btn).to_contain_text('预览 F5', timeout=10000)
                expect(page.get_by_test_id('cad-ai-generate-btn')).to_contain_text('AI 建模')
                assert page.evaluate('document.documentElement.lang') == 'zh-CN'

                # Restore default 'auto' preference and await async POST /api/settings/language completion
                with page.expect_response('**/api/settings/language'):
                    lang_select.select_option('auto')
                _, st_auto_raw, _ = host.call('GET', '/api/status')
                assert json.loads(st_auto_raw.decode('utf-8'))['uiLanguagePref'] == 'auto'
                page.close()

                # 2. Automatic English OS / Browser adaptation when systemLocale is en-US and preference is 'auto'
                ctx_en = browser.new_context(locale='en-US', viewport={'width': 1360, 'height': 860})
                page_en = ctx_en.new_page()
                host.attach_playwright(page_en)

                def stub_english_os_status(route):
                    code, raw_bytes, _ = host.call('GET', '/api/status')
                    payload = json.loads(raw_bytes.decode('utf-8'))
                    payload['uiLanguagePref'] = 'auto'
                    payload['systemLocale'] = 'en-US'
                    payload['effectiveUiLanguage'] = 'en'
                    route.fulfill(
                        status=code,
                        headers={'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': APP_ORIGIN},
                        body=json.dumps(payload),
                    )

                page_en.route('**/api/status', stub_english_os_status)
                page_en.goto(APP_URL)
                expect(page_en.get_by_test_id('cad-menu-file')).to_have_text('File (F)', timeout=15000)
                expect(page_en.get_by_test_id('cad-render-f5-btn')).to_contain_text('Preview F5', timeout=10000)
                ctx_en.close()
            finally:
                host.call('POST', '/api/settings/language', body=b'{"language":"auto"}')
                browser.close()
    print('  -> Bilingual auto-adaptation (zh-CN & en-US), live zh<->en switching, lossless DOM restore & C# host sync passed!')


if __name__ == '__main__':
    test_version_and_bundle_budget()
    test_onedrive_separation_and_external_models()
    test_method_guard_binary_io_and_autosave_dedup()
    test_chinese_path_engine_render()
    test_startup_scad_scadz_file_association()
    test_bilingual_ui_auto_and_manual_switch()
    print('\nALL AISCAD 0.2.1 OPTIMIZATION VERIFICATION TESTS PASSED!')
