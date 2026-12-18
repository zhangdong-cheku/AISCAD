"""Production workplane test. Use screws for lessons 11–12, gears for all 20."""
from pathlib import Path
from subprocess import Popen, PIPE, CREATE_NO_WINDOW
from playwright.sync_api import sync_playwright, expect
import base64, json, os, tempfile, urllib.parse, zipfile, sys

all_gears = 'all' in sys.argv or 'gears' in sys.argv
check_gears = all_gears or 'screws' in sys.argv
qa = Path(os.environ.get('AISCAD_QA_DIR') or tempfile.mkdtemp(prefix='aiscad-robotsim-'))
qa.mkdir(exist_ok=True, parents=True)

def check(page, url):
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: print(m.text[:250]) if m.type == 'error' else None)
    page.route('**/api/**', lambda r: r.fulfill(json={'ok':False})
        if any(s in r.request.url for s in ['/api/autosave/', '/api/system/']) else r.continue_())
    saved=qa/'test.scadz'
    def intercept_save(route):
        if route.request.method.upper() == 'OPTIONS':
            route.fulfill(status=204, headers={'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': '*'})
            return
        parsed = urllib.parse.urlparse(route.request.url)
        qs = urllib.parse.parse_qs(parsed.query)
        if qs.get('mode') == ['binary']:
            path_arg = qs.get('path', [''])[0]
            suggested = qs.get('suggestedName', ['test.scadz'])[0]
            raw_bytes = route.request.post_data_buffer or b''
        else:
            data = route.request.post_data_json
            path_arg = data['path']
            suggested = data['suggestedName']
            raw_bytes = base64.b64decode(data['base64'])
        assert path_arg == ''
        target = qa/'viewport.png' if suggested.endswith('.png') else saved
        target.write_bytes(raw_bytes)
        route.fulfill(json={'ok':True,'fileName':target.name})
    page.route('**/api/file/save*',intercept_save)
    page.set_default_timeout(25000)
    page.on('dialog',lambda dialog: dialog.accept())
    page.add_init_script("""{
      const WorkerClass=window.Worker;
      window.Worker=class extends WorkerClass{
        postMessage(data,...args){
          // Inspect commands without changing any worker inputs or outputs.
          if(data?.type==='init' && data.settings?.axialLoad){
            window.screw={load:data.settings.axialLoad, motor:data.joints.find(j=>j.actuatorId==='input')?.actuatorConfig};
          }
          if(data?.type==='update_settings' && data.settings?.axialLoad)window.screw.load=data.settings.axialLoad;
          if(data?.type==='update_actuator' && data.actuatorId==='input' && window.screw)window.screw.motor=data.config;
          return super.postMessage(data,...args);
        }
        constructor(...args){ super(...args); this.addEventListener('message',({data})=>{
          if(data.type==='ready')window.run={engine:data.engine,nodes:data.nodeOrder,held:[],t:0};
          if(data.type==='frame'){
            const r=window.run;
            r.t=data.simTimeSec;
            r.playing=data.playing;
            r.motor=data.actuators;
            r.readings=data.readings;
            r.contacts=data.contacts;
            r.grip=data.grips?.[0];
            if(r.grip?.heldId && !r.held.includes(r.grip.heldId))r.held.push(r.grip.heldId);
            r.pose=Array.from(data.poses);
          }
        })}
      }
    }""")
    page.set_viewport_size(dict(width=1366,height=850))
    page.goto(url)
    test=page.get_by_test_id
    panel=test('sim-control-panel')
    def shot(name):
        page.wait_for_timeout(280)
        page.screenshot(path=str(qa/(name+'.png')))
    def group(name):
        test('cad-menu-examples').click()
        test('cad-menu-'+name+'-submenu').hover()
        return test('cad-menu-panel-'+name+'-sub')
    def lesson(name):
        menu=group('robot')
        assert menu.get_by_role('button').count()==2
        menu.get_by_test_id('cad-example-robot-gantry-'+name).click()
        test('assembly-guide').wait_for()
    def play():
        page.evaluate("window.run=null")
        test('sim-play-btn').click()
        test('sim-pause-btn').wait_for(timeout=100000)
        page.wait_for_function("window.run?.t>.2")
    def stop():
        test('sim-reset-btn').click()
        expect(test('sim-reset-btn')).to_be_disabled()
    def check_screw(number):
        controls=test('screw-controls')
        cover=controls.get_by_role('checkbox')
        def button(name):
            return controls.get_by_role('button',name=name,exact=True)
        def settings(rpm,load):
            expect(button(f'{rpm} rpm')).to_have_attribute('aria-pressed','true')
            expect(button(f'{load} N')).to_have_attribute('aria-pressed','true')
            page.wait_for_function("""([rpm,load])=>window.screw.motor?.targetRpm===rpm &&
                window.screw.motor.controlMode==='sine' && window.screw.load.newtons===load""",arg=[rpm,load])
        # Start the stock bench first, without opening advanced settings.
        expect(controls).to_contain_text('导程 5 mm' if number==11 else '导程 6.4 mm')
        settings(60,1.2)
        expect(cover).to_be_checked()
        assert controls.evaluate('el=>Number(getComputedStyle(el).color.match(/[0-9]+/)[0])<100'), 'control labels too faint'
        page.wait_for_function("""()=>window.run.readings.some(j=>j.id===window.screw.load.joint &&
            j.linear && j.position>.25) && window.run.contacts.length>0""")
        test('sim-pause-btn').click()
        page.wait_for_function('window.run.playing===false')
        before=page.evaluate('window.run')
        shot(f'screw-{number}-inside')
        # Compare only the middle of the largest canvas, away from control labels.
        crop=page.locator('canvas').evaluate_all("""nodes=>{
            const box=nodes.map(n=>n.getBoundingClientRect()).sort((a,b)=>b.width*b.height-a.width*a.height)[0];
            return {x:box.x+box.width/4,y:box.y+box.height/4,width:box.width/2,height:box.height/2};
        }""")
        inside=page.screenshot(clip=crop)
        cover.uncheck()
        expect(cover).not_to_be_checked()
        shot(f'screw-{number}-covered')
        assert page.evaluate('window.run.pose')==before['pose']
        assert page.screenshot(clip=crop)!=inside, 'cover toggle left the paused view unchanged'
        button('80 rpm').click()
        button('2.4 N').click()
        settings(80,2.4)
        test('sim-step-btn').click()
        page.wait_for_function('t=>window.run.t>t',arg=before['t'])
        assert abs(page.evaluate('window.run.t')-before['t']-1/60)<.0001
        button('恢复推荐').click()
        settings(60,1.2)
        expect(cover).to_be_checked()
        test('sim-play-btn').click()
        page.wait_for_function('t=>window.run.playing && window.run.t>t+.1',arg=before['t'])
        print('screw',number,'default feed, load, speed, inspection and restore PASS')
    if 'motors' in sys.argv:
        for preset in ['motor_42byg','motor_57byg','motor_995','motor_775','motor_tt','servo_mg995']:
            page.get_by_title('新建设计',exact=True).click()
            test('cad-sim-toggle-btn').click()
            test('sim-open-library').click()
            test('cad-preset-sim_'+preset+'.scad').click()
            page.get_by_role('button',name='插入到工作区').click()
            test('sim-play-btn').wait_for()
            play()
            page.wait_for_function('window.run.t>=.6')
            test('sim-pause-btn').click()
            r=page.evaluate('window.run')
            assert len(r['motor'])==1 and len(r['nodes'])==2
            print(preset,r['motor'][0])
            if preset.endswith('byg'):
                test('sim-advanced').click()
                expect(panel).to_contain_text('步距角')
            shot(preset)
            stop()
            page.reload()
    if 'all' in sys.argv or 'robot' in sys.argv:
        lesson('pick')
        test('sim-open-library').click()
        expect(test('cad-category-simulation')).to_have_attribute('aria-pressed','true')
        for preset in ['motor_995','motor_775','motor_tt','motor_42byg','motor_57byg','servo_mg995']:
            expect(test('cad-preset-sim_'+preset+'.scad')).to_have_count(1)
        shot('library')
        test('assembly-prev').click()
        for n in [5,6,8,11]:
            expect(test('assembly-guide')).to_contain_text(str(n)+' 件')
            test('assembly-next').click()
        expect(test('assembly-guide')).to_contain_text('12 件')
        test('sim-timeline').click()
        expect(test('sim-timeline-drawer')).to_contain_text('通电')
        shot('timeline')
        test('sim-timeline').click()
        with page.expect_response('**/api/file/save'):
            page.keyboard.press('Control+s')
        with zipfile.ZipFile(saved) as archive:
            assert b'module kit_bench(' in archive.read('main.scad')
            d=json.loads(archive.read('design.json'))
            assert 'robotProgram' not in d['simCase'] and len(d['simCase']['timeline']['tracks'])==4
        for num,secs in [(1,9.5),(2,20.7)]:
            if num==2: lesson('sort')
            play()
            page.wait_for_function('window.run.t>=3',timeout=40000)
            test('sim-pause-btn').click()
            page.wait_for_timeout(220)
            t=page.evaluate('window.run.t')
            test('sim-step-btn').click()
            page.wait_for_function('t=>window.run.t>t',arg=t)
            assert abs(page.evaluate('window.run.t')-t-1/60)<.001
            shot('pick'+str(num))
            test('sim-play-btn').click()
            page.wait_for_function('s=>window.run.t>=s',arg=secs-.02,timeout=90000)
            result=page.evaluate('window.run')
            print('robot',num,'held',result['held'],'final',result['grip'])
            assert len(result['motor'])==3 and len(result['held'])==num and len(result['grip']['delivered'])==num
            shot('placed'+str(num))
            stop()
        page.locator('input[accept=".scadz,.scad,.json,.zip"]').set_input_files(saved)
        expect(test('assembly-guide')).to_contain_text('单块搬运')
        print('save/reload PASS')
    if check_gears:
        for i in (range(20) if all_gears else (10,11)):
            menu=group('transmission')
            btns=menu.get_by_role('button')
            expect(btns).to_have_count(20)
            if i==0: shot('menu')
            btns.nth(i).click()
            panel.wait_for()
            play()
            result=page.evaluate('window.run')
            assert len(result['motor'])==1
            assert all(isinstance(n,(int,float)) and abs(n)<10000 for n in result['pose'])
            print(i+1,'motor',result['motor'][0]['currentRpm'],'nodes',len(result['nodes']))
            assert result['engine'].startswith('MuJoCo ') and result['readings']
            expect(test('transmission-dynamics')).to_contain_text(result['engine'])
            if i==0:
                test('contact-pairs').locator('summary').click()
                page.wait_for_function('window.run.contacts?.length>0')
            if i in [0,4,5,6,7,8,10,11,12,15,16,17,18,19]:shot('transmission-'+str(i+1))
            if i in (10,11):
                check_screw(i+1)
            if i==0:
                panel.get_by_role('button',name='锁止从动大齿轮 (Z24)').click()
                page.wait_for_function('window.run.motor[0].stalled && window.run.readings[0].locked')
                shot('stall')
                panel.get_by_role('button',name='释放从动大齿轮 (Z24)').click()
                page.wait_for_function('window.run.motor[0].currentRpm>30 && !window.run.motor[0].stalled')
                test('sim-pause-btn').click()
                page.wait_for_timeout(250)
                t=page.evaluate('window.run.t')
                test('sim-step-btn').click()
                page.wait_for_function('t=>window.run.t>t',arg=t)
                assert abs(page.evaluate('window.run.t')-t-1/60)<.0001
            if i==17:
                panel.get_by_role('button',name='锁止左半轴锥齿轮').click()
                page.wait_for_function('window.run.readings[0].locked && window.run.readings[1].speed>40')
                shot('differential')
            stop()
            if i==17:
                test('sim-advanced').click()
                panel.locator('summary').filter(has_text='轴端阻尼').click()
                panel.get_by_label('左半轴锥齿轮',exact=True).fill('0.02')
                test('sim-advanced').click()
                play()
                page.wait_for_function('window.run.readings[0].speed>window.run.readings[1].speed*1.5')
                stop()
    if all_gears:
        page.reload()
        saved_gear=next(Path('物理仿真示例/传动示例20讲').glob('01 *.scadz'))
        page.locator('input[accept=".scadz,.scad,.json,.zip"]').set_input_files(saved_gear)
        test('transmission-dynamics').wait_for()
        play()
        page.wait_for_function('window.run?.readings?.[0]?.speed < -10')
        assert page.evaluate('window.run.engine').startswith('MuJoCo ')
        stop()
        # The same assembled output on a distant axle must stay at rest.
        separated=Path('物理仿真示例/01 直齿轮脱开对照.scadz')
        page.reload()
        page.locator('input[accept=".scadz,.scad,.json,.zip"]').set_input_files(separated)
        test('transmission-dynamics').wait_for()
        play()
        page.wait_for_function('window.run.t>1')
        result=page.evaluate('window.run')
        print('detached',result['motor'][0]['currentRpm'],result['readings'][0]['position'],result['contacts'])
        assert result['motor'][0]['currentRpm']>35 and abs(result['readings'][0]['position'])<.001 and not result['contacts']
        shot('detached')
        stop()
    assert not errors,errors
    print('PASS')
from inproc_host_harness import InProcHostHarness, APP_URL

if __name__=='__main__':
    with InProcHostHarness() as host:
        print('host',APP_URL)
        with sync_playwright() as pw:
            browser=pw.chromium.launch(channel='chrome',headless=True,args=['--enable-unsafe-swiftshader'])
            page=browser.new_page()
            host.attach_playwright(page)
            try: check(page,APP_URL)
            except Exception:
                print(page.locator('body').inner_text()[-800:])
                page.screenshot(path=str(qa/'failure.png'))
                raise
            finally: browser.close()
