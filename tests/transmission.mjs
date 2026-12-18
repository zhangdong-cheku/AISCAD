// node tests/transmission.mjs [--saved] [lesson numbers...]
// For 11 and 12, RPM and LOAD can select the same trial presets as the workbench.
// Render CAD in OpenSCAD and step the actual physics worker, including its imported MuJoCo solver.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { build } from '../studio/node_modules/esbuild/lib/main.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const render = promisify(execFile);

const { outputFiles } = await build({
  stdin: {
    contents: `
      export * from './transmissionCadExamples';
      export * from './simActuatorParts';
      export * from './scadzProject';
      export * from './simGraphBuilder';
      export * from './simCase';
      export { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
      export { Quaternion, Vector3 } from 'three';
      import './sim.worker';`,
    resolveDir: path.join(root, 'studio/src/cad'),
  },
  platform: 'node', format: 'cjs', bundle: true, write: false, external: ['@mujoco/mujoco'],
});
const module = {};
globalThis.self = { performance };
const require = createRequire(path.join(root, 'studio/package.json'));
new Function('module', 'require', outputFiles[0].text)(module, id=>id==='@mujoco/mujoco'?require(id).default:require(id));
const { TRANSMISSION_CAD_EXAMPLES, SIM_ACTUATOR_LIB_SOURCE, buildSimAssemblyGraph,
  prepareGeometryForSim, readSimCase, STLLoader, Quaternion, Vector3 } = module.exports;
assert.equal(TRANSMISSION_CAD_EXAMPLES.length, 20);
const saved=process.argv.includes('--saved');
const requested = process.argv.slice(2).filter(arg=>arg!=='--saved').map(Number);
const lessons = TRANSMISSION_CAD_EXAMPLES.filter((_, i) => !requested.length || requested.includes(i + 1));
assert.ok(lessons.length);
if(saved){
  for(const tpl of lessons){
    const file=path.join(root,'物理仿真示例','传动示例20讲',tpl.title+'.scadz');
    const {design}=await module.exports.parseScadzArchive(new Uint8Array(fs.readFileSync(file)));
    tpl.design=design;
  }
}

async function renderMesh(code, index) {
  const source = path.join(cache, index + '.scad');
  const target = path.join(cache, index + '.stl');
  let bytes;
  try {
    fs.writeFileSync(source, code);
    await render(path.join(root, 'runtime/OpenSCAD/openscad.com'),
      ['--backend=Manifold', '--export-format', 'binstl', '-o', target, source],
      { windowsHide: true, timeout: 60000 });
    bytes = fs.readFileSync(target);
  } finally {
    fs.rmSync(source, { force: true });
    fs.rmSync(target, { force: true });
  }
  const geo = new STLLoader().parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  geo.rotateX(-Math.PI / 2).scale(1, 1, -1);
  const vertices = geo.getAttribute('position').array;
  assert.ok(vertices.length >= 36, code.slice(-120));
  for (let i = 0; i < vertices.length; i += 9) {
    for (let j = i + 3; j < i + 6; j++) [vertices[j], vertices[j + 3]] = [vertices[j + 3], vertices[j]];
  }
  return prepareGeometryForSim(geo);
}

function meshes({ placements }) {
  return placements.flatMap((p) => {
    const source = p.source.replace('use <lib/sim_actuators.scad>', () => SIM_ACTUATOR_LIB_SOURCE);
    return (p.id === 'input' ? ['stator', 'rotor'] : ['all']).map((role) => [
      role === 'all' ? p.id : p.id + '::' + role,
      `$fn=32; $sim_part="${role}";\n${source}\n${p.call}`,
    ]);
  });
}

