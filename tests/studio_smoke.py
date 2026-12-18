"""Run from the portable root after compiling tests/StudioHarness.cs."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from subprocess import Popen, PIPE, CREATE_NO_WINDOW
import os, sys, json, re, tempfile, time

qa = Path(os.environ.get('AISCAD_QA_DIR') or tempfile.mkdtemp(prefix='aiscad-studio-smoke-'))
qa.mkdir(exist_ok=True,parents=True)
errors = []

def check(page, url):
    def isolate(route):
        if '/api/autosave/' in route.request.url or '/api/system/' in route.request.url:
            route.fulfill(json={'ok':False})
        else:
            route.continue_()
    page.route('**/api/**',isolate)
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('console',lambda msg:print(msg.text[:240]) if msg.type=='error' else None)
    page.on('dialog',lambda dialog: dialog.accept())
    page.set_default_timeout(15000)
    page.goto(url)
    test = page.get_by_test_id
    test('cad-sim-toggle-btn').wait_for()
    page.wait_for_timeout(600)
    def shot(name):
        page.screenshot(path=str(qa/(name+'.png')))
    for w,h in [(1440,900),(960,620),(1090,820)]:
        page.set_viewport_size({'width':w,'height':h})
        page.wait_for_timeout(300)
        shot('studio-'+str(w))
        width,scroll,height=page.locator('[role=toolbar]').first.evaluate('(e)=>[e.clientWidth,e.scrollWidth,e.clientHeight]')
        print(w,width,scroll,height)
        assert width==scroll
    if 'sim' in sys.argv:
        test('cad-examples-btn').click()
        test('cad-example-sim-2dof-pan-tilt-gimbal').click()
        panel = test('sim-control-panel')
        panel.wait_for()
        shot('sim-ready')
        test('sim-play-btn').click()
        test('sim-reset-btn').click()
        expect(test('sim-reset-btn')).to_be_disabled()
        test('sim-play-btn').click()
        test('sim-pause-btn').wait_for(timeout=65000)
        page.wait_for_timeout(1200)
        shot('sim-active')
        test('sim-pause-btn').click()
        page.wait_for_timeout(300)
        def simtime():
            return float(re.search(r'(\d+\.\d+) s',panel.inner_text())[1])
        t=simtime()
        assert t > 0
        test('sim-step-btn').click()
        page.wait_for_timeout(180)
        new=simtime()
        print('time',t,new)
        assert abs(new-t-1/60)<.001
        test('sim-timeline').click()
        test('sim-timeline-drawer').wait_for()
        shot('sim-paused')
        test('sim-play-btn').click()
        page.wait_for_timeout(500)
        assert simtime()>new
        test('sim-pause-btn').click()
        test('sim-advanced').click()
        panel.get_by_text('零件位置与机架',exact=False).first.click()
        chooser=page.get_by_label('选择要调整位置和角度的零件')
        chooser.select_option(index=1)
        x=panel.get_by_label('X mm',exact=True)
        initial=x.input_value()
        x.fill(str(float(initial)+8))
        page.wait_for_timeout(550)
        assert test('sim-play-btn').is_visible() and float(x.input_value())==float(initial)+8
        test('sim-reset-btn').click()
        assert simtime()==0
        assert float(x.input_value())==float(initial)
        print('pose reset passed')
        test('cad-sim-toggle-btn').click()
        expect(panel).not_to_be_visible()
        print('simulation passed')
    if 'fem' in sys.argv:
        page.locator('input[accept=".scadz,.scad,.json,.zip"]').set_input_files('示例_参数支架.scadz')
        page.get_by_role('button',name='工程工具 ▾').click()
        page.get_by_label('有限元受力测试').click()
        fem = test('cad-fem-panel')
        fem.wait_for()
        test('cad-fem-run').click()
        test('cad-fem-result').wait_for(timeout=45000)
        test('cad-fem-peak').click()
        expect(test('cad-fem-probe')).to_be_visible()
        shot('fem-result')
        page.get_by_label('关闭有限元受力测试').click()
        expect(fem).not_to_be_visible()
        print('fem passed')
    if 'ai' in sys.argv:
        test('cad-ai-generate-btn').click()
        modal = test('cad-ai-generator-modal')
        field = test('cad-ai-prompt-input')
        field.fill('生成一块居中的 60×40×5 mm 矩形板，在中心开直径 8 mm 的竖直贯穿孔。')
        shot('ai-input')
        field.press('Control+Enter')
        page.wait_for_timeout(600)
        shot('ai-stream')
        out = page.get_by_label('生成的 OpenSCAD 代码',exact=True)
        out.wait_for(timeout=130000)
        shot('ai-result')
        print('AI RESULT',modal.inner_text()[-640:],out.input_value()[:1100])
        (qa/'studio-plate.scad').write_text(out.input_value(),encoding='utf8')
        assert '编译通过' in modal.inner_text() and '60 × 40 × 5 mm' in modal.inner_text() and '尺寸不符' not in modal.inner_text()
        out.fill(out.input_value()+'\n// edit')
        assert '编译通过' not in modal.inner_text()
        test('cad-ai-open-part-btn').click()
        page.locator('.monaco-editor').first.wait_for(timeout=20000)
        page.wait_for_timeout(1200)
        shot('part-editor')
        print('editor passed')
    print('page errors', errors)
    assert not errors

from inproc_host_harness import InProcHostHarness, APP_URL

if __name__ == '__main__':
    with InProcHostHarness() as host:
        print('host', APP_URL)
        with sync_playwright() as pw:
            browser=pw.chromium.launch(channel='chrome',headless=True,args=['--enable-unsafe-swiftshader'])
            page=browser.new_page()
            host.attach_playwright(page)
            try:
                check(page,APP_URL)
            except Exception:
                print(page.locator('body').inner_text()[-750:], errors)
                page.screenshot(path=str(qa/'failure.png'))
                raise
            finally:
                browser.close()
