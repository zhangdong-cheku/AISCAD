"""End-to-end headless Chrome UI & Real Local Nanbeige4.3-3B Deep-Thinking verification for:
1. Deep Thinking enabled by default (`aria-pressed="true"` on 深度思考)
2. Clean free-form input box (NO pre-filled MD template or restrictive gates)
3. Built-in 5,799+ Code Template Vault high-speed code invocation (`⚡ 毫秒级高速调用模板代码` & drawer)
4. Full Pipeline on real user query ("生成42byg 电机"):
   Free Input -> Requirement Decomposition -> Vault Code + Clean Web Search -> Auto-Synthesized Modeling Spec -> AI Deep Thinking -> Manifold-verified OpenSCAD 3D model!
"""
import os
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from subprocess import Popen, PIPE, CREATE_NO_WINDOW

from inproc_host_harness import InProcHostHarness, APP_URL

qa = Path(os.environ.get('AISCAD_QA_DIR') or tempfile.mkdtemp(prefix='aiscad-ai-vault-'))
qa.mkdir(exist_ok=True, parents=True)

if __name__ == '__main__':
    errors = []
    with InProcHostHarness() as host:
        print('StudioServer URL:', APP_URL)
        with sync_playwright() as pw:
            browser = pw.chromium.launch(channel='chrome', headless=True, args=['--enable-unsafe-swiftshader'])
            page = browser.new_page(viewport={'width': 1380, 'height': 920})
            page.on('pageerror', lambda e: errors.append(str(e)))
            host.attach_playwright(page)
            try:
                page.goto(APP_URL)
                test = page.get_by_test_id
                test('cad-ai-generate-btn').wait_for(timeout=15000)
                test('cad-ai-generate-btn').click()

                modal = test('cad-ai-generator-modal')
                prompt_box = test('cad-ai-prompt-input')

                # 1. Verify free input (empty by default, no forced MD template) & Deep Thinking ON by default
                initial_val = prompt_box.input_value()
                assert initial_val == '', f'Expected clean free-input box, got: {initial_val[:120]}'
                deep_btn = test('cad-ai-thinking-deep-btn')
                expect(deep_btn).to_have_attribute('aria-pressed', 'true')
                assert '严格MD门禁' not in modal.inner_text()
                assert '重置标准MD模板' not in modal.inner_text()
                page.screenshot(path=str(qa / '01-free-input-deep-thinking-default.png'))

                # 2. Verify Built-in 5,799+ Code Template Vault & instant millisecond code invocation
                test('cad-ai-vault-btn').click()
                drawer = test('cad-ai-vault-drawer')
                drawer.wait_for()
                vault_input = test('cad-ai-vault-search-input')
                vault_input.fill('608ZZ 深沟球轴承')
                page.wait_for_timeout(250)
                assert '含代码' in drawer.inner_text()
                assert '608ZZ 深沟球轴承' in drawer.inner_text()
                page.screenshot(path=str(qa / '02-vault-bearing-with-code.png'))

                drawer.get_by_role('button', name='⚡ 高速直出模板代码').first.click()
                out = page.get_by_label('生成的 OpenSCAD 代码', exact=True)
                out.wait_for(timeout=5000)
                assert 'outer_d = 22' in out.input_value() and 'inner_d = 8' in out.input_value()
                page.screenshot(path=str(qa / '03-vault-fast-invoke.png'))

                # 3. Verify Full Real AI Pipeline across previously failing free-form prompts
                real_benchmarks = [
                    ('生成42byg 电机', 'generated-42byg.scad', '42.3 × 42.3'),
                    ('深沟球轴承 608', 'generated-608zz.scad', '22 × 22 × 7 mm'),
                    ('DN25 平焊法兰', 'generated-dn25-flange.scad', '115 × 115'),
                    ('10mm 石英比色皿', 'generated-10mm-cuvette.scad', '12.5 × 12.5 × 45 mm'),
                ]

                for idx, (free_prompt, out_name, expected_env_substr) in enumerate(real_benchmarks, start=1):
                    prompt_box.fill(free_prompt)
                    page.wait_for_timeout(200)
                    expect(test('cad-ai-fast-call-template-btn')).to_be_visible()
                    test('cad-ai-submit-btn').click()
                    expect(test('cad-ai-submit-btn')).not_to_be_visible(timeout=5000)

                    # Wait for real Nanbeige4.3-3B Deep Thinking + Manifold verification to complete
                    expect(test('cad-ai-submit-btn')).to_be_visible(timeout=180000)
                    modal_text = modal.inner_text()
                    final_code = out.input_value()
                    (qa / out_name).write_text(final_code, encoding='utf8')
                    print(f'\n=== [{idx}/{len(real_benchmarks)}] PROMPT: {free_prompt} ===')
                    print('MODAL TELEMETRY:\n', modal_text[-700:])

                    # Input box must remain user's free text (never overwritten with MD template!)
                    assert prompt_box.input_value() == free_prompt
                    expect(test('cad-ai-synthesized-spec-card')).to_be_visible()
                    assert '三维结构推理轨迹' in modal_text, f'Expected Deep Thinking trace on {free_prompt}'
                    assert '编译通过' in modal_text, f'Expected Manifold compile pass on {free_prompt}, got: {modal_text[-500:]}'
                    assert '2-Manifold 水密实体' in modal_text, f'Expected watertight solid on {free_prompt}'
                    assert '单一连通实体 (0 悬空孤岛)' in modal_text, f'Expected 0 floating islands on {free_prompt}'
                    assert expected_env_substr in modal_text, (
                        f'Expected envelope "{expected_env_substr}" on {free_prompt}, got: {modal_text[-500:]}'
                    )
                    page.screenshot(path=str(qa / f'04-real-ai-{idx}-{out_name.replace(".scad", "")}.png'))

                assert not errors, f'Page errors: {errors}'
                print('PASS: End-to-end UI + Default Deep Thinking + Free Input + Auto Spec + 4 Real AI Mechanical Generations')
            finally:
                browser.close()