const geometries = new Map();
const pending = [...new Set(lessons.flatMap(({ design }) => meshes(design).map(([, code]) => code)))];
const cache = fs.mkdtempSync(path.join(tmpdir(), 'openscad-transmissions-'));
const results = await Promise.allSettled(Array.from({ length: 4 }, async () => {
  while (pending.length) {
    const code = pending.pop();
    geometries.set(code, await renderMesh(code, pending.length));
  }
}));
fs.rmdirSync(cache);
for (const result of results) if (result.status === 'rejected') throw result.reason;

function checkRollingScrew({nut,lead,frames,motion,graph,settings,check}){
  const ball=nut==='bs_nut';
  const shaft=ball?'bs_screw':'rs_screw';
  const output=graph.joints.find(j=>j.id===settings.axialLoad.joint);
  assert.equal(output?.nodeB,nut);
  assert.equal(output.axialLoadN,settings.axialLoad.newtons);
  const cycle=Math.round(60/settings.actuators.input.sineFreqHz);
  const half=Math.round(cycle/2);

  // Measure both directions over one actual revolution away from reversal
  // backlash. Interpolate two crossings from motor telemetry and world poses.
  const rev=frames.map(f=>f.actuators[0].currentAngleDeg/360);
  const x=motion[nut].pos.map(p=>p.x);
  function at(turns,direction) {
    const begin=direction>0?0:half, end=direction>0?half:cycle;
    for(let i=begin+1;i<=end;i++){
      if(direction*(rev[i-1]-turns)<0 && direction*(rev[i]-turns)>=0)
        return x[i-1]+(turns-rev[i-1])/(rev[i]-rev[i-1])*(x[i]-x[i-1]);
    }
    assert.fail(shaft+' did not pass '+turns+' turns in direction '+direction);
  }
  const forward=at(1.4,1)-at(.4,1), reverse=at(.4,-1)-at(1.4,-1);
  check(forward,lead,.12,'forward lead (mm/rev)');
  check(reverse,-lead,.12,'reverse lead (mm/rev)');
  if(process.env.TRACE) console.log(nut,'lead',forward.toFixed(3),reverse.toFixed(3),
    'stroke',motion[nut].stroke.toFixed(3),'return error',motion[nut].travel[cycle].toFixed(3),'mm');

  const labels=new Map(graph.nodes.map(n=>[n.nodeId,n.label]));
  const contacts=new Set(frames.flatMap(f=>f.contacts));
  function loaded(a,b) {
    const left=labels.get(a), right=labels.get(b);
    assert.ok(contacts.has(left+' ↔ '+right) || contacts.has(right+' ↔ '+left),
      'no force-bearing contact between '+a+' and '+b);
  }
  const center=motion[shaft].pos[0];
  const elements=Object.keys(motion).filter(id=>ball?/^bead_\d+$/.test(id):/^rs_r\d+$/.test(id));
  assert.equal(elements.length,ball?13:6);
  for(const id of elements) {
    loaded(id,shaft);
    loaded(id,nut);
    const {pos,q}=motion[id];
    const radius=pos.map(p=>Math.hypot(p.y-center.y,p.z-center.z));
    const angle=pos.map(p=>Math.atan2(p.z-center.z,p.y-center.y));
    // Unwrap the orbit of the element centre separately from body spin.
    let orbit=0,spin=0;
    for(let i=1;i<=half;i++){
      const diff=angle[i]-angle[i-1];
      orbit+=Math.atan2(Math.sin(diff),Math.cos(diff));
      spin+=q[i-1].angleTo(q[i]);
    }
    assert.ok(spin>2*Math.PI && spin>Math.abs(orbit),id+' must spin independently of its orbit');
    if(ball){
      const cluster=graph.clusters.find(c=>c.members.some(m=>m.nodeId===id));
      assert.ok(!cluster.grounded && cluster.members.length===1, id+' must be a free body');
      assert.ok(!graph.joints.some(j=>j.nodeA===id || j.nodeB===id), id+' cannot be pinned');
      assert.ok(orbit>Math.PI,id+' must circulate in the nut');
      // The ball stays in the groove, clears the 5.92 mm crest plus
      // its 1.45 mm radius, and re-enters the loaded race.
      assert.ok(radius.every(r=>r>5.9 && r<8.3),id+' outside the race');
      assert.ok(Math.min(...radius)<6.4 && Math.max(...radius)>5.92+1.45,id+' missed the return');
      const relative=pos.map((p,i)=>p.x-x[i]);
      assert.ok(relative.every(d=>Math.abs(d)<2.5),id+' escaped by a pitch');
      assert.ok(Math.min(...relative)<-1 && Math.max(...relative)>1,id+' did not traverse the return');
    } else {
      loaded(id+'_end','rs_ring');
      const journal=graph.joints.find(j=>j.nodeA==='rs_carrier' && j.nodeB===id);
      assert.ok(journal?.axialFloatMm>0,id+' requires an axially floating journal');
      assert.ok(orbit>Math.PI/2 && motion[id].stroke>18 && Math.max(...motion[id].angle)>150,id+' orbit and spin');
      for(const [i,p] of pos.entries()){
        check(radius[i],9,.01,id+' pitch radius');
        // The threaded flanks must take the load before the bearing stops.
        assert.ok(Math.abs(p.x-x[i])<Math.min(.5,journal.axialFloatMm),id+' bottomed out axially');
      }
    }
  }
}

