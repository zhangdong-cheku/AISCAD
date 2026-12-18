// Deterministic unit-level checks for CAD transmissions. Use small shapes so the
// contact filtering and joint directions can be checked independently of meshing.
import assert from 'node:assert/strict';
import { api, simulate } from './physics_worker.mjs';

const axis = [0,1,0], ground = '__ground__', tau = Math.PI*2;
const box = size => api.prepareGeometryForSim(new api.THREE.BoxGeometry(size,size,size));
const part = (id, x, z=35) => ({ id, file:id+'.scad', label:id, x, y:0, z, source:'', call:'', hole:false });
const motorPart = api.ROBOT_PARTS.find(p => p.file === 'kit_gearmotor.scad');
const motor = {...part('input',0), file:motorPart.file, source:motorPart.source, call:'kit_gearmotor();'};
function config(params={}) {
  return {
    ...api.createDefaultSimCase(), autoConnect:false, groundEnabled:false, concaveMode:'convex',
    groundedIds:['input','stop'],
    actuators:{input:api.createDefaultMotorConfig({targetRpm:60, stallTorqueNm:.6, ...params})},
  };
}
function guide(output, parent=ground, kind='hinge') {
  return {id:'j_'+output.id, kind, partA:parent, partB:output.id, axisWorld:axis, anchorWorld:[output.x, output.z, 0]};
}
function drive(output, ratio, kind='gear', input='input') {
  return {id:'d_'+output.id, kind, ratio, partA:input, partB:output.id,
    axisAWorld:axis, axisBWorld:axis, drive:{mode:'servo'}, disablePairCollision:true};
}
const run = (parts, settings) => simulate([motor,...parts], new Map([
  ['input::stator',box(10)], ['input::rotor',box(4)], ...parts.map(p=>[p.id,box(8)]),
]), settings);
const orientation = p => 2 * Math.atan2(p[4],p[6]);
function near(actual, expected, tolerance, detail) {
  assert.ok(Math.abs(actual-expected) < tolerance, detail + ' expected ' + expected + ', got ' + actual);
}
function angleNear(actual, expected, detail) {
  const delta = actual-expected;
  near(Math.atan2(Math.sin(delta), Math.cos(delta)), 0, .025, detail);
}

for (const filtered of [true,false]) {
  const cfg = config();
  const slide = part('slide',20), stop = part('stop',20,65);
  cfg.joints = [{...guide(slide, ground, 'slider'), limitsEnabled:true, limitMin:-65, limitMax:65}];
  cfg.transmissions = [drive(slide, 60/tau, 'lead_screw')];
  if (filtered) cfg.disabledCollisionPairs = [['slide','stop'],['stop','slide'],null,['invalid'],['slide','slide']];
  const w = await run([slide,stop], cfg);
  for (let tick=1; tick<=60; tick++) {
    w.step();
    if(process.argv.includes('--trace')&&tick%3===0) console.log(tick,filtered,w.pose('slide')[1],w.pose('stop')[1]);
  }
  if (filtered) {
    near(w.pose('slide')[1], 95, .5, '60 mm/rev screw travel');
    w.send({type:'update_actuator', actuatorId:'input', config:{...cfg.actuators.input, enabled:false}});
    w.step(120);
    near(w.pose('slide')[1], 95, .15, 'Holding load under gravity');
    w.send({type:'update_actuator', actuatorId:'input', config:{...cfg.actuators.input, reversed:true}});
    w.step(60);
    near(w.pose('slide')[1], 35, .5, 'Screw reversal');
    w.step(90);
    near(w.pose('slide')[1], -30, .25, 'Travel limit');
  } else assert.ok(w.pose('slide')[1] < 65, 'Unfiltered obstacle must stop slider');
  w.dispose();
}

// The second guide is on a moving carrier. Check both the joint-relative spin
// and the world-space position after crossing the +/- pi discontinuity.
{
  const cfg = config();
  const arm = part('arm',60), planet = part('planet',80);
  cfg.joints = [guide(arm),guide(planet,arm.id)];
  cfg.transmissions = [drive(arm,1/3),drive(planet,-1.5)];
  const w = await run([arm,planet],cfg);
  for (let i=1; i<=24; i++) {
    w.step(6);
    const a = i*tau/10, carrier = orientation(w.pose('arm'));
    angleNear(carrier, a/3, 'Carrier phase');
    angleNear(orientation(w.pose('planet')) - carrier, -1.5*a, 'Planet relative phase');
    near(w.pose('planet')[0], 60+20*Math.cos(carrier), .05, 'Planet orbit X');
    near(w.pose('planet')[2], -20*Math.sin(carrier), .05, 'Planet orbit Y');
  }
  w.dispose();
}

{
  const cfg = config(), a = part('a',20), b = part('b',40);
  cfg.joints = [guide(a),guide(b)];
  cfg.transmissions = [drive(a,-.5),drive(b, .5, 'belt',a.id)];
  for (const pair of cfg.transmissions) delete pair.drive;
  const w = await run([a,b],cfg);
  w.step(600);
  angleNear(orientation(w.pose('a')), -5*tau,'Gear phase after 10 turns');
  angleNear(orientation(w.pose('b')), -2.5*tau,'Belt phase after 10 turns');
  w.dispose();
}

for (const stepDeg of [1.8, 360]) {
  const w = await run([],config({controlMode:'step_angle', stepDeg, stepPeriodSec:1}));
  const f = w.step(174);
  near(f.actuators[0].currentAngleDeg, 2*stepDeg, .1, 'Stepper position after 2 pulses');
  w.dispose();
}
console.log('PASS drive constraints');