async function simulate(example) {
  const number = Number(example.id.slice(3, 5));
  const rolling = number===11 || number===12;
  const design = JSON.parse(JSON.stringify(example.design));
  const settings = readSimCase(design.simCase);
  const motor = settings.actuators.input;
  if(rolling){
    assert.equal(motor.controlMode,'sine');
    assert.ok(settings.axialLoad?.newtons>0, 'missing screw resistance');
    if(process.env.LOAD) {
      const load=Number(process.env.LOAD);
      assert.ok([.4,1.2,2.4].includes(load),'LOAD must be 0.4, 1.2 or 2.4 N');
      settings.axialLoad.newtons=load;
    }
    if(process.env.RPM){
      const rpm=Number(process.env.RPM);
      assert.ok([40,60,80].includes(rpm),'RPM must be 40, 60 or 80');
      motor.sineFreqHz*=rpm/motor.targetRpm;
      motor.targetRpm=rpm;
    }
  }
  assert.equal(settings.engine,'mujoco');
  assert.equal(settings.transmissions.length,0);
  const meshMap = new Map(meshes(design).map(([id, code]) => [id, geometries.get(code)]));
  const graph = buildSimAssemblyGraph(design.placements, meshMap, settings);
  assert.equal(graph.actuators.length, 1);
  assert.equal(graph.transmissions.length, design.simCase.transmissions.length);
  assert.equal(graph.joints.length, 1 + settings.joints.filter((j) => j.kind !== 'weld').length);
  assert.equal(design.script, null);
  const frames = [];
  let order;
  await new Promise((resolve, reject) => {
    self.postMessage = (event) => {
      if (event.type === 'error') reject(Error(event.message));
      if (event.type === 'ready') { assert.match(event.engine,/^MuJoCo /); order = event.nodeOrder; }
      if (event.type === 'frame') {
        frames.push(event);
        resolve();
      }
    };
    self.onmessage({ data: { type: 'init', ...graph, settings, autoPlay: false } });
  });
  const started=performance.now();
  const ticks = rolling ? Math.round(60/motor.sineFreqHz) : 60*(number===10 ? 7 : number===8 ? 8 : 4);
  const duration = ticks/60;
  for (let i = 0; i < ticks; i++) self.onmessage({ data: { type: 'step_once' } });
  assert.equal(frames.length, ticks + 1);
  const check = (actual, expected, tolerance, what) => {
    assert.ok(Math.abs(actual - expected) <= tolerance,
      `${example.title} / ${what}: got ${actual.toFixed(3)}, expected ${expected.toFixed(3)} ± ${tolerance}`);
  };
  const motion = {};
  for (const [i, id] of order.entries()) {
    const pos = frames.map((frame) => new Vector3().fromArray(frame.poses, i * 7));
    const q = frames.map((frame) => new Quaternion().fromArray(frame.poses, i * 7 + 3).normalize());
    const angle = q.map((v) => v.angleTo(q[0]) * 180 / Math.PI);
    const travel = pos.map((v) => v.distanceTo(pos[0]));
    const stroke = Math.max(...travel);
    assert.ok(stroke < 120 && angle.every(Number.isFinite), example.id + ' / ' + id);
    motion[id] = { pos, q, angle, travel, stroke };
  }

  // Integrate signed angular displacement including multiple turns. Checking the end
  // pose alone would miss a stopped shaft after a complete cycle.
  const input = frames.at(-1).actuators[0].currentAngleDeg;
  function turns(id, axis, ratio) {
    const { q } = motion[id];
    let angle = 0;
    for (let i = 1; i < q.length; i++) {
      const delta = q[i].clone().multiply(q[i - 1].clone().invert());
      angle += 2 * Math.atan2(delta[axis] * Math.sign(delta.w), Math.abs(delta.w));
    }
    check(angle * 180 / Math.PI, ratio * input, [5,6].includes(number)?4:2, id + ' angle');
  }
  if(process.env.TRACE) console.log(example.title, 'wall seconds', ((performance.now()-started)/1000).toFixed(2));
  if(![4,13,14,15].includes(number)){
    const pairs=new Set(frames.flatMap(f=>f.contacts));
    assert.ok(pairs.size>0,example.title+' must report contact forces');
    if(number===1) {
      const fraction=frames.slice(10).filter(f=>f.contacts.length===1).length/(frames.length-10);
      assert.ok(fraction>.95,'tooth contact coverage '+fraction);
    }
    if(number===8) assert.ok([...pairs].some(pair=>pair.includes('小球')) && frames[120].cables.length===3);
  }
  if (motor.controlMode === 'constant') check(input, motor.targetRpm * 6 * duration, number===19?115:6, 'motor angle');
  check(motion.base_plate.stroke, 0, 0.001, 'fixed frame');
  const stroke = (id, expected, tolerance = 0.4) => check(motion[id].stroke, expected, tolerance, id + ' stroke');
  const screwLead = ({10:4,11:5,12:6.4})[number]; // mm per shaft revolution
  switch (number) {
    case 1: turns('gear', 'y', -0.5); break;
    case 2: turns('bevel_big', 'y', -0.7); break;
    case 3: turns('worm_wheel', 'y', 0.05); break;
    case 4: {
      const { angle } = motion.yoke_out;
      check(angle[75], 180, 3, 'output half turn');
      check(angle[150], 0, 3, 'output full turn');
      break;
    }
    case 5: turns('pulley_2', 'y', 16 / 26); break;
    case 6: turns('sprocket_2', 'y', 12 / 18); break;
    case 7:
      stroke('bucket', 16);
      // A DC motor driving a hanging mass has finite speed droop under load.
      // Check the material length constraint independently of the speed target.
      for (const [i,f] of frames.entries()) {
        check(motion.bucket.pos[i].y-motion.bucket.pos[0].y,-12*f.actuators[0].currentAngleDeg*Math.PI/180,.08,'cable payout');
      }
      check(motion.bucket.travel.at(-1), 0, 0.9, 'bucket return under load');
      for(let i=0;i<15;i++){
        motion['rope_'+i].pos.forEach((pos,k)=>check(pos.distanceTo(motion['rope_'+(i+1)].pos[k]),35.5/16,.03,'rope segment length'));
      }
      break;
    case 8:
      for (let i = 1; i <= 3; i++) {
        const { angle } = motion['finger_' + i + '_3'];
        for (const t of [120, 360]) {
          check(angle[t], 70, 15, 'finger close');
          check(angle[t + 120], 0, 8, 'finger reopen');
        }
      }
      break;
    case 9:
      assert.equal(graph.transmissions.length,0);
      stroke('rack', 28);
      check(motion.rack.travel.at(-1), 0, 0.3, 'rack return');
      break;
    case 10:
    case 11:
    case 12: {
      const id = ['nut', 'bs_nut', 'rs_nut'][number - 10];
      const lead = screwLead;
      // Mechanical load reduces the motor's speed. Use actual shaft travel
      // and a bound on backlash rather than assuming the no-load RPM.
      const tolerance=number===11 ? .08 : number===12 ? .22 : .8;
      const travel=rolling ? Math.max(...frames.map(f=>f.actuators[0].currentAngleDeg/360))
        : motor.targetRpm/(60*Math.PI*motor.sineFreqHz);
      stroke(id, travel*lead, tolerance);
      check(motion[id].travel[Math.round(60/motor.sineFreqHz)], 0, tolerance, 'nut return');
      const { pos } = motion[id];
      for (const [i, frame] of frames.entries()) {
        check(pos[i].x - pos[0].x, frame.actuators[0].currentAngleDeg*lead / 360, tolerance, id + ' feed');
      }
      if(rolling) checkRollingScrew({nut:id,lead,frames,motion,graph,settings,check});
      break;
    }
    case 13:
      stroke('slider', 22);
      check(motion.slider.travel[120], 0, 0.5, 'slider return');
      break;
    case 14:
      assert.ok(Math.max(...motion.rocker_bar.angle) > 42, 'rocker swing');
      check(motion.rocker_bar.angle[150], 0, 1, 'rocker return');
      break;
    case 15:
      stroke('para_top', 30);
      check(Math.max(...motion.para_top.angle), 0, 1, 'top link stays horizontal');
      break;
    case 16:
      stroke('rod_1', 8, 1);
      stroke('rod_2', 8, 1);
      for (const t of [72, 216]) {
        assert.ok(motion.rod_1.pos[t].y - motion.rod_2.pos[t].y > 6, 'left cam lifts');
      }
      assert.ok(motion.rod_2.pos[144].y - motion.rod_1.pos[144].y > 6, 'right cam lifts');
      break;
    case 17:
      turns('carrier', 'y', 0.25);
      for (let i = 1; i <= 3; i++) {
        stroke('planet_' + i, 38.4);
        turns('planet_' + i, 'y', -0.5);
      }
      break;
    case 18:
      for (const frame of frames) {
        const [l,r] = ['side_l','side_r'].map(id=>frame.readings.find(r=>r.id.endsWith('_'+id)));
        check((l.position+r.position)/2,frame.actuators[0].currentAngleDeg,1.5,'differential mean');
      }
      stroke('spider_top', 26);
      stroke('spider_bot', 26);
      break;
    case 19: turns('flexspline', 'y', -1 / 16); break;
    case 20:
      stroke('cycloid', 2.8);
      turns('cycloid', 'y', -0.1);
      turns('output', 'y', -0.1);
      break;
    default: assert.fail(example.id);
  }
  const send = data=>self.onmessage({data});
  const advance = ticks=>{
    for (let i=0;i<ticks;i++) send({type:'step_once'});
    return frames.at(-1);
  };
  function lock(part,locked) {
    const id=settings.joints.find(j=>j.partB===part && j.kind!=='weld').id;
    send({type:'lock_joint',id,locked});
  }
  const output=({1:'gear',2:'bevel_big',3:'worm_wheel',5:'pulley_2',6:'sprocket_2',
    10:'nut',11:'bs_nut',12:'rs_nut',17:'carrier',19:'flexspline',20:'output'})[number];
  if (output) {
    send({type:'update_actuator',actuatorId:'input',config:{...motor,controlMode:'constant'}});
    lock(output,true);
    const stop=advance(42).actuators[0];
    if (process.env.TRACE) console.log('locked',stop.currentAngleDeg-input,stop.currentRpm,stop.torqueNm,stop.stalled);
    check(stop.currentAngleDeg,input,({3:12,5:8,6:8,10:12,11:12,12:25,19:45,20:8})[number]??1,'input compliance at locked output');
    const drift = stop.currentAngleDeg - frames.at(-13).actuators[0].currentAngleDeg;
    assert.ok(stop.stalled && Math.abs(drift)<.5,'blocking output must stall input');
    check(stop.torqueNm,motor.stallTorqueNm,.005,'stall torque');
    lock(output,false);
    advance(15);
    const released=advance(25).actuators[0];
    const rpm=(released.currentAngleDeg-frames.at(-26).actuators[0].currentAngleDeg)*10/25;
    // For a screw, work per revolution is F * lead. Refer that load
    // torque to the input motor's linear torque-speed characteristic.
    const loadTorque=rolling ? settings.axialLoad.newtons*screwLead/(2000*Math.PI) : 0;
    if(rolling) {
      assert.ok(rpm<motor.targetRpm && !released.stalled,'released screw must turn under load');
      if(process.env.TRACE) console.log('loaded restart',rpm.toFixed(2),'rpm');
    }
    const expectedRpm=motor.targetRpm*(1-loadTorque/motor.stallTorqueNm);
    check(rpm,expectedRpm,Math.max(.5,motor.targetRpm*.04),'restart after releasing brake');
  }
  if (number===7) {
    send({type:'update_actuator',actuatorId:'input',config:{...motor,controlMode:'constant'}});
    advance(50);
    send({type:'update_actuator',actuatorId:'input',config:{...motor,enabled:false,idleBehavior:'brake'}});
    const braking=advance(18);
    assert.ok(braking.readings[0].position>8 && Math.abs(braking.actuators[0].currentRpm)<.3);
    send({type:'update_actuator',actuatorId:'input',config:{...motor,enabled:false,idleBehavior:'coast'}});
    const back=advance(6);
    assert.ok(back.actuators[0].currentRpm>0.5 && back.readings[0].speed<-.5,'gravity backdrives an unpowered winch');
    check(back.actuators[0].torqueNm,0,1e-9,'coast torque');
    if (process.env.TRACE) console.log('coast',back.actuators,back.readings[0]);
  }
  if (number===18) {
    const [left,right]=frames.at(-1).readings;
    assert.ok(right.speed>left.speed*2,'greater left bearing load slows the left shaft');
    for(const [fixed,free] of [['side_l','side_r'],['side_r','side_l']]) {
      lock(fixed,true);
      const frame=advance(36);
      const rpm=id=>(frame.readings.find(r=>r.id.endsWith('_'+id)).position-frames.at(-25).readings.find(r=>r.id.endsWith('_'+id)).position)*10/24;
      if (process.env.TRACE) console.log('differential',rpm(fixed),rpm(free),frame.actuators[0].currentRpm);
      check(rpm(fixed),0,.01,'locked half shaft');
      check(rpm(free),(frame.actuators[0].currentAngleDeg-frames.at(-25).actuators[0].currentAngleDeg)*20/24,.7,'free half shaft');
      lock(fixed,false);
    }
  }
  // Start from rest with gravity off. Break the real power path in CAD,
  // including the cable, planets or intermediate link where applicable.
  // A spinning, unloaded input must not accelerate the isolated output.
  const broken=structuredClone(design.placements);
  const shift=(ids,axis,distance)=>{
    for(const p of broken) if(ids.includes(p.id)) p[axis]+=distance;
  };
  let remove=/^$/;
  switch(number){
    case 1: shift(['gear','gear_mark','shaft_2'],'x',10); break;
    case 2: shift(['bevel_big','shaft_v'],'x',55); break;
    case 3: shift(['worm_wheel','worm_wheel_mark','worm_wheel_shaft'],'y',-14); break;
    case 4: remove=/^spider$/; break;
    case 5: remove=/^belt(_\d+)?$/; break;
    case 6: remove=/^chain(_\d+)?$/; break;
    case 7: remove=/^rope_/; break;
    case 8: remove=/_tendon$/; break;
    case 9: shift(['rack'],'y',-12); break;
    case 10: shift(['nut','thread'],'y',30); break;
    case 11: remove=/^bead_/; break;
    case 12: remove=/^rs_r\d/; break;
    case 13: remove=/^rod$/; break;
    case 14: remove=/^coupler_bar$|^pin_[bc]$/; break;
    case 15: remove=/^para_(top|b|c)$/; break;
    case 16: shift(['rod_1','rod_2'],'z',22); break;
    case 17: remove=/^planet_/; break;
    case 18: remove=/^spider_/; break;
    case 19: remove=/^flex_\d/; break;
    case 20: remove=/^cycloid$/; break;
  }
  const target=output??({4:'yoke_out',7:'bucket',8:'finger_2_3',9:'rack',13:'slider',14:'rocker_bar',15:'para_right',16:'rod_1',18:'side_r'})[number];
  async function runDetached(parts,enabled=true,ticks=45){
    const cfg=structuredClone(settings);
    cfg.gravityEnabled=false;
    cfg.actuators.input.enabled=enabled;
    if(rolling) {
      // Remove guide friction so it cannot mask a spurious axial force.
      // Make at least one complete turn, checking every frame for drift.
      cfg.axialLoad.newtons=0;
      cfg.actuators.input.controlMode='constant';
      ticks=Math.ceil(3600/motor.targetRpm)+6;
    }
    const altered=buildSimAssemblyGraph(parts,meshMap,cfg);
    let index;
    const start=await new Promise((resolve,reject)=>{
      self.postMessage=e=>{
        if(e.type==='error') reject(Error(e.message));
        if(e.type==='ready') index=e.nodeOrder.indexOf(target)*7;
        if(e.type==='frame') { frames.push(e); resolve(e); }
      };
      send({type:'init',...altered,settings:cfg,autoPlay:false});
    });
    assert.ok(index>=0);
    const initialIndex=frames.length-1;
    const end=advance(ticks);
    if(enabled) assert.ok(Math.abs(end.actuators[0].currentAngleDeg)>3,'unloaded input still turns');
    if(rolling) {
      assert.ok(end.actuators[0].currentAngleDeg>360,'screw must turn freely without rolling elements');
      for(const frame of frames.slice(initialIndex)){
        check(frame.poses[index],start.poses[index],.002,'isolated '+target+' axial position');
      }
    }
    const pose=f=>Array.from(f.poses.slice(index,index+7));
    return {initial:pose(start),final:pose(end)};
  }
  const isolated=broken.filter(p=>!remove.test(p.id));
  const detached=await runDetached(isolated);
  // Return springs can independently retract an unloaded finger.
  const expected=number===8?(await runDetached(isolated,false)).final:detached.initial;
  detached.final.forEach((v,i)=>check(v,expected[i],i<3 ? .002 : .0001,'isolated '+target));
  const motorOut=structuredClone(design.placements);
  motorOut.find(p=>p.id==='input').x-=160;
  const separated=buildSimAssemblyGraph(motorOut,meshMap,settings);
  const rotor=separated.clusters.find(c=>c.members.some(m=>m.nodeId==='input::rotor'));
  assert.equal(rotor.members.length,1,'remote rotor must not carry a welded load');
  if(process.env.TRACE) console.log('sampled pairs',new Set(frames.slice(0,ticks).flatMap(f=>f.contacts)).size);
  send({type:'dispose'});
  console.log('PASS', example.title, duration + 's', graph.clusters.length, 'bodies');
}
for (const example of lessons) {
  try { await simulate(example); }
  catch(e) { console.error(example.title,e.message,process.env.TRACE?e.stack?.slice(0,340):''); process.exitCode=1; }
}

